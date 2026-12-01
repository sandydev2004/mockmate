"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import { getSafeAdminRedirectPath } from "@/lib/auth-guards";
import {
  ShieldCheck,
  Sparkles,
  Copy,
  Check,
  AlertCircle,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import Link from "next/link";
import { Spinner, ButtonLoading } from "@/components/loading";
import { ThemeToggle } from "@/components/ThemeToggle";

interface AdminMfaEnrollmentProps {
  userEmail: string;
  userRole: string;
  redirectPath?: string;
  forceSetup?: boolean;
  initialExistingFactorId?: string | null;
  initialMfaDisabled?: boolean;
  initialServerError?: string | null;
  sessionExpiredReason?: string | null;
  trustedDeviceDays?: number;
}

const MFA_TIMEOUT_MS = 10000;

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error(message)), ms)),
  ]);
}

function isTotpDisabledError(err: any): boolean {
  const msg = (err?.message || "").toLowerCase();
  return (
    msg.includes("not allowed") ||
    msg.includes("disabled") ||
    msg.includes("not enabled") ||
    err?.code === "mfa_factor_type_not_allowed"
  );
}

export function AdminMfaEnrollment({
  userEmail,
  userRole,
  redirectPath = "/admin",
  forceSetup = false,
  initialExistingFactorId = null,
  initialMfaDisabled = false,
  initialServerError = null,
  sessionExpiredReason = null,
  trustedDeviceDays = 14,
}: AdminMfaEnrollmentProps) {
  const safeRedirectPath = getSafeAdminRedirectPath(redirectPath, "/admin");
  const hasServerVerifiedFactor = Boolean(initialExistingFactorId && !forceSetup);
  const inputRef = useRef<HTMLInputElement>(null);

  const [loading, setLoading] = useState(!hasServerVerifiedFactor && !initialMfaDisabled);
  const [factorId, setFactorId] = useState<string | null>(initialExistingFactorId);
  const [qrCodeSvg, setQrCodeSvg] = useState<string | null>(null);
  const [secretKey, setSecretKey] = useState<string | null>(null);
  const [verifyCode, setVerifyCode] = useState("");
  const [rememberDevice, setRememberDevice] = useState(false); // default OFF
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(initialServerError);
  const [success, setSuccess] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isExistingFactor, setIsExistingFactor] = useState(hasServerVerifiedFactor);
  const [totpDisabledInSupabase, setTotpDisabledInSupabase] = useState(initialMfaDisabled);

  const getExpiredNoticeText = (reason: string): string => {
    switch (reason) {
      case "max_lifetime":
        return "Your 12-hour maximum admin session has ended. Please verify with your 6-digit code again.";
      case "revoked":
        return "Your admin session was revoked from Admin Security. Please verify again to continue.";
      case "role_changed":
        return "Your role permissions were updated. Please verify with your 6-digit code again.";
      case "credentials_changed":
        return "Your account password changed. Please verify with your 6-digit code again.";
      default:
        return "Your admin session expired due to inactivity. Please verify again to continue.";
    }
  };

  const initMfa = useCallback(async () => {
    setLoading(true);
    setError(null);
    setTotpDisabledInSupabase(false);

    try {
      const supabase = createClient();

      if (!forceSetup && !sessionExpiredReason) {
        const { data: aalData, error: aalErr } = await withTimeout(
          supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
          MFA_TIMEOUT_MS,
          "2-step verification status check timed out. Please retry."
        );

        if (aalErr) {
          console.warn("[MFA_AAL_WARN]", aalErr.message);
          if (isTotpDisabledError(aalErr)) {
            setTotpDisabledInSupabase(true);
            return;
          }
        }

        if (aalData?.currentLevel === "aal2") {
          setSuccess(true);
          window.location.assign(safeRedirectPath);
          return;
        }
      }

      const { data: factorsData, error: factorsErr } = await withTimeout(
        supabase.auth.mfa.listFactors(),
        MFA_TIMEOUT_MS,
        "Timed out checking enrolled authenticator factors. Please retry."
      );

      if (factorsErr) {
        console.warn("[MFA_LIST_FACTORS_WARN]", factorsErr.message);
        if (isTotpDisabledError(factorsErr)) {
          setTotpDisabledInSupabase(true);
          return;
        }
        throw new Error(factorsErr.message || "Failed to load authenticator configuration.");
      }

      const verifiedFactor = factorsData?.totp?.find((f) => f.status === "verified");

      if (verifiedFactor && !forceSetup) {
        setIsExistingFactor(true);
        setFactorId(verifiedFactor.id);
        return;
      }

      if (factorsData?.all) {
        for (const factor of factorsData.all) {
          if (factor.status === "unverified" || (forceSetup && factor.status === "verified")) {
            await withTimeout(
              supabase.auth.mfa.unenroll({ factorId: factor.id }),
              MFA_TIMEOUT_MS,
              "Timed out resetting stale authenticator factor."
            ).catch(() => {});
          }
        }
      }

      setIsExistingFactor(false);
      const { data: enrollData, error: enrollErr } = await withTimeout(
        supabase.auth.mfa.enroll({
          factorType: "totp",
          friendlyName: `MockMate Admin (${userRole})`,
        }),
        MFA_TIMEOUT_MS,
        "Timed out generating authenticator QR code. Please retry."
      );

      if (enrollErr) {
        if (isTotpDisabledError(enrollErr)) {
          setTotpDisabledInSupabase(true);
          return;
        }
        throw new Error(enrollErr.message);
      }

      if (enrollData?.totp) {
        setFactorId(enrollData.id);
        setQrCodeSvg(enrollData.totp.qr_code);
        setSecretKey(enrollData.totp.secret);
      } else {
        throw new Error("Authenticator enrollment did not return a QR code. Please retry.");
      }
    } catch (err: any) {
      console.error("[MFA_INIT_ERROR]", err);
      if (isTotpDisabledError(err)) {
        setTotpDisabledInSupabase(true);
      } else {
        setError(err?.message || "Failed to initialize 2-step verification.");
      }
    } finally {
      setLoading(false);
    }
  }, [forceSetup, safeRedirectPath, sessionExpiredReason, userRole]);

  useEffect(() => {
    if (!hasServerVerifiedFactor && !initialMfaDisabled) {
      initMfa();
    }
  }, [hasServerVerifiedFactor, initialMfaDisabled, initMfa]);

  useEffect(() => {
    if (!loading && !success && (isExistingFactor || qrCodeSvg)) {
      inputRef.current?.focus();
    }
  }, [loading, success, isExistingFactor, qrCodeSvg]);

  const handleCopySecret = async () => {
    if (!secretKey) return;
    try {
      await navigator.clipboard.writeText(secretKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  const handleCodeChange = (val: string) => {
    const clean = val.replace(/\D/g, "").slice(0, 6);
    setVerifyCode(clean);
    if (error) setError(null);
  };

  const handleCodePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData("text");
    const digits = pasted.replace(/\D/g, "").slice(0, 6);
    if (digits.length > 0) {
      e.preventDefault();
      setVerifyCode(digits);
      if (error) setError(null);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = verifyCode.replace(/\D/g, "").trim();

    if (!/^\d{6}$/.test(cleanCode)) {
      setError("Please enter the 6-digit code from your authenticator app.");
      return;
    }

    if (!factorId) {
      setError("No MFA factor found. Please retry setup.");
      return;
    }

    setVerifying(true);
    setError(null);

    try {
      const supabase = createClient();
      const { error: verifyErr } = await withTimeout(
        supabase.auth.mfa.challengeAndVerify({
          factorId,
          code: cleanCode,
        }),
        MFA_TIMEOUT_MS,
        "Verification request timed out. Please try again."
      );

      if (verifyErr) {
        if (isTotpDisabledError(verifyErr)) {
          setTotpDisabledInSupabase(true);
          return;
        }
        throw new Error(
          verifyErr.message || "Invalid authenticator code. Please check your app and try again."
        );
      }

      if (rememberDevice) {
        const tdRes = await withTimeout(
          fetch("/api/admin/auth/trusted-devices", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
          }),
          MFA_TIMEOUT_MS,
          "Registering trusted device timed out. Please retry."
        );
        if (!tdRes.ok) {
          const tdData = await tdRes.json().catch(() => ({}));
          console.warn("[MFA_TRUSTED_DEVICE_WARN]", tdData?.error || tdRes.status);
          // Fallback to establishing session cleanly even if device registration warned
          await fetch("/api/admin/auth/session", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "start", authMethod: "totp" }),
          }).catch(() => {});
        }
      } else {
        await withTimeout(
          fetch("/api/admin/auth/session", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "start", authMethod: "totp" }),
          }),
          MFA_TIMEOUT_MS,
          "Starting admin session timed out. Please retry."
        ).catch(() => {});
      }

      setSuccess(true);
      setTimeout(() => {
        window.location.assign(safeRedirectPath);
      }, 300);
    } catch (err: any) {
      setError(err?.message || "Verification failed");
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface text-foreground flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-card border border-border rounded-xl p-6 sm:p-8 shadow-sm space-y-6">
        {/* Card Brand & Title */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-indigo-600 to-violet-600 flex items-center justify-center text-white shadow-sm">
                <Sparkles className="w-4 h-4" />
              </div>
              <span className="font-bold text-base text-foreground tracking-tight">MockMate</span>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-accent-soft text-accent-text border border-indigo-200 dark:border-indigo-800">
                Admin
              </span>
            </div>
            <ThemeToggle />
          </div>

          <div className="space-y-1">
            <h1 className="text-xl font-bold tracking-tight text-foreground">
              {success
                ? "2-Step Login Verified"
                : sessionExpiredReason
                ? "Session expired, verify again"
                : isExistingFactor
                ? "Admin 2-Step Login"
                : "Set Up 2-Step Login"}
            </h1>
            <p className="text-xs text-muted-foreground break-words">
              Signed in as <span className="text-foreground font-medium">{userEmail}</span>{" "}
              <span className="uppercase text-[10px] font-semibold px-1.5 py-0.5 rounded bg-muted text-secondary border border-border">
                {userRole}
              </span>
            </p>
          </div>
        </div>

        {/* Friendly Session Expired Screen Banner */}
        {sessionExpiredReason && !success && (
          <div
            role="status"
            className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-2.5"
          >
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <div className="space-y-0.5">
              <p className="font-semibold">Admin session expired — verify again</p>
              <p className="text-amber-800 dark:text-amber-300 leading-relaxed">
                {getExpiredNoticeText(sessionExpiredReason)}
              </p>
            </div>
          </div>
        )}

        {/* Success State */}
        {success && (
          <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/80 text-emerald-800 dark:text-emerald-200 text-xs text-center space-y-2">
            <ShieldCheck className="w-6 h-6 mx-auto text-emerald-600 dark:text-emerald-400" />
            <p className="font-semibold">AAL2 Session Activated</p>
            <p className="text-muted-foreground">Redirecting to {safeRedirectPath}...</p>
          </div>
        )}

        {/* Loading State */}
        {loading && !success && (
          <div className="py-8 text-center space-y-3" role="status" aria-busy="true">
            <Spinner size="lg" className="text-indigo-600 dark:text-indigo-400 mx-auto" />
            <p className="text-xs font-medium text-muted-foreground">
              Checking your 2-step verification status...
            </p>
          </div>
        )}

        {/* Supabase TOTP Disabled State */}
        {!loading && totpDisabledInSupabase && (
          <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 space-y-3">
            <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 font-semibold text-xs">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>2-step login is not enabled for this project</span>
            </div>
            <p className="text-xs text-secondary leading-relaxed">
              Enable TOTP multi-factor authentication in your Supabase project settings so admins can enroll an authenticator app:
            </p>
            <ol className="text-xs text-muted-foreground list-decimal list-inside space-y-1">
              <li>Open your Supabase Project Dashboard</li>
              <li>
                Go to <strong className="text-foreground">Authentication → Sign In / Providers</strong>
              </li>
              <li>
                Enable <strong className="text-foreground">TOTP (App Authenticator)</strong> and Save
              </li>
            </ol>
            <button
              type="button"
              onClick={initMfa}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white transition-colors inline-flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {/* Inline Error Message */}
        {!loading && error && !totpDisabledInSupabase && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/80 text-rose-700 dark:text-rose-300 text-xs space-y-2.5"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="break-words min-w-0">{error}</span>
            </div>
            {!qrCodeSvg && !isExistingFactor && (
              <button
                type="button"
                onClick={initMfa}
                className="w-full inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 rounded-xl bg-muted hover:bg-border text-foreground font-semibold transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            )}
          </div>
        )}

        {/* Fallback trigger if needed */}
        {!loading && !success && !isExistingFactor && !qrCodeSvg && !totpDisabledInSupabase && !error && (
          <div className="text-center py-4 space-y-4">
            <p className="text-xs text-muted-foreground">
              Configure your authenticator app for two-step admin verification.
            </p>
            <button
              type="button"
              onClick={initMfa}
              className="w-full inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs transition-colors shadow-sm"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Generate Authenticator QR Code</span>
            </button>
          </div>
        )}

        {/* Step-by-Step Enrollment (New Factor) */}
        {!loading && !success && !isExistingFactor && qrCodeSvg && !totpDisabledInSupabase && (
          <div className="space-y-5">
            <div className="p-4 rounded-xl bg-surface border border-border space-y-3 text-center">
              <span className="text-xs font-semibold text-foreground block">
                Step 1 · Scan QR code in Google Authenticator
              </span>
              <div className="p-3 bg-white rounded-xl inline-block border border-slate-200 shadow-sm">
                {qrCodeSvg.includes("<svg") ? (
                  <div
                    className="w-44 h-44 mx-auto flex items-center justify-center [&>svg]:w-full [&>svg]:h-full"
                    dangerouslySetInnerHTML={{
                      __html: qrCodeSvg.slice(qrCodeSvg.indexOf("<svg")),
                    }}
                  />
                ) : (
                  <img
                    src={
                      qrCodeSvg.startsWith("data:")
                        ? qrCodeSvg
                        : `data:image/svg+xml;utf-8,${encodeURIComponent(qrCodeSvg)}`
                    }
                    alt="Authenticator QR Code"
                    className="w-44 h-44 mx-auto"
                  />
                )}
              </div>

              {secretKey && (
                <div className="space-y-1 text-left pt-1">
                  <label className="text-[11px] font-medium text-muted-foreground">
                    Manual setup key:
                  </label>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 bg-card border border-border rounded-lg px-2.5 py-2 text-xs text-accent-text font-mono tracking-wider overflow-x-auto">
                      {secretKey}
                    </code>
                    <button
                      type="button"
                      onClick={handleCopySecret}
                      className="min-h-[40px] min-w-[40px] p-2 rounded-lg bg-muted hover:bg-border text-foreground transition-colors flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                      title="Copy secret key"
                      aria-label="Copy secret key"
                    >
                      {copied ? (
                        <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>

            <form onSubmit={handleVerify} className="space-y-3">
              <label
                htmlFor="mfa-enroll-code"
                className="text-xs font-semibold text-foreground block"
              >
                Step 2 · Enter 6-digit verification code
              </label>
              <input
                ref={inputRef}
                id="mfa-enroll-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={verifyCode}
                onChange={(e) => handleCodeChange(e.target.value)}
                onPaste={handleCodePaste}
                placeholder="123456"
                className="w-full bg-surface border border-input rounded-xl p-3 text-center text-xl font-mono tracking-widest text-foreground placeholder-muted-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
                autoFocus
              />
              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-surface border border-border cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberDevice}
                  onChange={(e) => setRememberDevice(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-border text-indigo-600 focus:ring-indigo-500 shrink-0"
                />
                <span className="text-xs text-secondary leading-relaxed">
                  <strong className="text-foreground block">
                    Remember this device for {trustedDeviceDays} days
                  </strong>
                  Skips daily prompts on this browser for normal views. Sensitive actions still require a fresh code.
                </span>
              </label>
              <ButtonLoading
                type="submit"
                loading={verifying}
                loadingText="Verifying Code..."
                disabled={verifyCode.length < 6}
                className="w-full min-h-[44px] py-2.5 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <span>Verify &amp; Enable 2-Step Login</span>
              </ButtonLoading>
            </form>
          </div>
        )}

        {/* Verify-Only Form (Existing Factor) */}
        {!loading && !success && isExistingFactor && !totpDisabledInSupabase && (
          <form onSubmit={handleVerify} className="space-y-4">
            <p className="text-xs text-secondary leading-relaxed">
              Enter the 6-digit verification code from your authenticator app for{" "}
              <strong className="text-foreground">MockMate</strong>.
            </p>

            <div>
              <label htmlFor="mfa-verify-code" className="sr-only">
                6-digit authenticator code
              </label>
              <input
                ref={inputRef}
                id="mfa-verify-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={verifyCode}
                onChange={(e) => handleCodeChange(e.target.value)}
                onPaste={handleCodePaste}
                placeholder="123456"
                className="w-full bg-surface border border-input rounded-xl p-3 text-center text-xl font-mono tracking-widest text-foreground placeholder-muted-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
                autoFocus
              />
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-surface border border-border cursor-pointer select-none">
              <input
                type="checkbox"
                checked={rememberDevice}
                onChange={(e) => setRememberDevice(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-border text-indigo-600 focus:ring-indigo-500 shrink-0"
              />
              <span className="text-xs text-secondary leading-relaxed">
                <strong className="text-foreground block">
                  Remember this device for {trustedDeviceDays} days
                </strong>
                Skips daily prompts on this browser for normal views. Sensitive actions still require a fresh code.
              </span>
            </label>

            <ButtonLoading
              type="submit"
              loading={verifying}
              loadingText="Verifying..."
              disabled={verifyCode.length < 6}
              className="w-full min-h-[44px] py-2.5 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <span>Verify &amp; Continue</span>
            </ButtonLoading>
          </form>
        )}

        {/* Footer Links */}
        <div className="pt-3 border-t border-border flex items-center justify-between text-xs text-muted-foreground">
          <Link
            href="/dashboard"
            className="hover:text-foreground transition-colors py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded"
          >
            ← Return to dashboard
          </Link>
          <button
            type="button"
            onClick={initMfa}
            className="hover:text-foreground inline-flex items-center gap-1 transition-colors py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Retry</span>
          </button>
        </div>
      </div>
    </div>
  );
}
