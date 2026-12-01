import { Skeleton, SkeletonTableRow } from "@/components/loading";

export default function AdminOverviewLoading() {
  return (
    <div className="min-h-screen bg-background text-foreground flex w-full" role="status" aria-busy="true">
      {/* Desktop Sidebar Skeleton */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-border bg-card p-4 space-y-6">
        <div className="flex items-center gap-2.5 pb-4 border-b border-border">
          <Skeleton className="w-8 h-8 rounded-lg" />
          <div className="space-y-1.5">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-3 w-28" />
          </div>
        </div>
        <div className="space-y-2">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-full rounded-xl" />
          ))}
        </div>
      </aside>

      {/* Main Column Skeleton */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Skeleton */}
        <header className="h-16 border-b border-border bg-card px-4 sm:px-6 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Skeleton className="h-8 w-8 rounded-lg lg:hidden" />
            <div className="space-y-1.5">
              <Skeleton className="h-3 w-24 hidden sm:block" />
              <Skeleton className="h-5 w-32" />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="h-9 w-9 rounded-lg" />
            <Skeleton className="h-9 w-28 rounded-xl" />
          </div>
        </header>

        {/* Overview Content Skeleton */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 bg-surface/50">
          <div className="max-w-7xl mx-auto space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-2">
                <Skeleton className="h-7 w-48" />
                <Skeleton className="h-4 w-72" />
              </div>
              <Skeleton className="h-9 w-28 rounded-xl" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {Array.from({ length: 6 }).map((_, i) => (
                <div
                  key={i}
                  className="p-5 rounded-xl border border-border bg-card space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="w-8 h-8 rounded-lg" />
                  </div>
                  <Skeleton className="h-8 w-20" />
                  <Skeleton className="h-3 w-36" />
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="p-5 rounded-xl border border-border bg-card h-56 flex flex-col justify-between">
                <Skeleton className="h-5 w-40" />
                <Skeleton className="h-36 w-full rounded-lg" />
              </div>
              <div className="p-5 rounded-xl border border-border bg-card h-56 flex flex-col justify-between">
                <Skeleton className="h-5 w-40" />
                <Skeleton className="h-36 w-full rounded-lg" />
              </div>
            </div>

            <div className="rounded-xl border border-border bg-card overflow-hidden">
              <table className="w-full text-left">
                <tbody>
                  {Array.from({ length: 3 }).map((_, i) => (
                    <SkeletonTableRow key={i} cols={4} />
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </main>
      </div>
      <span className="sr-only">Loading admin console...</span>
    </div>
  );
}
