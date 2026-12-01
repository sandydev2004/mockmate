"use client";

import { useEffect, useState } from "react";
import { Cpu, Layers, Power } from "lucide-react";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { adminFetch, adminMutate } from "@/lib/admin-fetch";
import { AdminErrorState } from "@/components/admin/AdminErrorState";
import { AdminBadge, AdminPageHeader } from "@/components/admin/AdminUi";
import { useAdminToast } from "@/components/admin/AdminToast";
import { StepUpTotpModal } from "@/components/admin/StepUpTotpModal";
import { Skeleton } from "@/components/loading";

export default function AdminAISettingsPage() {
  const toast = useAdminToast();
  const [telemetry, setTelemetry] = useState<any>(null);
  const [platformSettings, setPlatformSettings] = useState<any>({
    llm_kill_switch: false,
    max_daily_interviews_per_user: 10,
    max_strikes: 3,
    strike_grace_seconds: 15,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | undefined>();
  const [savingKey, setSavingKey] = useState<string | null>(null);

  const [showKillSwitchConfirm, setShowKillSwitchConfirm] = useState(false);
  const [pendingLimitSave, setPendingLimitSave] = useState<{
    key: string;
    label: string;
    value: number;
  } | null>(null);
  const [pendingStepUpAction, setPendingStepUpAction] = useState<{
    key: string;
    value: any;
  } | null>(null);

  const fetchData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminFetch<any>("/api/admin/ai-settings");
      if (res.error) {
        setError(res.error);
        setRequestId(res.requestId);
      } else if (res.data) {
        setTelemetry(res.data.telemetry);
        if (res.data.platformSettings) {
          setPlatformSettings(res.data.platformSettings);
        }
      }
    } catch (err: any) {
      setError(err.message || "Failed to load AI settings");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const updateSetting = async (key: string, value: any) => {
    setSavingKey(key);
    try {
      const res = await adminMutate("/api/admin/ai-settings", {
        method: "POST",
        body: JSON.stringify({ key, value }),
      });

      const data = await res.json().catch(() => ({}));
      if (res.status === 401 && data?.code === "STEP_UP_REQUIRED") {
        setPendingStepUpAction({ key, value });
        return;
      }
      if (!res.ok) throw new Error(data.error || "Failed to update setting");

      setPlatformSettings((prev: any) => ({ ...prev, [key]: value }));
      toast.success(`Updated "${key}" and logged to audit trail.`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to update setting");
    } finally {
      setSavingKey(null);
    }
  };

  const handleToggleKillSwitch = () => {
    setShowKillSwitchConfirm(true);
  };

  if (loading) {
    return (
      <div className="space-y-6" role="status" aria-busy="true">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-24 w-full rounded-xl" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Skeleton className="h-80 w-full rounded-xl" />
          <Skeleton className="h-80 w-full rounded-xl" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <AdminErrorState
        title="Failed to Load AI & Platform Settings"
        error={error}
        requestId={requestId}
        onRetry={fetchData}
      />
    );
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="AI & Platform Controls"
        description="Monitor LLM provider fleet health, call error rates, and platform safety limits."
      />

      {/* Kill-Switch Card */}
      <div
        className={`p-5 rounded-xl border flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-sm ${
          platformSettings.llm_kill_switch
            ? "bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/80"
            : "bg-card border-border"
        }`}
      >
        <div className="flex items-start sm:items-center gap-3.5">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              platformSettings.llm_kill_switch
                ? "bg-rose-600 text-white"
                : "bg-muted text-muted-foreground"
            }`}
          >
            <Power className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm sm:text-base font-bold text-foreground">
                Platform Interview Kill-Switch
              </h2>
              <AdminBadge tone={platformSettings.llm_kill_switch ? "danger" : "success"}>
                {platformSettings.llm_kill_switch ? "Paused (503 Active)" : "Normal Operation"}
              </AdminBadge>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Halts new interview launches across the platform during AI provider outages or billing emergencies.
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={savingKey === "llm_kill_switch"}
          onClick={handleToggleKillSwitch}
          className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold text-white transition-colors shrink-0 ${
            platformSettings.llm_kill_switch
              ? "bg-emerald-600 hover:bg-emerald-700"
              : "bg-rose-600 hover:bg-rose-700"
          }`}
        >
          {platformSettings.llm_kill_switch ? "Resume Interviews" : "Activate Kill-Switch"}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Provider Fleet Cards */}
        <div className="p-6 rounded-xl bg-card border border-border shadow-sm space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-accent-text" />
              <h2 className="text-base font-semibold text-foreground">LLM Provider Fleet</h2>
            </div>
            <AdminBadge tone="indigo">Primary: {telemetry?.primaryProvider}</AdminBadge>
          </div>

          <p className="text-xs text-muted-foreground">
            Fallback Order:{" "}
            <span className="font-mono text-foreground">
              {[telemetry?.primaryProvider, ...(telemetry?.fallbackProviders || [])].join(" → ")}
            </span>
          </p>

          <div className="space-y-2.5">
            {(telemetry?.configuredProviders || []).map((provider: any) => {
              const calls = provider.calls || 0;
              const errors = provider.errors || 0;
              const errorRate = calls > 0 ? ((errors / calls) * 100).toFixed(1) : "0.0";

              const statusType = !provider.configured
                ? "unconfigured"
                : provider.inCooldown
                ? "cooldown"
                : "healthy";

              return (
                <div
                  key={provider.name}
                  className="p-3.5 rounded-xl bg-surface border border-border flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                          statusType === "healthy"
                            ? "bg-emerald-500"
                            : statusType === "cooldown"
                            ? "bg-amber-500 animate-pulse"
                            : "bg-slate-400 dark:bg-slate-600"
                        }`}
                        aria-hidden="true"
                      />
                      <span className="font-semibold text-foreground capitalize">
                        {provider.name}
                      </span>
                      <AdminBadge
                        tone={
                          statusType === "healthy"
                            ? "success"
                            : statusType === "cooldown"
                            ? "warning"
                            : "neutral"
                        }
                      >
                        {statusType === "healthy"
                          ? "Healthy"
                          : statusType === "cooldown"
                          ? `Cooling down (${provider.cooldownRemainingSec}s)`
                          : "Not configured"}
                      </AdminBadge>
                    </div>
                    <div className="text-[11px] text-muted-foreground font-mono truncate pl-4">
                      {provider.model || "No model set"}
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="font-semibold text-foreground">{calls} calls</div>
                    <div className="text-[11px] text-muted-foreground">
                      {errorRate}% error rate ({errors})
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Governance & Proctoring Limits */}
        <div className="p-6 rounded-xl bg-card border border-border shadow-sm space-y-4">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-accent-text" />
            <h2 className="text-base font-semibold text-foreground">Governance &amp; Limits</h2>
          </div>
          <p className="text-xs text-muted-foreground">
            Adjust platform-wide quotas and proctoring strike enforcement thresholds.
          </p>

          <div className="space-y-3 pt-1">
            {[
              {
                key: "max_daily_interviews_per_user",
                label: "Max Daily Interviews Per Candidate",
                desc: "Prevents automated quota draining or script abuse.",
                min: 1,
                max: 100,
              },
              {
                key: "max_strikes",
                label: "Strike Limit Before Auto-Submit",
                desc: "Proctored interviews auto-submit at this threshold.",
                min: 1,
                max: 10,
              },
              {
                key: "strike_grace_seconds",
                label: "Strike Grace Period (Seconds)",
                desc: "Time to re-enter fullscreen or camera before adding a strike.",
                min: 5,
                max: 60,
              },
            ].map((item) => (
              <div
                key={item.key}
                className="p-4 rounded-xl bg-surface border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <label htmlFor={item.key} className="text-xs font-semibold text-foreground block">
                    {item.label}
                  </label>
                  <span className="text-[11px] text-muted-foreground">{item.desc}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    id={item.key}
                    type="number"
                    min={item.min}
                    max={item.max}
                    value={platformSettings[item.key]}
                    onChange={(e) =>
                      setPlatformSettings((prev: any) => ({
                        ...prev,
                        [item.key]: parseInt(e.target.value || String(item.min), 10),
                      }))
                    }
                    className="w-20 min-h-[40px] bg-card border border-input rounded-xl p-2 text-center text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <button
                    type="button"
                    disabled={savingKey === item.key}
                    onClick={() =>
                      setPendingLimitSave({
                        key: item.key,
                        label: item.label,
                        value: Number(platformSettings[item.key]),
                      })
                    }
                    className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors disabled:opacity-50"
                  >
                    Save
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <ConfirmDialog
        isOpen={showKillSwitchConfirm}
        title={
          platformSettings.llm_kill_switch
            ? "Resume Candidate Interviews?"
            : "Activate Emergency Kill-Switch?"
        }
        message={
          platformSettings.llm_kill_switch
            ? "Candidates will immediately be able to launch new mock interviews again."
            : "Activating the kill-switch halts candidates from starting any new interviews immediately."
        }
        confirmText={platformSettings.llm_kill_switch ? "Resume Interviews" : "Activate Kill-Switch"}
        isDestructive={!platformSettings.llm_kill_switch}
        onConfirm={() => {
          setShowKillSwitchConfirm(false);
          updateSetting("llm_kill_switch", !platformSettings.llm_kill_switch);
        }}
        onCancel={() => setShowKillSwitchConfirm(false)}
      />

      <ConfirmDialog
        isOpen={Boolean(pendingLimitSave)}
        title={`Update ${pendingLimitSave?.label}?`}
        message={`Apply new value (${pendingLimitSave?.value}) across active platform settings? This change is audit-logged.`}
        confirmText="Save Setting"
        onConfirm={() => {
          if (pendingLimitSave) {
            updateSetting(pendingLimitSave.key, pendingLimitSave.value);
          }
          setPendingLimitSave(null);
        }}
        onCancel={() => setPendingLimitSave(null)}
      />

      <StepUpTotpModal
        open={Boolean(pendingStepUpAction)}
        title="Authenticator Verification Required"
        description="Modifying platform settings or toggling the kill-switch requires a fresh 6-digit Google Authenticator code (valid for 5 minutes)."
        onClose={() => setPendingStepUpAction(null)}
        onVerified={() => {
          const action = pendingStepUpAction;
          setPendingStepUpAction(null);
          if (action) {
            updateSetting(action.key, action.value);
          }
        }}
      />
    </div>
  );
}
