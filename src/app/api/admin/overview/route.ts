import { NextRequest, NextResponse } from "next/server";
import { withAdminApi, maskEmail } from "@/lib/admin-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { getLLMTelemetry } from "@/lib/llm";
import { appStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export const GET = withAdminApi(async (adminUser, req: NextRequest) => {
  const supabase = createAdminClient();

  try {
    const now = new Date();
    const sevenDaysAgo = new Date(now.getTime() - 7 * 86400000).toISOString();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 86400000).toISOString();
    const fourteenDaysAgo = new Date(now.getTime() - 14 * 86400000).toISOString();

    // Run independent overview queries in parallel for fast response
    const [
      totalUsersRes,
      signups7dRes,
      signups30dRes,
      startedRes,
      completedRes,
      autoSubmittedRes,
      paymentsRes,
      recentProfilesRes,
      recentInterviewsRes,
      allNonTestInterviewsRes,
      pendingReviewRes,
      failedPaymentsRes,
    ] = await Promise.all([
      supabase.from("profiles").select("*", { count: "exact", head: true }),
      supabase.from("profiles").select("*", { count: "exact", head: true }).gte("created_at", sevenDaysAgo),
      supabase.from("profiles").select("*", { count: "exact", head: true }).gte("created_at", thirtyDaysAgo),
      supabase.from("interviews").select("*", { count: "exact", head: true }).eq("is_admin_test", false),
      supabase
        .from("interviews")
        .select("*", { count: "exact", head: true })
        .eq("status", "completed")
        .eq("is_admin_test", false),
      supabase
        .from("interviews")
        .select("*", { count: "exact", head: true })
        .eq("is_admin_test", false)
        .not("auto_submit_reason", "is", null),
      supabase.from("payments").select("amount, credits_added").eq("status", "paid"),
      supabase.from("profiles").select("created_at").gte("created_at", fourteenDaysAgo),
      supabase
        .from("interviews")
        .select("id, round, status, risk_level, started_at, overall_score, auto_submit_reason, user_id")
        .eq("is_admin_test", false)
        .order("started_at", { ascending: false })
        .limit(80),
      supabase.from("interviews").select("risk_level").eq("is_admin_test", false),
      supabase
        .from("interviews")
        .select("*", { count: "exact", head: true })
        .eq("is_admin_test", false)
        .eq("admin_reviewed", false)
        .or("risk_level.in.(Medium,High),auto_submit_reason.not.is.null"),
      supabase.from("payments").select("*", { count: "exact", head: true }).eq("status", "failed"),
    ]);

    let startedCount = 0;
    let completedCount = 0;
    let autoSubmittedCount = 0;
    let riskBreakdown = { low: 0, medium: 0, high: 0 };
    let recentActivity: Array<{
      id: string;
      round: string;
      status: string;
      risk_level: string;
      started_at: string;
      score: number | null;
      user_label: string;
    }> = [];

    if (!startedRes.error && startedRes.count !== null) {
      startedCount = startedRes.count;
      completedCount = completedRes.count || 0;
      autoSubmittedCount = autoSubmittedRes.count || 0;

      for (const row of allNonTestInterviewsRes.data || []) {
        const lvl = (row.risk_level || "Low").toLowerCase();
        if (lvl === "high") riskBreakdown.high += 1;
        else if (lvl === "medium") riskBreakdown.medium += 1;
        else riskBreakdown.low += 1;
      }

      recentActivity = (recentInterviewsRes.data || []).slice(0, 5).map((inv: any) => ({
        id: inv.id,
        round: inv.round || "dsa",
        status: inv.status || "active",
        risk_level: inv.risk_level || "Low",
        started_at: inv.started_at,
        score: inv.overall_score ?? null,
        user_label: inv.user_id ? `User ${inv.user_id.slice(0, 8)}` : "Candidate",
      }));
    } else {
      const localInterviews = appStore.getAllInterviews().filter((i) => !i.is_admin_test);
      startedCount = localInterviews.length;
      completedCount = localInterviews.filter((i) => i.status === "completed").length;
      autoSubmittedCount = localInterviews.filter((i) => !!i.auto_submit_reason).length;
      for (const inv of localInterviews) {
        const lvl = ((inv as any).risk_level || "Low").toLowerCase();
        if (lvl === "high") riskBreakdown.high += 1;
        else if (lvl === "medium") riskBreakdown.medium += 1;
        else riskBreakdown.low += 1;
      }
      recentActivity = localInterviews.slice(0, 5).map((inv: any) => {
        const prof = appStore.getProfile(inv.user_id);
        return {
          id: inv.id,
          round: inv.round || "dsa",
          status: inv.status || "active",
          risk_level: inv.risk_level || "Low",
          started_at: inv.started_at,
          score: inv.overall_score ?? null,
          user_label: prof?.email ? maskEmail(prof.email) : `User ${inv.user_id?.slice(0, 8) || ""}`,
        };
      });
    }

    const paidPayments = paymentsRes.data || [];
    const totalRevenuePaise = paidPayments.reduce((acc, p) => acc + (p.amount || 0), 0);
    const creditsSold = paidPayments.reduce((acc, p) => acc + (p.credits_added || 0), 0);
    const creditsUsed = startedCount || 0;

    const dailyMap = new Map<string, { date: string; signups: number; interviews: number }>();
    for (let i = 13; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 86400000);
      const dateStr = d.toISOString().split("T")[0];
      const displayStr = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
      dailyMap.set(dateStr, { date: displayStr, signups: 0, interviews: 0 });
    }

    (recentProfilesRes.data || []).forEach((p: any) => {
      const dateStr = p.created_at?.split("T")[0];
      if (dateStr && dailyMap.has(dateStr)) {
        dailyMap.get(dateStr)!.signups += 1;
      }
    });

    (recentInterviewsRes.data || []).forEach((inv: any) => {
      if (inv.started_at && inv.started_at >= fourteenDaysAgo) {
        const dateStr = inv.started_at.split("T")[0];
        if (dateStr && dailyMap.has(dateStr)) {
          dailyMap.get(dateStr)!.interviews += 1;
        }
      }
    });

    const dailyChart = Array.from(dailyMap.values());
    const llmTelemetry = getLLMTelemetry();

    return NextResponse.json({
      totalUsers: totalUsersRes.count || 0,
      signups7d: signups7dRes.count || 0,
      signups30d: signups30dRes.count || 0,
      interviewsStarted: startedCount || 0,
      interviewsCompleted: completedCount || 0,
      autoSubmittedCount: autoSubmittedCount || 0,
      totalRevenueInr: Math.round(totalRevenuePaise / 100),
      creditsSold,
      creditsUsed,
      dailyChart,
      llmStats: llmTelemetry,
      riskBreakdown,
      pendingReviewCount: pendingReviewRes.count || 0,
      failedPaymentsCount: failedPaymentsRes.count || 0,
      recentActivity,
    });
  } catch (err: any) {
    console.error("[ADMIN_OVERVIEW_ERROR]", err);
    return NextResponse.json(
      { error: "Failed to load overview data", details: err.message },
      { status: 500 }
    );
  }
});
