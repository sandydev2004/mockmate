"use client";

import { useEffect, useState } from "react";
import {
  ShieldAlert,
  CheckCircle2,
  XCircle,
  ExternalLink,
  RefreshCw,
} from "lucide-react";
import { adminFetch } from "@/lib/admin-fetch";
import { AdminErrorState } from "@/components/admin/AdminErrorState";
import {
  AdminBadge,
  AdminEmptyState,
  AdminPageHeader,
} from "@/components/admin/AdminUi";
import { InterviewDetailDrawer } from "@/components/admin/InterviewDetailDrawer";
import { useAdminToast } from "@/components/admin/AdminToast";
import { Skeleton } from "@/components/loading";

export default function AdminIntegrityQueuePage() {
  const toast = useAdminToast();
  const [queue, setQueue] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | undefined>();
  const [retrying, setRetrying] = useState(false);
  const [actionId, setActionId] = useState<string | null>(null);
  const [selectedInterviewId, setSelectedInterviewId] = useState<string | null>(null);

  const fetchQueue = async () => {
    if (queue.length === 0) setLoading(true);
    else setRetrying(true);
    setError(null);
    try {
      const result = await adminFetch<{ queue: any[] }>("/api/admin/integrity");
      if (result.error) {
        setError(result.error);
        setRequestId(result.requestId);
      } else if (result.data) {
        setQueue(result.data.queue || []);
      }
    } catch (err: any) {
      setError(err.message || "Failed to load queue");
    } finally {
      setLoading(false);
      setRetrying(false);
    }
  };

  useEffect(() => {
    fetchQueue();
  }, []);

  const handleQuickVerdict = async (interviewId: string, verdict: "approved" | "flagged") => {
    setActionId(interviewId);
    try {
      const res = await fetch(`/api/admin/interviews/${interviewId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "review",
          verdict,
          notes: `Quick review verdict from integrity queue: ${verdict}`,
        }),
      });
      if (!res.ok) throw new Error("Failed to submit verdict");
      setQueue((prev) => prev.filter((item) => item.id !== interviewId));
      toast.success(`Session marked as ${verdict}.`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to update verdict");
    } finally {
      setActionId(null);
    }
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Integrity Review Queue"
        description="Sessions with High / Medium integrity risk or auto-submit triggers awaiting administrative review."
        actions={
          <>
            <AdminBadge tone={queue.length > 0 ? "warning" : "success"}>
              {queue.length} Pending
            </AdminBadge>
            <button
              type="button"
              onClick={fetchQueue}
              disabled={retrying}
              className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold bg-card border border-border text-foreground hover:bg-muted inline-flex items-center gap-1.5 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${retrying ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
          </>
        }
      />

      {error ? (
        <AdminErrorState
          title="Failed to Load Integrity Queue"
          error={error}
          requestId={requestId}
          onRetry={fetchQueue}
          isRetrying={retrying}
        />
      ) : loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 w-full rounded-xl" />
          ))}
        </div>
      ) : queue.length === 0 ? (
        <AdminEmptyState
          icon={ShieldAlert}
          title="Review queue is clear"
          description="All flagged or high-risk candidate interviews have been reviewed."
        />
      ) : (
        <div className="space-y-3">
          {queue.map((item) => (
            <div
              key={item.id}
              className="p-5 rounded-xl bg-card border border-border shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-4 hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors"
            >
              <div className="space-y-2 flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <AdminBadge tone={item.risk_level === "High" ? "danger" : "warning"}>
                    {item.risk_level} Risk ({item.risk_score})
                  </AdminBadge>
                  <AdminBadge tone="indigo">{String(item.round || "").toUpperCase()}</AdminBadge>
                  <AdminBadge tone="neutral">{item.strikes ?? 0} strikes</AdminBadge>
                  <span className="text-xs text-muted-foreground font-medium truncate">
                    {item.user_email}
                  </span>
                </div>

                {item.auto_submit_reason && (
                  <p className="text-xs text-amber-800 dark:text-amber-300">
                    <strong>Auto-Submit:</strong> {item.auto_submit_reason}
                  </p>
                )}

                {item.top_risk_reasons && item.top_risk_reasons.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    {item.top_risk_reasons.map((r: string, idx: number) => (
                      <span
                        key={idx}
                        className="px-2 py-0.5 rounded-md bg-surface border border-border text-secondary"
                      >
                        {r}
                      </span>
                    ))}
                  </div>
                )}

                <div className="text-[11px] text-muted-foreground">
                  Started: {new Date(item.started_at).toLocaleString()}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setSelectedInterviewId(item.id)}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl border border-border bg-surface hover:bg-muted text-xs font-medium text-foreground inline-flex items-center gap-1.5 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Inspect</span>
                </button>

                <button
                  type="button"
                  disabled={actionId === item.id}
                  onClick={() => handleQuickVerdict(item.id, "approved")}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50 inline-flex items-center gap-1.5 transition-colors"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Approve</span>
                </button>

                <button
                  type="button"
                  disabled={actionId === item.id}
                  onClick={() => handleQuickVerdict(item.id, "flagged")}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50 inline-flex items-center gap-1.5 transition-colors"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Flag</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <InterviewDetailDrawer
        interviewId={selectedInterviewId}
        onClose={() => setSelectedInterviewId(null)}
        onReviewed={(reviewedId) => {
          setQueue((prev) => prev.filter((item) => item.id !== reviewedId));
        }}
      />
    </div>
  );
}
