import { Sparkles } from "lucide-react";
import { Skeleton, Spinner } from "@/components/loading";

export default function AdminMfaLoading() {
  return (
    <div
      className="min-h-screen bg-surface text-foreground flex items-center justify-center p-4"
      role="status"
      aria-busy="true"
    >
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 sm:p-8 shadow-sm space-y-6 text-center">
        <div className="flex items-center justify-center gap-2">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-indigo-600 to-violet-600 text-white flex items-center justify-center shadow-sm">
            <Sparkles className="w-5 h-5" />
          </div>
          <span className="text-lg font-bold text-foreground">MockMate</span>
          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-accent-soft text-accent-text border border-indigo-200 dark:border-indigo-800">
            Admin
          </span>
        </div>

        <div className="space-y-2">
          <h1 className="text-xl font-bold text-foreground">Admin 2-Step Login</h1>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Loading 2-step verification details...
          </p>
        </div>

        <div className="py-6 flex flex-col items-center gap-3">
          <Spinner size="lg" className="text-indigo-600 dark:text-indigo-400" />
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-11 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}
