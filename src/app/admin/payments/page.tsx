"use client";

import { useEffect, useState } from "react";
import {
  CreditCard,
  Filter,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  XCircle,
  IndianRupee,
} from "lucide-react";
import { adminFetch, adminMutate } from "@/lib/admin-fetch";
import { AdminErrorState } from "@/components/admin/AdminErrorState";
import {
  AdminBadge,
  AdminEmptyState,
  AdminPageHeader,
  AdminTableSkeleton,
} from "@/components/admin/AdminUi";
import { useAdminToast } from "@/components/admin/AdminToast";
import { StepUpTotpModal } from "@/components/admin/StepUpTotpModal";
import { Skeleton } from "@/components/loading";

interface PaymentRow {
  id: string;
  user_id: string;
  user_email: string;
  user_name: string;
  razorpay_order_id: string;
  razorpay_payment_id: string | null;
  amount: number;
  amount_inr: number;
  credits_added: number;
  status: "paid" | "failed" | "created";
  created_at: string;
}

interface PaymentSummary {
  totalCount: number;
  paidCount: number;
  failedCount: number;
  pendingCount: number;
  paidRevenueInr: number;
}

export default function AdminPaymentsPage() {
  const toast = useAdminToast();
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [summary, setSummary] = useState<PaymentSummary>({
    totalCount: 0,
    paidCount: 0,
    failedCount: 0,
    pendingCount: 0,
    paidRevenueInr: 0,
  });
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [statusFilter, setStatusFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | undefined>();
  const [retrying, setRetrying] = useState(false);

  const [selectedPayment, setSelectedPayment] = useState<PaymentRow | null>(null);
  const [grantCredits, setGrantCredits] = useState<number>(5);
  const [grantReason, setGrantReason] = useState("");
  const [grantError, setGrantError] = useState("");
  const [grantLoading, setGrantLoading] = useState(false);
  const [stepUpPendingGrant, setStepUpPendingGrant] = useState(false);

  const fetchPayments = async () => {
    if (payments.length === 0) setLoading(true);
    else setRetrying(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: page.toString(),
        limit: "15",
        status: statusFilter,
      });

      const result = await adminFetch<{
        payments: PaymentRow[];
        total: number;
        totalPages: number;
        summary?: PaymentSummary;
      }>(`/api/admin/payments?${params.toString()}`);

      if (result.error) {
        setError(result.error);
        setRequestId(result.requestId);
      } else if (result.data) {
        const list = result.data.payments || [];
        setPayments(list);
        setTotal(result.data.total || 0);
        setTotalPages(result.data.totalPages || 1);
        setSummary(
          result.data.summary || {
            totalCount: result.data.total || list.length,
            paidCount: list.filter((p) => p.status === "paid").length,
            failedCount: list.filter((p) => p.status === "failed").length,
            pendingCount: list.filter((p) => p.status === "created").length,
            paidRevenueInr: list
              .filter((p) => p.status === "paid")
              .reduce((acc, p) => acc + (p.amount_inr || 0), 0),
          }
        );
      }
    } catch (err: any) {
      setError(err.message || "Failed to load payments");
    } finally {
      setLoading(false);
      setRetrying(false);
    }
  };

  useEffect(() => {
    fetchPayments();
  }, [page, statusFilter]);

  const handleManualGrant = async () => {
    if (!selectedPayment) return;
    if (!grantReason.trim() || grantReason.trim().length < 5) {
      setGrantError("A detailed reason is required (minimum 5 characters).");
      return;
    }

    setGrantLoading(true);
    setGrantError("");
    try {
      const res = await adminMutate("/api/admin/payments", {
        method: "POST",
        body: JSON.stringify({
          payment_id: selectedPayment.id,
          credits_to_add: grantCredits,
          reason: grantReason.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 && data?.code === "STEP_UP_REQUIRED") {
        setStepUpPendingGrant(true);
        return;
      }
      if (!res.ok) throw new Error(data.error || "Failed to grant credits");

      toast.success(data.message || "Credits granted and transaction settled.");
      setSelectedPayment(null);
      setGrantReason("");
      fetchPayments();
    } catch (err: any) {
      setGrantError(err.message);
    } finally {
      setGrantLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Payments & Billing"
        description="Audit Razorpay orders, revenue settlements, and manually fulfill verified gateway exceptions."
        actions={<AdminBadge tone="neutral">Total Orders: {total}</AdminBadge>}
      />

      {/* Summary Cards */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 w-full rounded-xl" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-5 rounded-xl bg-card border border-border shadow-sm flex items-center justify-between">
            <div>
              <div className="text-xs font-medium text-muted-foreground">Total Orders</div>
              <div className="text-2xl font-bold text-foreground mt-1">{summary.totalCount}</div>
              <div className="text-xs text-muted-foreground mt-0.5">
                ₹{summary.paidRevenueInr.toLocaleString()} settled
              </div>
            </div>
            <div className="w-9 h-9 rounded-lg bg-accent-soft text-accent-text flex items-center justify-center">
              <IndianRupee className="w-4 h-4" />
            </div>
          </div>

          <div className="p-5 rounded-xl bg-card border border-border shadow-sm flex items-center justify-between">
            <div>
              <div className="text-xs font-medium text-muted-foreground">Successful</div>
              <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
                {summary.paidCount}
              </div>
              <div className="text-xs text-muted-foreground mt-0.5">Verified paid</div>
            </div>
            <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>

          <div className="p-5 rounded-xl bg-card border border-border shadow-sm flex items-center justify-between">
            <div>
              <div className="text-xs font-medium text-muted-foreground">Failed / Pending</div>
              <div className="text-2xl font-bold text-rose-600 dark:text-rose-400 mt-1">
                {summary.failedCount + summary.pendingCount}
              </div>
              <div className="text-xs text-muted-foreground mt-0.5">
                {summary.failedCount} failed · {summary.pendingCount} pending
              </div>
            </div>
            <div className="w-9 h-9 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center">
              <XCircle className="w-4 h-4" />
            </div>
          </div>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="p-4 rounded-xl bg-card border border-border shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Filter className="w-3.5 h-3.5" />
          <span>Status Filter:</span>
          <select
            aria-label="Filter payments by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="min-h-[40px] bg-surface border border-input rounded-xl px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="all">All Transactions</option>
            <option value="paid">Paid / Settled</option>
            <option value="failed">Failed / Dropped</option>
            <option value="created">Pending / Created</option>
          </select>
        </div>
      </div>

      {/* Table or Friendly Empty/Error State */}
      {error ? (
        <AdminErrorState
          title="Failed to Load Payments"
          error={error}
          requestId={requestId}
          onRetry={fetchPayments}
          isRetrying={retrying}
        />
      ) : loading ? (
        <AdminTableSkeleton cols={8} rows={5} />
      ) : payments.length === 0 ? (
        <AdminEmptyState
          icon={CreditCard}
          title="No payment transactions yet"
          description="Razorpay credit orders and settled transactions will appear here once candidates purchase packs."
        />
      ) : (
        <div className="rounded-xl bg-card border border-border shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-xs">
              <thead className="bg-surface border-b border-border text-muted-foreground uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="p-4 font-semibold">Candidate</th>
                  <th className="p-4 font-semibold">Razorpay Order ID</th>
                  <th className="p-4 font-semibold">Payment ID</th>
                  <th className="p-4 font-semibold">Amount</th>
                  <th className="p-4 font-semibold">Credits</th>
                  <th className="p-4 font-semibold">Status</th>
                  <th className="p-4 font-semibold">Date</th>
                  <th className="p-4 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {payments.map((p) => (
                  <tr key={p.id} className="hover:bg-surface/80 transition-colors">
                    <td className="p-4">
                      <div className="font-semibold text-foreground">{p.user_name}</div>
                      <div className="text-muted-foreground text-[11px]">{p.user_email}</div>
                    </td>
                    <td className="p-4 font-mono text-secondary">{p.razorpay_order_id}</td>
                    <td className="p-4 font-mono text-muted-foreground">
                      {p.razorpay_payment_id || "—"}
                    </td>
                    <td className="p-4 font-bold text-foreground">₹{p.amount_inr}</td>
                    <td className="p-4">
                      <AdminBadge tone="indigo">+{p.credits_added}</AdminBadge>
                    </td>
                    <td className="p-4">
                      <AdminBadge
                        tone={
                          p.status === "paid"
                            ? "success"
                            : p.status === "failed"
                            ? "danger"
                            : "warning"
                        }
                      >
                        {p.status}
                      </AdminBadge>
                    </td>
                    <td className="p-4 text-muted-foreground whitespace-nowrap">
                      {new Date(p.created_at).toLocaleDateString()}
                    </td>
                    <td className="p-4 text-right">
                      {p.status !== "paid" ? (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedPayment(p);
                            setGrantCredits(p.credits_added || 5);
                            setGrantReason("");
                            setGrantError("");
                          }}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800 transition-colors"
                        >
                          Manual Grant
                        </button>
                      ) : (
                        <span className="text-[11px] text-muted-foreground">Settled</span>
                      )}
                    </td>
                  </tr>
                ))}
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

      {/* Manual Grant Modal */}
      {selectedPayment && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-card border border-border rounded-xl max-w-md w-full p-6 shadow-xl space-y-4">
            <h3 className="text-base font-semibold text-foreground">Manual Credit Grant</h3>
            <p className="text-xs text-muted-foreground">
              Order: <span className="text-foreground font-mono">{selectedPayment.razorpay_order_id}</span>
              <br />
              Candidate: <span className="text-foreground font-medium">{selectedPayment.user_email}</span>
            </p>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-secondary mb-1">
                  Credits to Fulfill
                </label>
                <input
                  type="number"
                  min="1"
                  value={grantCredits}
                  onChange={(e) => setGrantCredits(parseInt(e.target.value || "1", 10))}
                  className="w-full bg-surface border border-input rounded-xl p-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-secondary mb-1">
                  Reason / Verification Reference <span className="text-rose-500">*</span>
                </label>
                <textarea
                  rows={3}
                  placeholder="e.g. UPI reference verified; Razorpay webhook timed out."
                  value={grantReason}
                  onChange={(e) => setGrantReason(e.target.value)}
                  className="w-full bg-surface border border-input rounded-xl p-2.5 text-xs text-foreground placeholder-muted-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              {grantError && (
                <div className="text-xs text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{grantError}</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setSelectedPayment(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold bg-muted hover:bg-border text-foreground"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={grantLoading}
                onClick={handleManualGrant}
                className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50"
              >
                {grantLoading ? "Granting..." : "Fulfill Credits & Mark Paid"}
              </button>
            </div>
          </div>
        </div>
      )}

      <StepUpTotpModal
        open={stepUpPendingGrant}
        title="Verify Authenticator for Bulk Credit Fulfillment"
        description="Manually granting 20 or more credits requires a fresh 6-digit authenticator code (valid for 5 minutes)."
        onClose={() => setStepUpPendingGrant(false)}
        onVerified={() => {
          setStepUpPendingGrant(false);
          handleManualGrant();
        }}
      />
    </div>
  );
}
