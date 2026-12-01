"use client";

import { useEffect, useState } from "react";
import {
  Code2,
  Plus,
  Search,
  AlertTriangle,
  Upload,
  Trash2,
  Edit2,
} from "lucide-react";
import { ConfirmDialog } from "@/components/admin/ConfirmDialog";
import { adminFetch, adminMutate } from "@/lib/admin-fetch";
import { StepUpTotpModal } from "@/components/admin/StepUpTotpModal";
import { AdminErrorState } from "@/components/admin/AdminErrorState";
import {
  AdminBadge,
  AdminDrawer,
  AdminEmptyState,
  AdminPageHeader,
  AdminTableSkeleton,
} from "@/components/admin/AdminUi";
import { useAdminToast } from "@/components/admin/AdminToast";

export default function AdminProblemsPage() {
  const toast = useAdminToast();
  const [problems, setProblems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | undefined>();
  const [retrying, setRetrying] = useState(false);
  const [search, setSearch] = useState("");

  // Side panel (Add / Edit)
  const [editingProblem, setEditingProblem] = useState<any>(null);
  const [saving, setSaving] = useState(false);

  // Import Modal
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [importJsonText, setImportJsonText] = useState("");
  const [importError, setImportError] = useState("");

  // Delete confirm
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [pendingStepUpDeleteId, setPendingStepUpDeleteId] = useState<string | null>(null);

  const fetchProblems = async () => {
    if (problems.length === 0) setLoading(true);
    else setRetrying(true);
    setError(null);
    try {
      const result = await adminFetch<{ problems: any[] }>("/api/admin/problems");
      if (result.error) {
        setError(result.error);
        setRequestId(result.requestId);
      } else if (result.data) {
        setProblems(result.data.problems || []);
      }
    } catch (err: any) {
      setError(err.message || "Failed to load problems");
    } finally {
      setLoading(false);
      setRetrying(false);
    }
  };

  useEffect(() => {
    fetchProblems();
  }, []);

  const handleToggleActive = async (problem: any) => {
    const nextState = problem.is_active === false ? true : false;
    try {
      const res = await adminMutate("/api/admin/problems", {
        method: "POST",
        body: JSON.stringify({
          action: "toggle_active",
          id: problem.id,
          is_active: nextState,
        }),
      });
      if (!res.ok) throw new Error("Failed to update status");
      setProblems((prev) =>
        prev.map((p) => (p.id === problem.id ? { ...p, is_active: nextState } : p))
      );
      toast.success(`Problem ${nextState ? "activated" : "disabled"}.`);
    } catch (err: any) {
      toast.error(err?.message || "Failed to toggle problem status");
    }
  };

  const handleDeleteProblem = async (overrideId?: string) => {
    const targetId = overrideId || deleteTargetId;
    if (!targetId) return;
    try {
      const res = await adminMutate(`/api/admin/problems?id=${targetId}`, {
        method: "DELETE",
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 401 && json?.code === "STEP_UP_REQUIRED") {
        setPendingStepUpDeleteId(targetId);
        return;
      }
      if (!res.ok) throw new Error(json?.error || "Failed to delete problem");
      setDeleteTargetId(null);
      toast.success("Problem deleted successfully.");
      fetchProblems();
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete problem");
    }
  };

  const handleSaveProblem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProblem) return;
    setSaving(true);
    try {
      const res = await adminMutate("/api/admin/problems", {
        method: "POST",
        body: JSON.stringify({
          action: "save_problem",
          problem: editingProblem,
        }),
      });
      if (!res.ok) throw new Error("Failed to save problem");
      setEditingProblem(null);
      toast.success("Problem saved.");
      fetchProblems();
    } catch (err: any) {
      toast.error(err?.message || "Error saving problem");
    } finally {
      setSaving(false);
    }
  };

  const handleBatchImport = async () => {
    setImportError("");
    try {
      const parsed = JSON.parse(importJsonText);
      const problemsArray = Array.isArray(parsed) ? parsed : [parsed];
      const res = await adminMutate("/api/admin/problems", {
        method: "POST",
        body: JSON.stringify({
          action: "import",
          problems: problemsArray,
        }),
      });
      if (!res.ok) throw new Error("Import failed on server");
      setIsImportModalOpen(false);
      setImportJsonText("");
      toast.success(`Imported ${problemsArray.length} problem(s).`);
      fetchProblems();
    } catch (err: any) {
      setImportError("Invalid JSON or import error: " + err.message);
    }
  };

  const filteredProblems = problems.filter((p) => {
    if (!search) return true;
    const lower = search.toLowerCase();
    return (
      p.title?.toLowerCase().includes(lower) ||
      p.category?.toLowerCase().includes(lower) ||
      p.slug?.toLowerCase().includes(lower) ||
      p.id?.toLowerCase().includes(lower)
    );
  });

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="DSA Problem Bank"
        description="Manage coding interview questions, difficulty balance, test cases, and active pool status."
        actions={
          <>
            <button
              type="button"
              onClick={() => setIsImportModalOpen(true)}
              className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold bg-card border border-border text-foreground hover:bg-muted inline-flex items-center gap-1.5 transition-colors"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import JSON</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setEditingProblem({
                  id: `problem-${Date.now().toString(36)}`,
                  title: "",
                  slug: "",
                  difficulty: "medium",
                  category: "Arrays",
                  description: "",
                  starter_code: {
                    python: "def solution():\n    pass",
                    javascript: "function solution() {\n}",
                    cpp: "class Solution {\npublic:\n};",
                    java: "class Solution {\n}",
                  },
                  test_cases: [{ input: "[]", expected_output: "[]", is_sample: true }],
                  is_active: true,
                })
              }
              className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white inline-flex items-center gap-1.5 shadow-sm transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Problem</span>
            </button>
          </>
        }
      />

      {/* Search */}
      <div className="p-4 rounded-xl bg-card border border-border shadow-sm">
        <div className="relative">
          <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search problems by title, slug, or topic..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full min-h-[44px] bg-surface border border-input rounded-xl pl-9 pr-3 py-2 text-xs text-foreground placeholder-muted-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
      </div>

      {/* Table or Empty/Error */}
      {error ? (
        <AdminErrorState
          title="Failed to Load Problems"
          error={error}
          requestId={requestId}
          onRetry={fetchProblems}
          isRetrying={retrying}
        />
      ) : loading ? (
        <AdminTableSkeleton cols={6} rows={5} />
      ) : filteredProblems.length === 0 ? (
        <AdminEmptyState
          icon={Code2}
          title="No DSA problems match your filter"
          description="Try clearing the search query or create a new coding problem."
        />
      ) : (
        <div className="rounded-xl bg-card border border-border shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="bg-surface border-b border-border text-muted-foreground uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="p-4 font-semibold">Problem</th>
                  <th className="p-4 font-semibold">Topic Tag</th>
                  <th className="p-4 font-semibold">Difficulty</th>
                  <th className="p-4 font-semibold">Test Cases</th>
                  <th className="p-4 font-semibold">Active Pool</th>
                  <th className="p-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredProblems.map((prob) => {
                  const isActive = prob.is_active !== false;
                  return (
                    <tr key={prob.id} className="hover:bg-surface/80 transition-colors">
                      <td className="p-4">
                        <div className="font-semibold text-foreground">{prob.title}</div>
                        <div className="text-[11px] text-muted-foreground font-mono">
                          {prob.slug || prob.id}
                        </div>
                      </td>
                      <td className="p-4">
                        <AdminBadge tone="indigo">{prob.category}</AdminBadge>
                      </td>
                      <td className="p-4">
                        <AdminBadge
                          tone={
                            prob.difficulty === "hard"
                              ? "danger"
                              : prob.difficulty === "medium"
                              ? "warning"
                              : "success"
                          }
                        >
                          {prob.difficulty}
                        </AdminBadge>
                      </td>
                      <td className="p-4 text-secondary">
                        {Array.isArray(prob.test_cases) ? prob.test_cases.length : 0} cases
                      </td>
                      <td className="p-4">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={isActive}
                          onClick={() => handleToggleActive(prob)}
                          className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                            isActive
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800"
                              : "bg-muted text-muted-foreground border-border"
                          }`}
                        >
                          <span
                            className={`w-2 h-2 rounded-full ${
                              isActive ? "bg-emerald-500" : "bg-slate-400"
                            }`}
                          />
                          <span>{isActive ? "Active" : "Paused"}</span>
                        </button>
                      </td>
                      <td className="p-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingProblem({ ...prob })}
                            className="min-h-[36px] min-w-[36px] p-1.5 rounded-lg border border-border bg-surface hover:bg-muted text-foreground flex items-center justify-center transition-colors"
                            title="Edit Problem"
                            aria-label={`Edit ${prob.title}`}
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTargetId(prob.id)}
                            className="min-h-[36px] min-w-[36px] p-1.5 rounded-lg border border-border bg-surface hover:bg-rose-50 dark:hover:bg-rose-950/40 text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400 flex items-center justify-center transition-colors"
                            title="Delete Problem"
                            aria-label={`Delete ${prob.title}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add / Edit Side Panel Drawer */}
      <AdminDrawer
        isOpen={Boolean(editingProblem)}
        onClose={() => setEditingProblem(null)}
        title={editingProblem?.title ? `Edit: ${editingProblem.title}` : "Add DSA Problem"}
        subtitle={editingProblem?.slug || "Configure problem metadata and statement"}
      >
        {editingProblem && (
          <form onSubmit={handleSaveProblem} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-secondary font-medium mb-1">Problem Title</label>
                <input
                  type="text"
                  required
                  value={editingProblem.title}
                  onChange={(e) =>
                    setEditingProblem((prev: any) => ({
                      ...prev,
                      title: e.target.value,
                      slug: e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
                    }))
                  }
                  className="w-full bg-surface border border-input rounded-xl p-2.5 text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-secondary font-medium mb-1">Slug</label>
                <input
                  type="text"
                  required
                  value={editingProblem.slug}
                  onChange={(e) =>
                    setEditingProblem((prev: any) => ({ ...prev, slug: e.target.value }))
                  }
                  className="w-full bg-surface border border-input rounded-xl p-2.5 text-foreground font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-secondary font-medium mb-1">Difficulty</label>
                <select
                  value={editingProblem.difficulty}
                  onChange={(e) =>
                    setEditingProblem((prev: any) => ({ ...prev, difficulty: e.target.value }))
                  }
                  className="w-full bg-surface border border-input rounded-xl p-2.5 text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </select>
              </div>
              <div>
                <label className="block text-secondary font-medium mb-1">Topic Tag</label>
                <input
                  type="text"
                  required
                  value={editingProblem.category}
                  onChange={(e) =>
                    setEditingProblem((prev: any) => ({ ...prev, category: e.target.value }))
                  }
                  className="w-full bg-surface border border-input rounded-xl p-2.5 text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-secondary font-medium mb-1">Problem Description</label>
              <textarea
                rows={6}
                required
                value={editingProblem.description}
                onChange={(e) =>
                  setEditingProblem((prev: any) => ({ ...prev, description: e.target.value }))
                }
                className="w-full bg-surface border border-input rounded-xl p-2.5 text-foreground placeholder-muted-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-border">
              <button
                type="button"
                onClick={() => setEditingProblem(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-muted hover:bg-border text-foreground font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save Problem"}
              </button>
            </div>
          </form>
        )}
      </AdminDrawer>

      {/* Batch Import Modal */}
      {isImportModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-card border border-border rounded-xl max-w-xl w-full p-6 shadow-xl space-y-4">
            <h3 className="text-base font-semibold text-foreground">
              Batch Import DSA Problems (JSON)
            </h3>
            <p className="text-xs text-muted-foreground">
              Paste a JSON array with title, slug, difficulty, category, description, starter_code, and test_cases.
            </p>
            <textarea
              rows={8}
              placeholder='[ { "title": "Two Sum", ... } ]'
              value={importJsonText}
              onChange={(e) => setImportJsonText(e.target.value)}
              className="w-full bg-surface border border-input rounded-xl p-3 text-xs text-foreground font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            {importError && (
              <div className="text-xs text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{importError}</span>
              </div>
            )}
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setIsImportModalOpen(false)}
                className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold bg-muted hover:bg-border text-foreground"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleBatchImport}
                className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700"
              >
                Run Import
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(deleteTargetId)}
        title="Delete DSA Problem"
        message="Are you sure you want to permanently remove this problem from the interview pool?"
        confirmText="Delete Problem"
        isDestructive={true}
        onConfirm={() => handleDeleteProblem()}
        onCancel={() => setDeleteTargetId(null)}
      />

      <StepUpTotpModal
        open={Boolean(pendingStepUpDeleteId)}
        title="Verify Authenticator to Delete Problem"
        description="Deleting platform problem data requires a fresh 6-digit authenticator code (valid for 5 minutes)."
        onClose={() => setPendingStepUpDeleteId(null)}
        onVerified={() => {
          const id = pendingStepUpDeleteId;
          setPendingStepUpDeleteId(null);
          if (id) {
            handleDeleteProblem(id);
          }
        }}
      />
    </div>
  );
}
