"use client";

import { useEffect, useState } from "react";
import {
  ShieldAlert,
  ShieldCheck,
  Laptop,
  Clock,
  Trash2,
  AlertTriangle,
  RefreshCw,
} from "lucide-react";
import { adminFetch, adminMutate } from "@/lib/admin-fetch";
import { AdminErrorState } from "@/components/admin/AdminErrorState";
import { AdminBadge, AdminEmptyState, AdminPageHeader } from "@/components/admin/AdminUi";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { useAdminToast } from "@/components/admin/AdminToast";
import { Skeleton } from "@/components/loading";

interface SecurityDevice {
  id: string;
  user_agent_summary: string;
  role_snapshot: string;
  ip_address: string | null;
  created_at: string;
  last_used_at: string;
  expires_at: string;
  revoked_at: string | null;
  revoked_reason: string | null;
  status: "active" | "expired" | "revoked";
  is_current: boolean;
}

interface SecuritySession {
  id: string;
  auth_method: string;
  user_agent_summary: string;
  ip_address: string | null;
  created_at: string;
  last_activity_at: string;
  expires_at: string;
  revoked_at: string | null;
  revoked_reason: string | null;
  status: "active" | "expired" | "revoked";
  is_current: boolean;
}

interface SecurityResponse {
  trustedDevices: SecurityDevice[];
  sessions: SecuritySession[];
  policy: {
    trustedDeviceDays: number;
    idleTimeoutMs: number;
    maxLifetimeMs: number;
    idleHoursLabel: string;
    maxHoursLabel: string;
    stepUpValiditySeconds: number;
  };
  mfaConfig: {
    requireMfa: boolean;
    envBypassFlagSet: boolean;
    bypassActiveInDev: boolean;
    ignoredInNonDev: boolean;
    nodeEnv: string;
  };
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return String(iso);
  }
}

