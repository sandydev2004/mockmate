import { getCurrentUser } from "@/lib/auth";
import { isAdminRole } from "@/lib/admin-permissions";
import { getSafeAdminRedirectPath } from "@/lib/auth-guards";
import { getTrustedDeviceDays } from "@/lib/admin-config";
import { AdminMfaEnrollment } from "@/components/admin/AdminMfaEnrollment";
import { MfaErrorBoundary } from "@/components/admin/MfaErrorBoundary";
import { logAdminDenial, getAdminMfaState } from "@/lib/admin-auth";
import { SafeMfaFactorSummary } from "@/lib/admin-mfa";
import { redirect } from "next/navigation";
import { ShieldAlert, ArrowLeft, LogOut } from "lucide-react";
import Link from "next/link";

export const dynamic = "force-dynamic";

interface PageProps {
  searchParams?: Promise<{
    redirect?: string;
    setup?: string;
    reset?: string;
    reason?: string;
    expired_type?: string;
  }>;
}

export default async function AdminMfaPage({ searchParams }: PageProps) {
  const resolvedSearchParams = searchParams ? await searchParams : undefined;
  const user = await getCurrentUser();

  if (!user) {
    redirect(`/login?redirect=${encodeURIComponent("/admin/mfa")}`);
  }

  // If user is logged in but does not have admin permissions
  if (!isAdminRole(user.role) || user.is_suspended) {
    logAdminDenial("Unauthorized visitor attempted to access /admin/mfa", {
      path: "/admin/mfa",
      userId: user.id,
      email: user.email,
      role: user.role,
    });

    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 text-center space-y-5 shadow-xl">
          <div className="w-14 h-14 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">
              Admin Privileges Required
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              You are signed in as{" "}
              <span className="font-semibold text-slate-900 dark:text-slate-200">{user.email}</span>.
            </p>
            <p className="text-xs text-amber-700 dark:text-amber-400 mt-1">
              Current account role:{" "}
              <span className="font-mono font-bold uppercase">{user.role}</span>
            </p>
          </div>

          <div className="text-xs text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-950/70 p-4 rounded-xl border border-slate-200 dark:border-slate-800 text-left space-y-2">
            <p className="font-semibold text-slate-800 dark:text-slate-300">
              To enable admin access:
            </p>
            <p>Run the following query in your Supabase SQL Editor to grant super_admin rights:</p>
            <code className="block bg-slate-100 dark:bg-slate-900 text-indigo-700 dark:text-indigo-300 p-2.5 rounded-lg font-mono text-[11px] overflow-x-auto border border-slate-200 dark:border-slate-800">
              UPDATE public.profiles SET role = &apos;super_admin&apos; WHERE email = &apos;{user.email}&apos;;
            </code>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <Link
              href="/dashboard"
              className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Candidate Dashboard</span>
            </Link>
            <Link
              href="/login"
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Switch Account</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Strictly validate redirect parameter to relative /admin paths only
  const redirectPath = getSafeAdminRedirectPath(resolvedSearchParams?.redirect, "/admin");
  const forceSetup =
    resolvedSearchParams?.setup === "true" || resolvedSearchParams?.reset === "true";
  const isSessionExpired = resolvedSearchParams?.reason === "session_expired";
  const expiredType = isSessionExpired ? resolvedSearchParams?.expired_type || "idle" : null;
  const trustedDeviceDays = getTrustedDeviceDays();

  // Pre-check server MFA state via shared React cache (parallel AAL + factors, 5s timeout)
  let initialExistingFactorId: string | null = null;
  let initialVerifiedFactors: SafeMfaFactorSummary[] = [];
  let initialMfaDisabled = false;
  let initialServerError: string | null = null;
  const hasRecoveryKeyConfigured = Boolean(
    process.env.ADMIN_RECOVERY_KEY && process.env.ADMIN_RECOVERY_KEY.trim().length >= 8
  );

  const tMfa0 = performance.now();
  try {
    const mfaState = await getAdminMfaState(true);
    // Do NOT auto-redirect if admin arrived here due to session expiry (2h idle / 12h max / revoked)
    if (mfaState.currentLevel === "aal2" && !forceSetup && !isSessionExpired) {
      console.log(
        `[ADMIN_GUARD_TIMING] path=/admin/mfa mfaAalMs=${mfaState.mfaAalMs} mfaFactorsMs=${mfaState.mfaFactorsMs} outcome=already_aal2_redirect`
      );
      redirect(redirectPath);
    }

    initialMfaDisabled = mfaState.mfaDisabled;
    initialVerifiedFactors = mfaState.verifiedFactors || [];
    if (!forceSetup && mfaState.verifiedFactorId) {
      initialExistingFactorId = mfaState.verifiedFactorId;
    }
    if (mfaState.factorsError && !mfaState.mfaDisabled) {
      console.warn("[MFA_SERVER_FACTORS_WARN]", mfaState.factorsError);
    }

    console.log(
      `[ADMIN_GUARD_TIMING] path=/admin/mfa mfaAalMs=${mfaState.mfaAalMs} mfaFactorsMs=${mfaState.mfaFactorsMs} totalMs=${Math.round(
        performance.now() - tMfa0
      )} hasFactor=${Boolean(initialExistingFactorId)} factorCount=${initialVerifiedFactors.length} mfaDisabled=${initialMfaDisabled} sessionExpired=${isSessionExpired} outcome=render_mfa_page`
    );
  } catch (err: any) {
    if (err?.digest?.startsWith("NEXT_REDIRECT")) {
      throw err;
    }
    console.warn("[MFA_PAGE_PRECHECK_WARN]", err?.message || err);
    initialServerError =
      "Unable to reach authentication service within 5 seconds. Please verify below or click Retry.";
  }

  return (
    <MfaErrorBoundary>
      <AdminMfaEnrollment
        userEmail={user.email}
        userRole={user.role}
        redirectPath={redirectPath}
        forceSetup={forceSetup}
        initialExistingFactorId={initialExistingFactorId}
        initialVerifiedFactors={initialVerifiedFactors}
        initialMfaDisabled={initialMfaDisabled}
        initialServerError={initialServerError}
        sessionExpiredReason={expiredType}
        trustedDeviceDays={trustedDeviceDays}
        hasRecoveryKeyConfigured={hasRecoveryKeyConfigured}
      />
    </MfaErrorBoundary>
  );
}
