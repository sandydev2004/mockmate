"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Users,
  Search,
  Filter,
  Ban,
  ChevronLeft,
  ChevronRight,
  Coins,
  ExternalLink,
  Trash2,
  MoreHorizontal,
} from "lucide-react";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { adminFetch, adminMutate } from "@/lib/admin-fetch";
import { StepUpTotpModal } from "@/components/admin/StepUpTotpModal";
import { AdminErrorState } from "@/components/admin/AdminErrorState";
import { isAdminRole } from "@/lib/admin-permissions";
import {
  AdminBadge,
  AdminDrawer,
  AdminEmptyState,
  AdminPageHeader,
  AdminTableSkeleton,
} from "@/components/admin/AdminUi";
import { useAdminToast } from "@/components/admin/AdminToast";
import { Spinner } from "@/components/loading";

interface UserItem {
  id: string;
  email: string;
  full_name: string | null;
  credits: number;
  role: "user" | "support" | "admin" | "super_admin";
  is_suspended: boolean;
  is_deleted?: boolean;
  target_role: string | null;
  target_company_type: string | null;
  interviews_count: number;
  created_at: string;
}

function getInitials(name: string | null, email: string): string {
  const src = (name || email || "U").trim();
  const parts = src.split(/[\s@._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return src.slice(0, 2).toUpperCase();
}

export default function AdminUsersPage() {
  const toast = useAdminToast();
  const [users, setUsers] = useState<UserItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [roleFilter, setRoleFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | undefined>();
  const [retrying, setRetrying] = useState(false);

  // Action menu per row
  const [openMenuUserId, setOpenMenuUserId] = useState<string | null>(null);

  // Side drawer state
  const [drawerUserId, setDrawerUserId] = useState<string | null>(null);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [drawerData, setDrawerData] = useState<any>(null);

  // Credit adjustment modal state
  const [selectedUser, setSelectedUser] = useState<UserItem | null>(null);
  const [creditDelta, setCreditDelta] = useState<number>(1);
  const [creditReason, setCreditReason] = useState("");
  const [creditError, setCreditError] = useState("");
  const [actionLoading, setActionLoading] = useState(false);

  // Suspend & Delete confirms
  const [suspendUserTarget, setSuspendUserTarget] = useState<UserItem | null>(null);
  const [deleteUserTarget, setDeleteUserTarget] = useState<UserItem | null>(null);
  const [pendingStepUpAction, setPendingStepUpAction] = useState<"credits" | "delete" | null>(null);

  const fetchUsers = async () => {
    if (users.length === 0) setLoading(true);
    else setRetrying(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: page.toString(),
        limit: "15",
        status: statusFilter,
        role: roleFilter,
      });
      if (search) params.set("q", search);

      const result = await adminFetch<{ users: UserItem[]; total: number; totalPages: number }>(
        `/api/admin/users?${params.toString()}`
      );
      if (result.error) {
        setError(result.error);
        setRequestId(result.requestId);
      } else if (result.data) {
        setUsers(result.data.users || []);
        setTotal(result.data.total || 0);
        setTotalPages(result.data.totalPages || 1);
      }
    } catch (err: any) {
      setError(err.message || "Failed to load users");
    } finally {
      setLoading(false);
      setRetrying(false);
    }
  };

  useEffect(() => {
    fetchUsers();
  }, [page, statusFilter, roleFilter]);

  useEffect(() => {
    if (!drawerUserId) {
      setDrawerData(null);
      return;
    }
    let cancelled = false;
    async function loadUserDetail() {
      setDrawerLoading(true);
      const res = await adminFetch<any>(`/api/admin/users/${drawerUserId}`);
      if (!cancelled) {
        if (res.error) toast.error(res.error);
        else setDrawerData(res.data);
        setDrawerLoading(false);
      }
    }
    loadUserDetail();
    return () => {
      cancelled = true;
    };
  }, [drawerUserId]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    fetchUsers();
  };

  const handleAdjustCredits = async () => {
    if (!selectedUser) return;
    if (!creditReason.trim() || creditReason.trim().length < 3) {
      setCreditError("A detailed reason is required (at least 3 characters).");
      return;
    }

    setActionLoading(true);
    setCreditError("");
    try {
      const res = await adminMutate(`/api/admin/users/${selectedUser.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          action: "adjust_credits",
          amount: creditDelta,
          reason: creditReason.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 && data?.code === "STEP_UP_REQUIRED") {
        setPendingStepUpAction("credits");
        return;
      }
      if (!res.ok) throw new Error(data.error || "Failed to adjust credits");

      toast.success(data.message || "Credits updated.");
      setSelectedUser(null);
      setCreditReason("");
      fetchUsers();
    } catch (err: any) {
      setCreditError(err.message || "Failed to adjust credits");
    } finally {
      setActionLoading(false);
    }
  };

  const handleToggleSuspend = async () => {
    if (!suspendUserTarget) return;
    try {
      const res = await adminMutate(`/api/admin/users/${suspendUserTarget.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          action: "toggle_suspend",
          is_suspended: !suspendUserTarget.is_suspended,
          reason: `Admin toggled suspension to ${!suspendUserTarget.is_suspended}`,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to update suspension status");

      toast.success(
        suspendUserTarget.is_suspended ? "Account unsuspended." : "Account suspended."
      );
      setSuspendUserTarget(null);
      fetchUsers();
    } catch (err: any) {
      toast.error(err?.message || "Failed to toggle suspension");
    }
  };

  const handleSoftDelete = async () => {
    if (!deleteUserTarget) return;
    try {
      const res = await adminMutate(`/api/admin/users/${deleteUserTarget.id}`, {
        method: "DELETE",
        body: JSON.stringify({ confirm: "CONFIRM_DELETE" }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 401 && json?.code === "STEP_UP_REQUIRED") {
        setPendingStepUpAction("delete");
        return;
      }
      if (!res.ok) throw new Error(json.error || "Failed to delete user");

      toast.success(json.message || "User soft-deleted.");
      setDeleteUserTarget(null);
      if (drawerUserId === deleteUserTarget.id) setDrawerUserId(null);
      fetchUsers();
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete user");
    }
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Users & Credits"
        description="Manage candidate accounts, credit quotas, roles, and suspension status."
        actions={
          <AdminBadge tone="neutral">Total Users: {total.toLocaleString()}</AdminBadge>
        }
      />

      {/* Filter Toolbar */}
      <div className="p-4 rounded-xl bg-card border border-border shadow-sm flex flex-col md:flex-row gap-3 justify-between items-stretch md:items-center">
        <form onSubmit={handleSearchSubmit} className="flex-1 flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search by name or email..."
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

        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          <div className="flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5" />
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="min-h-[44px] bg-surface border border-input rounded-xl px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="all">All Statuses</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
              <option value="deleted">Deleted</option>
            </select>
          </div>

          <select
            aria-label="Filter by role"
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value);
              setPage(1);
            }}
            className="min-h-[44px] bg-surface border border-input rounded-xl px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="all">All Roles</option>
            <option value="user">Users</option>
            <option value="support">Support</option>
            <option value="admin">Admins</option>
            <option value="super_admin">Super Admins</option>
          </select>
        </div>
      </div>

      {/* Table or Error/Empty State */}
      {error ? (
        <AdminErrorState
          title="Failed to Load Candidate Accounts"
          error={error}
          requestId={requestId}
          onRetry={fetchUsers}
          isRetrying={retrying}
        />
      ) : loading ? (
        <AdminTableSkeleton cols={7} rows={6} />
      ) : users.length === 0 ? (
        <AdminEmptyState
          icon={Users}
          title="No matching accounts found"
          description="Try clearing your search query or switching status and role filters."
        />
      ) : (
        <div className="rounded-xl bg-card border border-border shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-xs">
              <thead className="bg-surface border-b border-border text-muted-foreground uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="p-4 font-semibold">User</th>
                  <th className="p-4 font-semibold">Role</th>
                  <th className="p-4 font-semibold">Credits</th>
                  <th className="p-4 font-semibold">Interviews</th>
                  <th className="p-4 font-semibold">Status</th>
                  <th className="p-4 font-semibold">Joined</th>
                  <th className="p-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {users.map((u) => {
                  const adminRole = isAdminRole(u.role);
                  const menuOpen = openMenuUserId === u.id;
                  return (
                    <tr
                      key={u.id}
                      className="hover:bg-surface/80 transition-colors cursor-pointer"
                      onClick={() => setDrawerUserId(u.id)}
                    >
                      <td className="p-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-8 h-8 rounded-full bg-accent-soft text-accent-text font-bold text-xs flex items-center justify-center shrink-0">
                            {getInitials(u.full_name, u.email)}
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-foreground truncate">
                              {u.full_name || "Anonymous Candidate"}
                            </div>
                            <div className="text-muted-foreground text-[11px] truncate">
                              {u.email}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="p-4">
                        <AdminBadge tone={adminRole ? "indigo" : "neutral"}>
                          {u.role}
                        </AdminBadge>
                      </td>
                      <td className="p-4">
                        {adminRole ? (
                          <AdminBadge tone="indigo">Unlimited</AdminBadge>
                        ) : (
                          <AdminBadge tone={u.credits > 0 ? "warning" : "neutral"}>
                            {u.credits} {u.credits === 1 ? "credit" : "credits"}
                          </AdminBadge>
                        )}
                      </td>
                      <td className="p-4 text-secondary font-medium">{u.interviews_count}</td>
                      <td className="p-4">
                        {u.is_deleted ? (
                          <AdminBadge tone="danger">Deleted</AdminBadge>
                        ) : u.is_suspended ? (
                          <AdminBadge tone="danger">Suspended</AdminBadge>
                        ) : (
                          <AdminBadge tone="success">Active</AdminBadge>
                        )}
                      </td>
                      <td className="p-4 text-muted-foreground whitespace-nowrap">
                        {new Date(u.created_at).toLocaleDateString()}
                      </td>
                      <td className="p-4 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="relative inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDrawerUserId(u.id)}
                            className="min-h-[36px] px-2.5 py-1.5 rounded-lg border border-border bg-surface hover:bg-muted text-foreground text-xs font-medium transition-colors"
                          >
                            Details
                          </button>
                          <button
                            type="button"
                            aria-label="User actions"
                            onClick={() =>
                              setOpenMenuUserId(menuOpen ? null : u.id)
                            }
                            className="min-h-[36px] min-w-[36px] p-1.5 rounded-lg border border-border bg-surface hover:bg-muted text-foreground flex items-center justify-center"
                          >
                            <MoreHorizontal className="w-4 h-4" />
                          </button>

                          {menuOpen && (
                            <div className="absolute right-0 top-full mt-1 w-48 rounded-xl bg-card border border-border shadow-xl py-1.5 z-30 text-left">
                              {!adminRole && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuUserId(null);
                                    setSelectedUser(u);
                                    setCreditDelta(1);
                                    setCreditReason("");
                                    setCreditError("");
                                  }}
                                  className="w-full px-3 py-2 text-xs text-foreground hover:bg-muted flex items-center gap-2"
                                >
                                  <Coins className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                                  <span>Add / Remove Credits</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenMenuUserId(null);
                                  setSuspendUserTarget(u);
                                }}
                                className="w-full px-3 py-2 text-xs text-foreground hover:bg-muted flex items-center gap-2"
                              >
                                <Ban className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                                <span>{u.is_suspended ? "Unsuspend User" : "Suspend User"}</span>
                              </button>
                              {!adminRole && !u.is_deleted && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuUserId(null);
                                    setDeleteUserTarget(u);
                                  }}
                                  className="w-full px-3 py-2 text-xs text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Delete Account</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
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
                  aria-label="Previous page"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage(page + 1)}
                  className="min-h-[36px] min-w-[36px] p-1.5 rounded-lg border border-border disabled:opacity-40 hover:bg-muted text-foreground flex items-center justify-center"
                  aria-label="Next page"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Side Drawer for User Details */}
      <AdminDrawer
        isOpen={Boolean(drawerUserId)}
        onClose={() => setDrawerUserId(null)}
        title={drawerData?.profile?.full_name || "User Profile"}
        subtitle={drawerData?.profile?.email || "Loading account details..."}
      >
        {drawerLoading ? (
          <div className="py-12 flex flex-col items-center gap-3 text-xs text-muted-foreground">
            <Spinner size="lg" className="text-indigo-600 dark:text-indigo-400" />
            <span>Loading user profile and interviews...</span>
          </div>
        ) : drawerData?.profile ? (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="p-3 rounded-xl bg-surface border border-border">
                <div className="text-[11px] text-muted-foreground">Role</div>
                <div className="mt-1">
                  <AdminBadge tone={isAdminRole(drawerData.profile.role) ? "indigo" : "neutral"}>
                    {drawerData.profile.role}
                  </AdminBadge>
                </div>
              </div>
              <div className="p-3 rounded-xl bg-surface border border-border">
                <div className="text-[11px] text-muted-foreground">Credits</div>
                <div className="mt-1 text-sm font-bold text-foreground">
                  {isAdminRole(drawerData.profile.role)
                    ? "Unlimited"
                    : drawerData.profile.credits ?? 0}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-surface border border-border">
                <div className="text-[11px] text-muted-foreground">Status</div>
                <div className="mt-1">
                  <AdminBadge tone={drawerData.profile.is_suspended ? "danger" : "success"}>
                    {drawerData.profile.is_suspended ? "Suspended" : "Active"}
                  </AdminBadge>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {!isAdminRole(drawerData.profile.role) && (
                <button
                  type="button"
                  onClick={() => {
                    const matched = users.find((u) => u.id === drawerData.profile.id);
                    if (matched) {
                      setSelectedUser(matched);
                      setCreditDelta(1);
                      setCreditReason("");
                      setCreditError("");
                    }
                  }}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white"
                >
                  Adjust Credits
                </button>
              )}
              <Link
                href={`/admin/users/${drawerData.profile.id}`}
                className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold bg-muted hover:bg-border text-foreground inline-flex items-center gap-1.5"
              >
                <span>Open Full Page</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>
            </div>

            <div className="space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Recent Interviews ({(drawerData.interviews || []).length})
              </h3>
              {(drawerData.interviews || []).length === 0 ? (
                <p className="text-xs text-muted-foreground p-4 rounded-xl bg-surface border border-border">
                  This user has not started any mock interviews yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {drawerData.interviews.slice(0, 10).map((inv: any) => (
                    <Link
                      key={inv.id}
                      href={`/admin/interviews/${inv.id}`}
                      className="p-3 rounded-xl bg-surface border border-border hover:border-indigo-300 dark:hover:border-indigo-700 flex items-center justify-between gap-2 text-xs transition-colors"
                    >
                      <div>
                        <span className="font-semibold text-foreground uppercase">{inv.round}</span>
                        <span className="text-muted-foreground ml-2">
                          {new Date(inv.started_at).toLocaleDateString()}
                        </span>
                      </div>
                      <AdminBadge tone={inv.status === "completed" ? "success" : "neutral"}>
                        {inv.status === "completed" && inv.overall_score !== null
                          ? `${inv.overall_score}/100`
                          : inv.status}
                      </AdminBadge>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </AdminDrawer>

      {/* Credit Adjustment Modal */}
      {selectedUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-card border border-border rounded-xl max-w-md w-full p-6 shadow-xl space-y-4">
            <h3 className="text-base font-semibold text-foreground">Adjust Candidate Credits</h3>
            <p className="text-xs text-muted-foreground">
              User: <span className="text-foreground font-medium">{selectedUser.email}</span> (Current:{" "}
              <span className="font-semibold text-foreground">{selectedUser.credits}</span>)
            </p>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-secondary mb-1">
                  Credit Change (+ to add, - to deduct)
                </label>
                <div className="flex items-center gap-2">
                  {[-1, 1, 3, 5, 10].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setCreditDelta(v)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                        creditDelta === v
                          ? "bg-indigo-600 text-white border-indigo-600"
                          : "bg-surface text-foreground border-border hover:bg-muted"
                      }`}
                    >
                      {v > 0 ? `+${v}` : v}
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  value={creditDelta}
                  onChange={(e) => setCreditDelta(parseInt(e.target.value || "0", 10))}
                  className="mt-2 w-full bg-surface border border-input rounded-xl p-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-secondary mb-1">
                  Reason (Audit Logged) <span className="text-rose-500">*</span>
                </label>
                <textarea
                  rows={3}
                  placeholder="e.g. Manual refund for network interruption during interview"
                  value={creditReason}
                  onChange={(e) => setCreditReason(e.target.value)}
                  className="w-full bg-surface border border-input rounded-xl p-2.5 text-xs text-foreground placeholder-muted-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              {creditError && <p className="text-xs text-rose-600 dark:text-rose-400">{creditError}</p>}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setSelectedUser(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold bg-muted hover:bg-border text-foreground"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionLoading}
                onClick={handleAdjustCredits}
                className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-50"
              >
                {actionLoading ? "Saving..." : "Apply Adjustment"}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(suspendUserTarget)}
        title={suspendUserTarget?.is_suspended ? "Unsuspend User Account?" : "Suspend User Account?"}
        message={
          suspendUserTarget?.is_suspended
            ? `Re-enabling ${suspendUserTarget?.email} will allow them to launch mock interviews again.`
            : `Suspending ${suspendUserTarget?.email} blocks them from starting interviews immediately.`
        }
        confirmText={suspendUserTarget?.is_suspended ? "Unsuspend" : "Suspend User"}
        isDestructive={!suspendUserTarget?.is_suspended}
        onConfirm={handleToggleSuspend}
        onCancel={() => setSuspendUserTarget(null)}
      />

      <ConfirmDialog
        isOpen={Boolean(deleteUserTarget)}
        title="Soft-Delete User Account?"
        message={`This disables ${deleteUserTarget?.email} immediately and schedules permanent purge after the grace period.`}
        confirmText="Delete Account"
        isDestructive={true}
        onConfirm={handleSoftDelete}
        onCancel={() => setDeleteUserTarget(null)}
      />

      <StepUpTotpModal
        open={Boolean(pendingStepUpAction)}
        title={
          pendingStepUpAction === "delete"
            ? "Verify Authenticator to Delete Account"
            : "Verify Authenticator for Bulk Credit Adjustment"
        }
        description="This sensitive operation requires a fresh 6-digit Google Authenticator code (valid for 5 minutes)."
        onClose={() => setPendingStepUpAction(null)}
        onVerified={() => {
          const act = pendingStepUpAction;
          setPendingStepUpAction(null);
          if (act === "credits") {
            handleAdjustCredits();
          } else if (act === "delete") {
            handleSoftDelete();
          }
        }}
      />
    </div>
  );
}