export default function AdminSecurityPage() {
  const toast = useAdminToast();
  const [data, setData] = useState<SecurityResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | undefined>();
  const [acting, setActing] = useState(false);

  const [confirmState, setConfirmState] = useState<{
    action: "revoke_device" | "revoke_all_devices" | "revoke_session" | "revoke_all_sessions" | "revoke_all";
    targetId?: string;
    title: string;
    description: string;
    confirmText: string;
  } | null>(null);

  const loadSecurity = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminFetch<SecurityResponse>("/api/admin/security");
      if (res.error) {
        setError(res.error);
        setRequestId(res.requestId);
      } else if (res.data) {
        setData(res.data);
      }
    } catch (err: any) {
      setError(err?.message || "Failed to load security status");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSecurity();
  }, []);

  const executeRevoke = async () => {
    if (!confirmState) return;
    setActing(true);
    try {
      const payload: Record<string, string> = { action: confirmState.action };
      if (confirmState.action === "revoke_device" && confirmState.targetId) {
        payload.deviceId = confirmState.targetId;
      }
      if (confirmState.action === "revoke_session" && confirmState.targetId) {
        payload.sessionId = confirmState.targetId;
      }

      const res = await adminMutate("/api/admin/security", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body?.error || "Failed to revoke");
      }

      setConfirmState(null);
      toast.success(body?.message || "Security revocation applied");

      if (body?.requiresReverification) {
        window.location.href = "/admin/mfa?reason=session_expired&expired_type=revoked&redirect=%2Fadmin%2Fsecurity";
        return;
      }

      await loadSecurity();
    } catch (err: any) {
      toast.error(err?.message || "Revocation failed");
    } finally {
      setActing(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6" role="status" aria-busy="true">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-28 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <AdminErrorState
        title="Failed to Load Admin Security"
        error={error || "Unexpected response"}
        requestId={requestId}
        onRetry={loadSecurity}
      />
    );
  }

  const activeDevices = data.trustedDevices.filter((d) => d.status === "active");
  const activeSessions = data.sessions.filter((s) => s.status === "active");

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Admin Security"
        description="Manage trusted devices, monitor active admin sessions, and review 2-step verification enforcement."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={loadSecurity}
              className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold bg-muted hover:bg-border text-foreground inline-flex items-center gap-1.5 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setConfirmState({
                  action: "revoke_all",
                  title: "Revoke All Devices & Sessions",
                  description:
                    "This immediately revokes every trusted device and active admin session across all browsers and requires fresh 6-digit TOTP verification.",
                  confirmText: "Revoke All",
                })
              }
              className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white inline-flex items-center gap-1.5 transition-colors shadow-sm"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Revoke All</span>
            </button>
          </div>
        }
      />

      {/* Red Banner if ADMIN_REQUIRE_MFA=false is set in environment */}
      {data.mfaConfig.envBypassFlagSet && (
        <div
          role="alert"
          className="p-4 sm:p-5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border-2 border-rose-400 dark:border-rose-700 text-rose-900 dark:text-rose-200 flex items-start gap-3 shadow-sm"
        >
          <ShieldAlert className="w-5 h-5 shrink-0 text-rose-600 dark:text-rose-400 mt-0.5" />
          <div className="space-y-1 text-xs leading-relaxed">
            <p className="text-sm font-bold text-rose-800 dark:text-rose-200">
              {data.mfaConfig.bypassActiveInDev
                ? "WARNING: Development MFA Bypass Active (ADMIN_REQUIRE_MFA=false)"
                : "ALERT: ADMIN_REQUIRE_MFA=false Detected in Non-Development Environment"}
            </p>
            {data.mfaConfig.bypassActiveInDev ? (
              <p>
                <code>ADMIN_REQUIRE_MFA=false</code> is set while running in{" "}
                <strong>development</strong> mode. Two-step verification is skipped for local admin entry. Sensitive actions still enforce fresh TOTP. Remove this flag before deploying.
              </p>
            ) : (
              <p>
                <code>ADMIN_REQUIRE_MFA=false</code> is configured under{" "}
                <strong>NODE_ENV={data.mfaConfig.nodeEnv}</strong>. Production builds strictly{" "}
                <strong>ignore</strong> this bypass and enforce full 2-step MFA. Remove{" "}
                <code>ADMIN_REQUIRE_MFA=false</code> from your hosting environment variables.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Security Policy Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-card border border-border rounded-xl p-4 space-y-1">
          <span className="text-xs font-medium text-muted-foreground">Idle Timeout</span>
          <p className="text-lg font-bold text-foreground">{data.policy.idleHoursLabel}</p>
          <p className="text-[11px] text-muted-foreground">Prompts re-verification after inactivity</p>
        </div>
        <div className="bg-card border border-border rounded-xl p-4 space-y-1">
          <span className="text-xs font-medium text-muted-foreground">Max Session Lifetime</span>
          <p className="text-lg font-bold text-foreground">{data.policy.maxHoursLabel}</p>
          <p className="text-[11px] text-muted-foreground">Absolute session ceiling</p>
        </div>
        <div className="bg-card border border-border rounded-xl p-4 space-y-1">
          <span className="text-xs font-medium text-muted-foreground">Trusted Device Window</span>
          <p className="text-lg font-bold text-foreground">{data.policy.trustedDeviceDays} days</p>
          <p className="text-[11px] text-muted-foreground">Max 30 days · Bound to browser & role</p>
        </div>
        <div className="bg-card border border-border rounded-xl p-4 space-y-1">
          <span className="text-xs font-medium text-muted-foreground">Sensitive Action Step-Up</span>
          <p className="text-lg font-bold text-foreground">5 minutes</p>
          <p className="text-[11px] text-muted-foreground">Fresh TOTP always required (no bypass)</p>
        </div>
      </div>

      {/* Trusted Devices Table */}
      <div className="bg-card border border-border rounded-xl shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Laptop className="w-4 h-4 text-accent-text" />
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                Trusted Devices ({activeDevices.length} active)
              </h2>
              <p className="text-xs text-muted-foreground">
                Only SHA-256 token hashes are stored. Role or password changes automatically revoke all devices.
              </p>
            </div>
          </div>
          {activeDevices.length > 0 && (
            <button
              type="button"
              onClick={() =>
                setConfirmState({
                  action: "revoke_all_devices",
                  title: "Revoke All Trusted Devices",
                  description:
                    "All remembered browsers will require a 6-digit authenticator code on next admin login.",
                  confirmText: "Revoke All Devices",
                })
              }
              className="min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 border border-rose-200 dark:border-rose-900/70 transition-colors"
            >
              Revoke All Devices
            </button>
          )}
        </div>

        {data.trustedDevices.length === 0 ? (
          <AdminEmptyState
            icon={Laptop}
            title="No trusted devices recorded"
            description='Tick "Remember this device" during 2-step login to skip daily prompts on a trusted browser.'
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left border-collapse">
              <thead>
                <tr className="border-b border-border bg-surface text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <th className="py-3 px-4">Browser / Device</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Last Used</th>
                  <th className="py-3 px-4">Expires</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-xs">
                {data.trustedDevices.map((d) => (
                  <tr key={d.id} className="hover:bg-surface/60">
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2 font-medium text-foreground">
                        <span>{d.user_agent_summary}</span>
                        {d.is_current && <AdminBadge tone="indigo">This browser</AdminBadge>}
                      </div>
                      <p className="text-[11px] text-muted-foreground font-mono mt-0.5">
                        {d.ip_address || "IP not recorded"} · Added {formatDate(d.created_at)}
                      </p>
                    </td>
                    <td className="py-3.5 px-4">
                      <AdminBadge
                        tone={
                          d.status === "active"
                            ? "success"
                            : d.status === "revoked"
                            ? "danger"
                            : "warning"
                        }
                      >
                        {d.status}
                        {d.revoked_reason ? ` (${d.revoked_reason})` : ""}
                      </AdminBadge>
                    </td>
                    <td className="py-3.5 px-4 uppercase font-mono text-[11px] text-secondary">
                      {d.role_snapshot}
                    </td>
                    <td className="py-3.5 px-4 text-muted-foreground">{formatDate(d.last_used_at)}</td>
                    <td className="py-3.5 px-4 text-muted-foreground">{formatDate(d.expires_at)}</td>
                    <td className="py-3.5 px-4 text-right">
                      {d.status === "active" ? (
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmState({
                              action: "revoke_device",
                              targetId: d.id,
                              title: "Revoke Trusted Device",
                              description: `Remove trust for "${d.user_agent_summary}"? Next login from that browser will require TOTP.`,
                              confirmText: "Revoke",
                            })
                          }
                          className="min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 border border-rose-200 dark:border-rose-900/70 transition-colors"
                        >
                          Revoke
                        </button>
                      ) : (
                        <span className="text-[11px] text-muted-foreground">Inactive</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Admin Sessions Table */}
      <div className="bg-card border border-border rounded-xl shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Clock className="w-4 h-4 text-accent-text" />
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                Admin Sessions ({activeSessions.length} active)
              </h2>
              <p className="text-xs text-muted-foreground">
                Sessions expire after {data.policy.idleHoursLabel} idle or {data.policy.maxHoursLabel} max.
              </p>
            </div>
          </div>
          {activeSessions.length > 0 && (
            <button
              type="button"
              onClick={() =>
                setConfirmState({
                  action: "revoke_all_sessions",
                  title: "Revoke All Active Sessions",
                  description:
                    "Immediately ends every active admin session including your current session.",
                  confirmText: "Revoke All Sessions",
                })
              }
              className="min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 border border-rose-200 dark:border-rose-900/70 transition-colors"
            >
              Revoke All Sessions
            </button>
          )}
        </div>

        {data.sessions.length === 0 ? (
          <AdminEmptyState
            icon={ShieldCheck}
            title="No recorded admin sessions"
            description="Admin session records appear here once verified."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left border-collapse">
              <thead>
                <tr className="border-b border-border bg-surface text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <th className="py-3 px-4">Browser & Verification</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Started</th>
                  <th className="py-3 px-4">Last Activity</th>
                  <th className="py-3 px-4">Hard Expiry</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-xs">
                {data.sessions.map((s) => (
                  <tr key={s.id} className="hover:bg-surface/60">
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-2 font-medium text-foreground">
                        <span>{s.user_agent_summary}</span>
                        {s.is_current && <AdminBadge tone="indigo">Current</AdminBadge>}
                      </div>
                      <div className="flex items-center gap-2 mt-0.5 text-[11px] text-muted-foreground">
                        <span className="uppercase font-mono">{s.auth_method}</span>
                        <span>· {s.ip_address || "IP not recorded"}</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <AdminBadge
                        tone={
                          s.status === "active"
                            ? "success"
                            : s.status === "revoked"
                            ? "danger"
                            : "warning"
                        }
                      >
                        {s.status}
                        {s.revoked_reason ? ` (${s.revoked_reason})` : ""}
                      </AdminBadge>
                    </td>
                    <td className="py-3.5 px-4 text-muted-foreground">{formatDate(s.created_at)}</td>
                    <td className="py-3.5 px-4 text-muted-foreground">{formatDate(s.last_activity_at)}</td>
                    <td className="py-3.5 px-4 text-muted-foreground">{formatDate(s.expires_at)}</td>
                    <td className="py-3.5 px-4 text-right">
                      {s.status === "active" ? (
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmState({
                              action: "revoke_session",
                              targetId: s.id,
                              title: "Revoke Admin Session",
                              description: s.is_current
                                ? "Revoking your current session will require immediate 6-digit TOTP verification."
                                : `End session on "${s.user_agent_summary}"?`,
                              confirmText: "Revoke",
                            })
                          }
                          className="min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 border border-rose-200 dark:border-rose-900/70 transition-colors"
                        >
                          Revoke
                        </button>
                      ) : (
                        <span className="text-[11px] text-muted-foreground">Ended</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Confirmation Dialog */}
      <ConfirmDialog
        isOpen={Boolean(confirmState)}
        title={confirmState?.title || ""}
        message={confirmState?.description || ""}
        confirmText={acting ? "Revoking..." : confirmState?.confirmText || "Confirm"}
        isDestructive
        onCancel={() => {
          if (!acting) setConfirmState(null);
        }}
        onConfirm={executeRevoke}
      />
    </div>
  );
}
