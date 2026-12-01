"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Users,
  Video,
  AlertTriangle,
  IndianRupee,
  Coins,
  Cpu,
  RefreshCw,
  ArrowUpRight,
  ShieldAlert,
  CreditCard,
  Activity,
} from "lucide-react";
import { AdminStats } from "@/types";
import { adminFetch } from "@/lib/admin-fetch";
import { AdminErrorState } from "@/components/admin/AdminErrorState";
import {
  AdminBadge,
  AdminEmptyState,
  AdminPageHeader,
  AdminSvgSeriesChart,
} from "@/components/admin/AdminUi";
import { Skeleton } from "@/components/loading";

interface ExtendedAdminStats extends AdminStats {
  riskBreakdown?: { low: number; medium: number; high: number };
  pendingReviewCount?: number;
  failedPaymentsCount?: number;
  recentActivity?: Array<{
    id: string;
    round: string;
    status: string;
    risk_level: string;
    started_at: string;
    score: number | null;
    user_label: string;
  }>;
}

export default function AdminOverviewPage() {
  const [stats, setStats] = useState<ExtendedAdminStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | undefined>();
  const [retrying, setRetrying] = useState(false);

  const fetchStats = async () => {
    if (!stats) setLoading(true);
    else setRetrying(true);
    setError(null);
    try {
      const result = await adminFetch<ExtendedAdminStats>("/api/admin/overview");
      if (result.error) {
        setError(result.error);
        setRequestId(result.requestId);
      } else {
        setStats(result.data);
      }
    } catch (err: any) {
      setError(err.message || "Failed to load overview");
    } finally {
      setLoading(false);
      setRetrying(false);
    }
  };

  useEffect(() => {
    fetchStats();
  }, []);

  if (loading) {
    return (
      <div className="space-y-6" role="status" aria-busy="true">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-2">
            <Skeleton className="h-7 w-44" />
            <Skeleton className="h-4 w-72" />
          </div>
          <Skeleton className="h-10 w-28 rounded-xl" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="p-5 rounded-xl border border-border bg-card space-y-3">
              <div className="flex justify-between">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-8 w-8 rounded-lg" />
              </div>
              <Skeleton className="h-7 w-20" />
              <Skeleton className="h-3 w-36" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Skeleton className="h-56 w-full rounded-xl" />
          <Skeleton className="h-56 w-full rounded-xl" />
        </div>
      </div>
    );
  }

  if (error || !stats) {
    return (
      <AdminErrorState
        title="Failed to Load Overview Data"
        error={error || "Overview data could not be retrieved."}
        requestId={requestId}
        onRetry={fetchStats}
        isRetrying={retrying}
      />
    );
  }

  const completionRate = stats.interviewsStarted
    ? Math.round((stats.interviewsCompleted / stats.interviewsStarted) * 100)
    : 0;

  const coolingDownProviders = stats.llmStats.configuredProviders.filter((p) => p.inCooldown);
  const risk = stats.riskBreakdown || { low: 0, medium: 0, high: 0 };
  const riskTotal = Math.max(1, risk.low + risk.medium + risk.high);

  const kpiCards = [
    {
      title: "Total Registered Users",
      value: stats.totalUsers.toLocaleString(),
      trend: `+${stats.signups7d} (7d)`,
      trendTone: stats.signups7d > 0 ? ("success" as const) : ("neutral" as const),
      subtext: `${stats.signups30d} new accounts in last 30 days`,
      icon: Users,
    },
    {
      title: "Interviews Started",
      value: stats.interviewsStarted.toLocaleString(),
      trend: `${completionRate}% completed`,
      trendTone: completionRate >= 50 ? ("success" as const) : ("warning" as const),
      subtext: `${stats.interviewsCompleted} completed sessions`,
      icon: Video,
    },
    {
      title: "Auto-Submitted",
      value: stats.autoSubmittedCount.toLocaleString(),
      trend: stats.autoSubmittedCount > 0 ? "Review recommended" : "0 alerts",
      trendTone: stats.autoSubmittedCount > 0 ? ("warning" as const) : ("success" as const),
      subtext: "Proctoring strikes or timer expiry",
      icon: AlertTriangle,
    },
    {
      title: "Total Paid Revenue",
      value: `₹${stats.totalRevenueInr.toLocaleString()}`,
      trend: "INR settled",
      trendTone: "indigo" as const,
      subtext: "Verified Razorpay transactions",
      icon: IndianRupee,
    },
    {
      title: "Credits Sold / Used",
      value: `${stats.creditsSold} / ${stats.creditsUsed}`,
      trend: `${stats.creditsSold - stats.creditsUsed >= 0 ? "+" : ""}${
        stats.creditsSold - stats.creditsUsed
      } net`,
      trendTone: "neutral" as const,
      subtext: "Purchased vs interview launches",
      icon: Coins,
    },
    {
      title: "AI Calls Today",
      value: stats.llmStats.todayCalls.toLocaleString(),
      trend: `${stats.llmStats.configuredProviders.filter((p) => p.configured).length} active`,
      trendTone: coolingDownProviders.length > 0 ? ("warning" as const) : ("success" as const),
      subtext: `Primary: ${stats.llmStats.primaryProvider}`,
      icon: Cpu,
    },
  ];

  const attentionItems = [
    {
      show: (stats.pendingReviewCount || 0) > 0,
      label: `${stats.pendingReviewCount} integrity session(s) pending review`,
      href: "/admin/integrity",
      tone: "warning" as const,
      icon: ShieldAlert,
    },
    {
      show: (stats.failedPaymentsCount || 0) > 0,
      label: `${stats.failedPaymentsCount} failed payment order(s) to inspect`,
      href: "/admin/payments",
      tone: "danger" as const,
      icon: CreditCard,
    },
    {
      show: coolingDownProviders.length > 0,
      label: `${coolingDownProviders.length} LLM provider(s) currently cooling down`,
      href: "/admin/ai-settings",
      tone: "warning" as const,
      icon: Cpu,
    },
  ].filter((item) => item.show);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Operations Overview"
        description="User growth, interview completions, integrity risk distribution, and AI provider status."
        actions={
          <>
            <Link
              href="/admin/integrity"
              className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold bg-card border border-border text-foreground hover:bg-muted transition-colors inline-flex items-center gap-1.5"
            >
              <ShieldAlert className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>Review Queue</span>
            </Link>
            <button
              type="button"
              onClick={fetchStats}
              disabled={retrying}
              className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${retrying ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
          </>
        }
      />

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.title}
              className="p-5 rounded-xl bg-card border border-border shadow-sm space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">{card.title}</span>
                <div className="w-8 h-8 rounded-lg bg-accent-soft text-accent-text flex items-center justify-center shrink-0">
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-2xl font-bold text-foreground tracking-tight">
                  {card.value}
                </span>
                <AdminBadge tone={card.trendTone}>{card.trend}</AdminBadge>
              </div>
              <p className="text-xs text-muted-foreground">{card.subtext}</p>
            </div>
          );
        })}
      </div>

      {/* Two Lightweight SVG Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <AdminSvgSeriesChart
          title="Daily Signups"
          subtitle="New candidate accounts over the last 14 days"
          data={stats.dailyChart || []}
          valueKey="signups"
          strokeColor="#4f46e5"
          fillColor="#4f46e5"
        />
        <AdminSvgSeriesChart
          title="Daily Interviews"
          subtitle="Candidate sessions launched over the last 14 days"
          data={stats.dailyChart || []}
          valueKey="interviews"
          strokeColor="#10b981"
          fillColor="#10b981"
        />
      </div>

      {/* Risk Breakdown & Needs Attention */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Risk Level Breakdown */}
        <div className="p-5 rounded-xl bg-card border border-border shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-foreground">Integrity Risk Breakdown</h2>
              <p className="text-xs text-muted-foreground">
                Distribution across non-test interviews
              </p>
            </div>
            <Link
              href="/admin/interviews"
              className="text-xs font-semibold text-accent-text hover:underline inline-flex items-center gap-1"
            >
              <span>All interviews</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="space-y-3">
            {[
              { label: "Low Risk", count: risk.low, bar: "bg-emerald-500", tone: "success" as const },
              { label: "Medium Risk", count: risk.medium, bar: "bg-amber-500", tone: "warning" as const },
              { label: "High Risk", count: risk.high, bar: "bg-rose-500", tone: "danger" as const },
            ].map((row) => {
              const pct = Math.round((row.count / riskTotal) * 100);
              return (
                <div key={row.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <AdminBadge tone={row.tone}>{row.label}</AdminBadge>
                    <span className="font-semibold text-foreground">
                      {row.count} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                    <div
                      className={`h-full rounded-full ${row.bar}`}
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Needs Attention */}
        <div className="p-5 rounded-xl bg-card border border-border shadow-sm space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Needs Attention</h2>
            <p className="text-xs text-muted-foreground">
              Pending reviews, payment failures, and provider alerts
            </p>
          </div>

          {attentionItems.length === 0 ? (
            <div className="p-6 rounded-xl bg-surface border border-border text-center space-y-1.5">
              <p className="text-xs font-semibold text-foreground">All systems nominal</p>
              <p className="text-xs text-muted-foreground">
                No pending integrity escalations, failed payments, or cooling-down providers.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {attentionItems.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href + item.label}
                    href={item.href}
                    className="p-3.5 rounded-xl bg-surface border border-border hover:border-indigo-300 dark:hover:border-indigo-700 transition-colors flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Icon className="w-4 h-4 text-accent-text shrink-0" />
                      <span className="text-xs font-medium text-foreground truncate">
                        {item.label}
                      </span>
                    </div>
                    <AdminBadge tone={item.tone}>Inspect</AdminBadge>
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Recent Activity */}
      <div className="p-5 rounded-xl bg-card border border-border shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-accent-text" />
            <h2 className="text-sm font-semibold text-foreground">Recent Interview Activity</h2>
          </div>
          <Link
            href="/admin/interviews"
            className="text-xs font-semibold text-accent-text hover:underline inline-flex items-center gap-1"
          >
            <span>View all</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {!stats.recentActivity || stats.recentActivity.length === 0 ? (
          <AdminEmptyState
            icon={Video}
            title="No recent interviews"
            description="New candidate interview sessions will appear here automatically."
          />
        ) : (
          <div className="divide-y divide-border">
            {stats.recentActivity.map((act) => (
              <div
                key={act.id}
                className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <AdminBadge tone="indigo">{act.round.toUpperCase()}</AdminBadge>
                  <span className="font-medium text-foreground truncate">{act.user_label}</span>
                  <span className="text-muted-foreground">
                    · {new Date(act.started_at).toLocaleDateString()}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <AdminBadge
                    tone={
                      act.risk_level === "High"
                        ? "danger"
                        : act.risk_level === "Medium"
                        ? "warning"
                        : "success"
                    }
                  >
                    {act.risk_level}
                  </AdminBadge>
                  <AdminBadge tone={act.status === "completed" ? "success" : "neutral"}>
                    {act.status === "completed" && act.score !== null
                      ? `${act.score}/100`
                      : act.status}
                  </AdminBadge>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
