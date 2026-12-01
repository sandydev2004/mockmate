"use client";

import React, { useEffect, useState } from "react";
import {
  Database,
  KeyRound,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  RefreshCw,
  Copy,
  Check,
  Lock,
} from "lucide-react";
import { adminFetch } from "@/lib/admin-fetch";
import { AdminErrorState } from "@/components/admin/AdminErrorState";
import { AdminBadge, AdminPageHeader } from "@/components/admin/AdminUi";
import { Skeleton } from "@/components/loading";

interface SystemCheckData {
  status: string;
  timestamp: string;
  admin: {
    email: string;
    role: string;
  };
  tables: Record<
    string,
    { status: "ok" | "error" | "missing"; rowCount: number; verifiedColumns?: string; error?: string }
  >;
  envVars: Array<{ name: string; isSet: boolean }>;
  mfa: { enabled: boolean; note: string };
  idempotentSql: string;
}

export default function AdminSystemCheckPage() {
  const [data, setData] = useState<SystemCheckData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | undefined>();
  const [retrying, setRetrying] = useState(false);
  const [copied, setCopied] = useState(false);

  const runCheck = async () => {
    if (!data) setLoading(true);
    else setRetrying(true);
    setError(null);
    try {
      const res = await adminFetch<SystemCheckData>("/api/admin/system-check");
      if (res.error) {
        setError(res.error);
        setRequestId(res.requestId);
      } else {
        setData(res.data);
      }
    } catch (err: any) {
      setError(err.message || "Failed to execute system check");
    } finally {
      setLoading(false);
      setRetrying(false);
    }
  };

  useEffect(() => {
    runCheck();
  }, []);

  const handleCopySql = () => {
    if (!data?.idempotentSql) return;
    navigator.clipboard.writeText(data.idempotentSql);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="System & Database Diagnostics"
        description="Verify required tables, RLS connectivity, Supabase MFA availability, and environment variables (Super Admin only)."
        actions={
          <button
            type="button"
            onClick={runCheck}
            disabled={loading || retrying}
            className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white inline-flex items-center gap-2 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading || retrying ? "animate-spin" : ""}`} />
            <span>{retrying ? "Running..." : "Run Health Check"}</span>
          </button>
        }
      />

      {error ? (
        <AdminErrorState
          title="System Diagnostics Unavailable"
          error={error}
          requestId={requestId}
          onRetry={runCheck}
          isRetrying={retrying}
        />
      ) : loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <Skeleton className="h-64 w-full rounded-xl" />
          <Skeleton className="h-64 w-full rounded-xl" />
        </div>
      ) : data ? (
        <div className="space-y-6">
          <div className="p-4 rounded-xl bg-card border border-border shadow-sm flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {data.status === "healthy" ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400" />
              )}
              <div>
                <h2 className="text-sm font-bold text-foreground">
                  Overall Status:{" "}
                  <span className="uppercase">{data.status === "healthy" ? "Healthy" : "Action Needed"}</span>
                </h2>
                <p className="text-xs text-muted-foreground">
                  Checked at {new Date(data.timestamp).toLocaleString()}
                </p>
              </div>
            </div>
            <AdminBadge tone="indigo">{data.admin.role}</AdminBadge>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="p-5 rounded-xl bg-card border border-border shadow-sm space-y-4">
              <div className="flex items-center gap-2 border-b border-border pb-3">
                <Database className="w-4 h-4 text-accent-text" />
                <h3 className="text-sm font-semibold text-foreground">Database Tables &amp; Columns</h3>
              </div>
              <div className="space-y-2.5">
                {Object.entries(data.tables).map(([tableName, info]) => (
                  <div
                    key={tableName}
                    className="p-3 rounded-xl bg-surface border border-border flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-mono font-semibold text-foreground">{tableName}</div>
                      {info.error ? (
                        <div className="text-rose-600 dark:text-rose-400 text-[11px] truncate">
                          {info.error}
                        </div>
                      ) : (
                        <div className="text-muted-foreground text-[11px] truncate">
                          Rows: {info.rowCount}
                        </div>
                      )}
                    </div>
                    <AdminBadge tone={info.status === "ok" ? "success" : "danger"}>
                      {info.status === "ok" ? "OK" : info.status}
                    </AdminBadge>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-6">
              <div className="p-5 rounded-xl bg-card border border-border shadow-sm space-y-3">
                <div className="flex items-center gap-2 border-b border-border pb-3">
                  <Lock className="w-4 h-4 text-accent-text" />
                  <h3 className="text-sm font-semibold text-foreground">MFA / TOTP</h3>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-secondary">{data.mfa.note}</span>
                  <AdminBadge tone={data.mfa.enabled ? "success" : "warning"}>
                    {data.mfa.enabled ? "Ready" : "Check"}
                  </AdminBadge>
                </div>
              </div>

              <div className="p-5 rounded-xl bg-card border border-border shadow-sm space-y-3">
                <div className="flex items-center gap-2 border-b border-border pb-3">
                  <KeyRound className="w-4 h-4 text-accent-text" />
                  <h3 className="text-sm font-semibold text-foreground">Environment Variables (Names Only)</h3>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  {data.envVars.map((ev) => (
                    <div
                      key={ev.name}
                      className="p-2.5 rounded-lg bg-surface border border-border flex items-center justify-between gap-2"
                    >
                      <span className="font-mono text-[11px] text-foreground truncate">
                        {ev.name}
                      </span>
                      {ev.isSet ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {data.idempotentSql && (
            <div className="p-5 rounded-xl bg-card border border-border shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-foreground">Idempotent Schema Repair SQL</h3>
                <button
                  type="button"
                  onClick={handleCopySql}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-surface border border-border hover:bg-muted text-xs font-medium text-foreground inline-flex items-center gap-1.5"
                >
                  {copied ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copied ? "Copied" : "Copy SQL"}</span>
                </button>
              </div>
              <pre className="p-3 rounded-xl bg-surface border border-border font-mono text-[11px] text-secondary overflow-x-auto max-h-60">
                {data.idempotentSql}
              </pre>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
