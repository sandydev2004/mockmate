"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Eye,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Clock,
  CheckCircle2,
  ExternalLink,
  MessageSquare,
} from "lucide-react";
import { adminFetch } from "@/lib/admin-fetch";
import { AdminBadge, AdminDrawer } from "@/components/admin/AdminUi";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { useAdminToast } from "@/components/admin/AdminToast";
import { Spinner } from "@/components/loading";

interface InterviewDetailDrawerProps {
  interviewId: string | null;
  onClose: () => void;
  onReviewed?: (interviewId: string, verdict: string) => void;
}

export function InterviewDetailDrawer({
  interviewId,
  onClose,
  onReviewed,
}: InterviewDetailDrawerProps) {
  const toast = useAdminToast();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [revealedSensitive, setRevealedSensitive] = useState(false);
  const [showSensitiveConfirm, setShowSensitiveConfirm] = useState(false);
  const [revealingLoading, setRevealingLoading] = useState(false);

  const [verdict, setVerdict] = useState<"approved" | "flagged" | "inconclusive">("approved");
  const [notes, setNotes] = useState("");
  const [savingReview, setSavingReview] = useState(false);

  useEffect(() => {
    if (!interviewId) {
      setData(null);
      setRevealedSensitive(false);
      setError(null);
      return;
    }

    let cancelled = false;
    async function loadDetail() {
      setLoading(true);
      setError(null);
      setRevealedSensitive(false);
      const res = await adminFetch<any>(`/api/admin/interviews/${interviewId}`);
      if (cancelled) return;
      if (res.error) {
        setError(res.error);
      } else if (res.data) {
        setData(res.data);
        setVerdict(res.data.interview?.admin_review_verdict || "approved");
        setNotes(res.data.interview?.admin_notes || "");
      }
      setLoading(false);
    }

    loadDetail();
    return () => {
      cancelled = true;
    };
  }, [interviewId]);

  const handleConfirmRevealSensitive = async () => {
    if (!interviewId) return;
    setShowSensitiveConfirm(false);
    setRevealingLoading(true);
    try {
      const res = await fetch(`/api/admin/interviews/${interviewId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "log_sensitive_access",
          type: "all",
        }),
      });
      if (!res.ok) throw new Error("Failed to authorize sensitive data access");
      setRevealedSensitive(true);
      toast.success("Sensitive transcript & integrity access audit-logged.");
    } catch (err: any) {
      toast.error(err?.message || "Failed to log sensitive access");
    } finally {
      setRevealingLoading(false);
    }
  };

  const handleSaveReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!interviewId) return;
    setSavingReview(true);
    try {
      const res = await fetch(`/api/admin/interviews/${interviewId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "review", verdict, notes }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to save review");
      toast.success(`Session marked as ${verdict}.`);
      onReviewed?.(interviewId, verdict);
    } catch (err: any) {
      toast.error(err?.message || "Failed to submit review");
    } finally {
      setSavingReview(false);
    }
  };

  const interview = data?.interview;
  const summary = data?.integritySummary;
  const riskLevel = (summary?.risk_level || interview?.risk_level || "Low") as string;
  const riskTone =
    riskLevel === "High" ? "danger" : riskLevel === "Medium" ? "warning" : "success";

  return (
    <>
      <AdminDrawer
        isOpen={Boolean(interviewId)}
        onClose={onClose}
        title={interview ? `${interview.role} · ${interview.round?.toUpperCase()}` : "Interview Inspection"}
        subtitle={interview ? `Session ID: ${interview.id}` : "Loading session details..."}
      >
        {loading ? (
          <div className="py-16 flex flex-col items-center justify-center gap-3 text-xs text-muted-foreground">
            <Spinner size="lg" className="text-indigo-600 dark:text-indigo-400" />
            <span>Loading session metadata &amp; integrity timeline...</span>
          </div>
        ) : error ? (
          <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        ) : interview ? (
          <div className="space-y-5">
            {/* Summary Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-xl bg-surface border border-border">
                <div className="text-[11px] text-muted-foreground">Status</div>
                <div className="mt-1">
                  <AdminBadge tone={interview.status === "completed" ? "success" : "neutral"}>
                    {interview.status}
                  </AdminBadge>
                </div>
              </div>
              <div className="p-3 rounded-xl bg-surface border border-border">
                <div className="text-[11px] text-muted-foreground">Risk Rating</div>
                <div className="mt-1">
                  <AdminBadge tone={riskTone}>{riskLevel} Risk</AdminBadge>
                </div>
              </div>
              <div className="p-3 rounded-xl bg-surface border border-border">
                <div className="text-[11px] text-muted-foreground">Strikes</div>
                <div className="text-base font-bold text-foreground mt-0.5">
                  {interview.strikes ?? 0}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-surface border border-border">
                <div className="text-[11px] text-muted-foreground">Score</div>
                <div className="text-base font-bold text-foreground mt-0.5">
                  {interview.overall_score !== null && interview.overall_score !== undefined
                    ? `${interview.overall_score}/100`
                    : "—"}
                </div>
              </div>
            </div>

            {interview.auto_submit_reason && (
              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/80 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <strong>Auto-Submitted:</strong> {interview.auto_submit_reason}
                </div>
              </div>
            )}

            {/* Integrity Timeline */}
            <div className="p-4 rounded-xl bg-surface border border-border space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" /> Integrity Timeline ({(data?.integrityEvents || []).length})
                </h3>
                <Link
                  href={`/admin/interviews/${interview.id}`}
                  className="text-xs font-medium text-accent-text hover:underline inline-flex items-center gap-1"
                >
                  <span>Full page</span>
                  <ExternalLink className="w-3 h-3" />
                </Link>
              </div>

              {(data?.integrityEvents || []).length === 0 ? (
                <p className="text-xs text-muted-foreground">No proctoring anomalies logged.</p>
              ) : (
                <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                  {data.integrityEvents.map((ev: any, idx: number) => (
                    <div
                      key={ev.id || idx}
                      className="p-2.5 rounded-lg bg-card border border-border flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="font-medium text-foreground capitalize">
                        {String(ev.event_type || "event").replace(/_/g, " ")}
                      </span>
                      <span className="text-[11px] font-mono text-muted-foreground shrink-0">
                        {new Date(ev.created_at).toLocaleTimeString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Sensitive Candidate Transcript Gate */}
            <div className="p-4 rounded-xl bg-surface border border-border space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <MessageSquare className="w-3.5 h-3.5" /> Transcript &amp; Resume Context
                </h3>
                {revealedSensitive && (
                  <AdminBadge tone="success">
                    <ShieldCheck className="w-3 h-3" /> Audit Logged
                  </AdminBadge>
                )}
              </div>

              {!revealedSensitive ? (
                <div className="p-5 rounded-xl bg-card border border-border text-center space-y-3">
                  <Lock className="w-5 h-5 text-amber-600 dark:text-amber-400 mx-auto" />
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-foreground">
                      Sensitive Candidate Data Protected
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Revealing conversation transcripts and resume text requires confirmation and records an immutable audit event.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={revealingLoading}
                    onClick={() => setShowSensitiveConfirm(true)}
                    className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>{revealingLoading ? "Authorizing..." : "View Sensitive Data"}</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                  {(data?.messages || []).length === 0 ? (
                    <p className="text-xs text-muted-foreground">No transcript messages recorded.</p>
                  ) : (
                    data.messages.map((m: any, idx: number) => (
                      <div
                        key={m.id || idx}
                        className="p-3 rounded-xl bg-card border border-border space-y-1 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-foreground uppercase text-[10px]">
                            {m.sender === "ai" ? "AI Interviewer" : "Candidate"}
                          </span>
                          <span className="text-[10px] text-muted-foreground">
                            {m.created_at ? new Date(m.created_at).toLocaleTimeString() : ""}
                          </span>
                        </div>
                        <p className="text-secondary leading-relaxed whitespace-pre-wrap break-words">
                          {m.content}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* Admin Verdict Form */}
            <form
              onSubmit={handleSaveReview}
              className="p-4 rounded-xl bg-surface border border-border space-y-3"
            >
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Administrative Verdict
              </h3>
              <div className="grid grid-cols-3 gap-2">
                {(["approved", "flagged", "inconclusive"] as const).map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setVerdict(opt)}
                    className={`min-h-[40px] px-3 py-2 rounded-xl text-xs font-semibold capitalize border transition-colors ${
                      verdict === opt
                        ? "bg-indigo-600 text-white border-indigo-600"
                        : "bg-card text-foreground border-border hover:bg-muted"
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Internal review notes..."
                className="w-full rounded-xl border border-input bg-card p-2.5 text-xs text-foreground placeholder-muted-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <button
                type="submit"
                disabled={savingReview}
                className="w-full min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{savingReview ? "Saving Verdict..." : "Save Review Verdict"}</span>
              </button>
            </form>
          </div>
        ) : null}
      </AdminDrawer>

      <ConfirmDialog
        isOpen={showSensitiveConfirm}
        title="Reveal Sensitive Candidate Data?"
        message="This action unmasks candidate interview transcripts and resume text and creates an immutable audit trail entry under your administrator account."
        confirmText="View Sensitive Data"
        onConfirm={handleConfirmRevealSensitive}
        onCancel={() => setShowSensitiveConfirm(false)}
      />
    </>
  );
}
