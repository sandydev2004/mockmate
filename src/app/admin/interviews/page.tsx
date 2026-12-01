"use client";

import { useEffect, useState } from "react";
import {
  Video,
  Search,
  Filter,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
} from "lucide-react";
import { adminFetch } from "@/lib/admin-fetch";
import { AdminErrorState } from "@/components/admin/AdminErrorState";
import {
  AdminBadge,
  AdminEmptyState,
  AdminPageHeader,
  AdminTableSkeleton,
} from "@/components/admin/AdminUi";
import { InterviewDetailDrawer } from "@/components/admin/InterviewDetailDrawer";

interface InterviewRow {
  id: string;
  user_id: string;
  user_email: string;
  user_name: string;
  role: string;
  company_type: string;
  difficulty: string;
  round: string;
  status: string;
  mode: string;
  strikes: number;
  auto_submit_reason: string | null;
  overall_score: number | null;
  risk_level: "Low" | "Medium" | "High";
  risk_score: number;
  admin_reviewed: boolean;
  admin_review_verdict: string | null;
  started_at: string;
  is_admin_test?: boolean;
}

export default function AdminInterviewsPage() {
  const [interviews, setInterviews] = useState<InterviewRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | undefined>();
  const [retrying, setRetrying] = useState(false);

  const [selectedInterviewId, setSelectedInterviewId] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [roundFilter, setRoundFilter] = useState("all");
  const [riskFilter, setRiskFilter] = useState("all");
  const [autoSubmitFilter, setAutoSubmitFilter] = useState("all");
  const [reviewedFilter, setReviewedFilter] = useState("all");
  const [adminTestFilter, setAdminTestFilter] = useState("all");

  const fetchInterviews = async () => {
    if (interviews.length === 0) setLoading(true);
    else setRetrying(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: page.toString(),
        limit: "15",
        status: statusFilter,
        round: roundFilter,
        risk: riskFilter,
      });
      if (search) params.set("q", search);
      if (autoSubmitFilter !== "all") params.set("auto_submitted", autoSubmitFilter);
      if (reviewedFilter !== "all") params.set("admin_reviewed", reviewedFilter);
      if (adminTestFilter !== "all") params.set("is_admin_test", adminTestFilter);

      const result = await adminFetch<{
        interviews: InterviewRow[];
        total: number;
        totalPages: number;
      }>(`/api/admin/interviews?${params.toString()}`);

      if (result.error) {
        setError(result.error);
        setRequestId(result.requestId);
      } else if (result.data) {
        setInterviews(result.data.interviews || []);
        setTotal(result.data.total || 0);
        setTotalPages(result.data.totalPages || 1);
      }
    } catch (err: any) {
      setError(err.message || "Failed to load interviews");
    } finally {
      setLoading(false);
      setRetrying(false);
    }
  };

  useEffect(() => {
    fetchInterviews();
  }, [page, statusFilter, roundFilter, riskFilter, autoSubmitFilter, reviewedFilter, adminTestFilter]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    fetchInterviews();
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Interview Sessions"
        description="Inspect candidate interviews, integrity signals, risk levels, and administrative review verdicts."
        actions={<AdminBadge tone="neutral">Total Sessions: {total}</AdminBadge>}
      />

      {/* Filter Toolbar */}
      <div className="p-4 rounded-xl bg-card border border-border shadow-sm space-y-3">
        <form onSubmit={handleSearchSubmit} className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search by candidate email or interview ID..."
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

        <div className="flex flex-wrap gap-2.5 items-center text-xs text-muted-foreground">
          <Filter className="w-3.5 h-3.5" />
          {[
            {
              label: "Round",
              value: roundFilter,
              setter: setRoundFilter,
              options: [
                ["all", "All Rounds"],
                ["dsa", "DSA"],
                ["hr", "HR"],
                ["cs_fundamentals", "CS Fundamentals"],
                ["system_design", "System Design"],
              ],
            },
            {
              label: "Status",
              value: statusFilter,
              setter: setStatusFilter,
              options: [
                ["all", "All Statuses"],
                ["completed", "Completed"],
                ["in_progress", "In Progress"],
                ["abandoned", "Abandoned"],
              ],
            },
            {
              label: "Risk",
              value: riskFilter,
              setter: setRiskFilter,
              options: [
                ["all", "All Risk Levels"],
                ["high", "High Risk"],
                ["medium", "Medium Risk"],
                ["low", "Low Risk"],
              ],
            },
            {
              label: "Auto-Submit",
              value: autoSubmitFilter,
              setter: setAutoSubmitFilter,
              options: [
                ["all", "All Auto-Submit"],
                ["true", "Auto-Submitted"],
                ["false", "Normal Finish"],
              ],
            },
            {
              label: "Review",
              value: reviewedFilter,
              setter: setReviewedFilter,
              options: [
                ["all", "All Reviews"],
                ["true", "Reviewed"],
                ["false", "Pending Review"],
              ],
            },
            {
              label: "Type",
              value: adminTestFilter,
              setter: setAdminTestFilter,
              options: [
                ["all", "All Sessions"],
                ["false", "Candidate Only"],
                ["true", "Admin Test Only"],
              ],
            },
          ].map((f) => (
            <select
              key={f.label}
              aria-label={f.label}
              value={f.value}
              onChange={(e) => {
                f.setter(e.target.value);
                setPage(1);
              }}
              className="min-h-[40px] bg-surface border border-input rounded-xl px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              {f.options.map(([val, text]) => (
                <option key={val} value={val}>
                  {text}
                </option>
              ))}
            </select>
          ))}
        </div>
      </div>

      {/* Table or Empty/Error */}
      {error ? (
        <AdminErrorState
          title="Failed to Load Interviews"
          error={error}
          requestId={requestId}
          onRetry={fetchInterviews}
          isRetrying={retrying}
        />
      ) : loading ? (
        <AdminTableSkeleton cols={7} rows={6} />
      ) : interviews.length === 0 ? (
        <AdminEmptyState
          icon={Video}
          title="No interview sessions found"
          description="Try broadening your status, round, or risk-level filters."
        />
      ) : (
        <div className="rounded-xl bg-card border border-border shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-xs">
              <thead className="bg-surface border-b border-border text-muted-foreground uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="p-4 font-semibold">Candidate</th>
                  <th className="p-4 font-semibold">Round &amp; Role</th>
                  <th className="p-4 font-semibold">Status &amp; Score</th>
                  <th className="p-4 font-semibold">Risk Rating</th>
                  <th className="p-4 font-semibold">Integrity Signals</th>
                  <th className="p-4 font-semibold">Started</th>
                  <th className="p-4 font-semibold text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {interviews.map((inv) => {
                  const riskTone =
                    inv.risk_level === "High"
                      ? "danger"
                      : inv.risk_level === "Medium"
                      ? "warning"
                      : "success";

                  return (
                    <tr
                      key={inv.id}
                      onClick={() => setSelectedInterviewId(inv.id)}
                      className="hover:bg-surface/80 transition-colors cursor-pointer"
                    >
                      <td className="p-4">
                        <div className="font-semibold text-foreground">
                          {inv.user_name || "Candidate"}
                        </div>
                        <div className="text-[11px] text-muted-foreground">{inv.user_email}</div>
                      </td>
                      <td className="p-4">
                        <div className="flex items-center gap-1.5">
                          <AdminBadge tone="indigo">{inv.round}</AdminBadge>
                          <span className="font-medium text-foreground">{inv.role}</span>
                        </div>
                        <div className="text-[11px] text-muted-foreground mt-1 capitalize">
                          {inv.difficulty} · {inv.mode}
                        </div>
                      </td>
                      <td className="p-4">
                        <div className="flex items-center gap-2">
                          <AdminBadge tone={inv.status === "completed" ? "success" : "neutral"}>
                            {inv.status}
                          </AdminBadge>
                          {inv.status === "completed" && inv.overall_score !== null && (
                            <span className="font-bold text-foreground">
                              {inv.overall_score}/100
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-4">
                        <AdminBadge tone={riskTone}>
                          {inv.risk_level} ({inv.risk_score})
                        </AdminBadge>
                      </td>
                      <td className="p-4">
                        <div className="flex flex-wrap gap-1.5">
                          <AdminBadge tone={inv.strikes > 0 ? "warning" : "neutral"}>
                            {inv.strikes} strikes
                          </AdminBadge>
                          {inv.auto_submit_reason && (
                            <AdminBadge tone="danger">Auto-submit</AdminBadge>
                          )}
                          {inv.admin_reviewed && (
                            <AdminBadge tone="indigo">
                              {inv.admin_review_verdict || "Reviewed"}
                            </AdminBadge>
                          )}
                        </div>
                      </td>
                      <td className="p-4 text-muted-foreground whitespace-nowrap">
                        {new Date(inv.started_at).toLocaleDateString()}
                      </td>
                      <td className="p-4 text-right" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => setSelectedInterviewId(inv.id)}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg border border-border bg-surface hover:bg-muted text-foreground text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                        >
                          <span>Inspect</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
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

      <InterviewDetailDrawer
        interviewId={selectedInterviewId}
        onClose={() => setSelectedInterviewId(null)}
        onReviewed={() => fetchInterviews()}
      />
    </div>
  );
}
