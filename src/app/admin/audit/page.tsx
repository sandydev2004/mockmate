"use client";

import { useEffect, useState } from "react";
import {
  FileCheck2,
  Search,
  Filter,
  ChevronLeft,
  ChevronRight,
  Clock,
} from "lucide-react";
import { AuditLogRecord } from "@/types";
import { adminFetch } from "@/lib/admin-fetch";
import { AdminErrorState } from "@/components/admin/AdminErrorState";
import {
  AdminBadge,
  AdminEmptyState,
  AdminPageHeader,
} from "@/components/admin/AdminUi";
import { Skeleton } from "@/components/loading";

export default function AdminAuditPage() {
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | undefined>();
  const [retrying, setRetrying] = useState(false);

  const [search, setSearch] = useState("");
  const [targetFilter, setTargetFilter] = useState("");
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);

  const fetchLogs = async () => {
    if (logs.length === 0) setLoading(true);
    else setRetrying(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: page.toString(),
        limit: "20",
      });
      if (search) params.set("q", search);
      if (targetFilter) params.set("target_type", targetFilter);

      const result = await adminFetch<{ logs: AuditLogRecord[]; total: number; totalPages: number }>(
        `/api/admin/audit?${params.toString()}`
      );
      if (result.error) {
        setError(result.error);
        setRequestId(result.requestId);
      } else if (result.data) {
        setLogs(result.data.logs || []);
        setTotal(result.data.total || 0);
        setTotalPages(result.data.totalPages || 1);
      }
    } catch (err: any) {
      setError(err.message || "Failed to load audit trail");
    } finally {
      setLoading(false);
      setRetrying(false);
    }
  };

  useEffect(() => {
    fetchLogs();
  }, [page, targetFilter]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    fetchLogs();
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Audit Trail"
        description="Immutable timeline of administrator actions, credit grants, and sensitive data views."
        actions={<AdminBadge tone="neutral">Total Events: {total}</AdminBadge>}
      />

      {/* Filter Toolbar */}
      <div className="p-4 rounded-xl bg-card border border-border shadow-sm flex flex-col md:flex-row gap-3 justify-between items-stretch md:items-center">
        <form onSubmit={handleSearchSubmit} className="flex-1 flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search by actor email, action, or target ID..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full min-h-[44px] bg-surface border border-input rounded-xl pl-9 pr-3 py-2 text-xs text-foreground placeholder-muted-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <button
            type="submit"
            className="min-h-[44px] px-5 py-2.5 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors"
          >
            Search
          </button>
        </form>

        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Filter className="w-3.5 h-3.5" />
          <select
            aria-label="Filter by target type"
            value={targetFilter}
            onChange={(e) => {
              setTargetFilter(e.target.value);
              setPage(1);
            }}
            className="min-h-[44px] bg-surface border border-input rounded-xl px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="">All Targets</option>
            <option value="user">User</option>
            <option value="interview">Interview</option>
            <option value="payment">Payment</option>
            <option value="setting">Setting</option>
            <option value="problem">DSA Problem</option>
            <option value="export">Data Export</option>
          </select>
        </div>
      </div>

      {/* Timeline */}
      {error ? (
        <AdminErrorState
          title="Failed to Load Audit Trail"
          error={error}
          requestId={requestId}
          onRetry={fetchLogs}
          isRetrying={retrying}
        />
      ) : loading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-20 w-full rounded-xl" />
          ))}
        </div>
      ) : logs.length === 0 ? (
        <AdminEmptyState
          icon={FileCheck2}
          title="No audit events found"
          description="Try removing filters or searching with a different actor email."
        />
      ) : (
        <div className="rounded-xl bg-card border border-border shadow-sm overflow-hidden">
          <div className="divide-y divide-border">
            {logs.map((log) => {
              const isExpanded = expandedLogId === log.id;
              const actionTone =
                log.action.includes("deleted") || log.action.includes("suspended")
                  ? "danger"
                  : log.action.includes("sensitive")
                  ? "warning"
                  : log.action.includes("credit")
                  ? "success"
                  : "indigo";

              return (
                <div key={log.id} className="p-4 sm:p-5 hover:bg-surface/70 transition-colors space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <AdminBadge tone={actionTone}>{log.action}</AdminBadge>
                      <span className="text-xs font-semibold text-foreground truncate">
                        {log.admin_email}
                      </span>
                      <span className="text-xs text-muted-foreground font-mono">
                        → {log.target_type}:{log.target_id ? log.target_id.slice(0, 14) : "system"}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 text-[11px] text-muted-foreground shrink-0">
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Clock className="w-3 h-3" />
                        {new Date(log.created_at).toLocaleString()}
                      </span>
                      <span className="font-mono hidden sm:inline">
                        {log.ip_address || "127.0.0.1"}
                      </span>
                      {log.details && (
                        <button
                          type="button"
                          onClick={() => setExpandedLogId(isExpanded ? null : log.id)}
                          className="text-xs font-semibold text-accent-text hover:underline"
                        >
                          {isExpanded ? "Hide payload" : "Payload"}
                        </button>
                      )}
                    </div>
                  </div>

                  {isExpanded && log.details && (
                    <pre className="mt-2 p-3 rounded-xl bg-surface border border-border font-mono text-[11px] text-secondary overflow-x-auto">
                      {JSON.stringify(log.details, null, 2)}
                    </pre>
                  )}
                </div>
              );
            })}
          </div>

          {totalPages > 1 && (
            <div className="p-4 border-t border-border flex items-center justify-between text-xs text-muted-foreground">
              <span>
                Page {page} of {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage(page - 1)}
                  className="min-h-[36px] min-w-[36px] p-1.5 rounded-lg border border-border disabled:opacity-40 hover:bg-muted text-foreground flex items-center justify-center"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage(page + 1)}
                  className="min-h-[36px] min-w-[36px] p-1.5 rounded-lg border border-border disabled:opacity-40 hover:bg-muted text-foreground flex items-center justify-center"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
