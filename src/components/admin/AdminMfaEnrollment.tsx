"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import { getSafeAdminRedirectPath } from "@/lib/auth-guards";
import {
  SafeMfaFactorSummary,
  formatMfaErrorMessage,
  isMfaDisabledError,
  sortTotpFactorsNewestFirst,
  verifyEnrollmentConsistency,
} from "@/lib/admin-mfa";
import {
  ShieldCheck,
  Sparkles,
  Copy,
  Check,
  AlertCircle,
  RefreshCw,
  ShieldAlert,
  KeyRound,
  LifeBuoy,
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
  initialVerifiedFactors?: SafeMfaFactorSummary[];
  initialMfaDisabled?: boolean;
  initialServerError?: string | null;
  sessionExpiredReason?: string | null;
  trustedDeviceDays?: number;
  hasRecoveryKeyConfigured?: boolean;
}

const MFA_TIMEOUT_MS = 10000;

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error(message)), ms)),
  ]);
}

export function AdminMfaEnrollment({
  userEmail,
  userRole,
  redirectPath = "/admin",
  forceSetup = false,
  initialExistingFactorId = null,
  initialVerifiedFactors = [],
  initialMfaDisabled = false,
  initialServerError = null,
  sessionExpiredReason = null,
  trustedDeviceDays = 14,
  hasRecoveryKeyConfigured = false,
}: AdminMfaEnrollmentProps) {
  const safeRedirectPath = getSafeAdminRedirectPath(redirectPath, "/admin");
  const hasServerVerifiedFactor = Boolean(initialExistingFactorId && !forceSetup);
  const inputRef = useRef<HTMLInputElement>(null);

  // Strict serialization refs prevent StrictMode double-mount race conditions
  const initInFlightRef = useRef(false);
  const initSeqRef = useRef(0);

  const [loading, setLoading] = useState(!hasServerVerifiedFactor && !initialMfaDisabled);
  const [verifiedFactors, setVerifiedFactors] = useState<SafeMfaFactorSummary[]>(
    sortTotpFactorsNewestFirst(initialVerifiedFactors)
  );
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
  const [unverifiedFactorIds, setUnverifiedFactorIds] = useState<string[]>([]);
  const [clearingUnverified, setClearingUnverified] = useState(false);
  const [totpDisabledInSupabase, setTotpDisabledInSupabase] = useState(initialMfaDisabled);

  // Recovery panel state (strictly gated by identity verification + explicit confirmation)
  const [showRecovery, setShowRecovery] = useState(false);
  const [recoveryMethod, setRecoveryMethod] = useState<"password" | "recovery_key">(
    hasRecoveryKeyConfigured ? "password" : "password"
  );
  const [recoveryCredential, setRecoveryCredential] = useState("");
  const [recoveryConfirmText, setRecoveryConfirmText] = useState("");
  const [recoveryAckChecked, setRecoveryAckChecked] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [recoverySuccessNote, setRecoverySuccessNote] = useState<string | null>(null);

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

  const initMfa = useCallback(
    async (opts: { bypassLock?: boolean; afterRecovery?: boolean } = {}) => {
      if (initInFlightRef.current && !opts.bypassLock) {
        return;
      }
      initInFlightRef.current = true;
      const mySeq = ++initSeqRef.current;

      setLoading(true);
      setError(null);
      setTotpDisabledInSupabase(false);

      try {
        const supabase = createClient();

        // 1. Check current AAL status unless recovering / expired / forced setup
        let currentAal: string | null = null;
        if (!sessionExpiredReason && !opts.afterRecovery) {
          const { data: aalData, error: aalErr } = await withTimeout(
            supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
            MFA_TIMEOUT_MS,
            "2-step verification status check timed out. Please retry."
          );
          if (mySeq !== initSeqRef.current) return;

          if (aalErr) {
            if (isMfaDisabledError(aalErr)) {
              setTotpDisabledInSupabase(true);
              return;
            }
          } else {
            currentAal = aalData?.currentLevel || null;
          }

          if (currentAal === "aal2" && !forceSetup) {
            setSuccess(true);
            window.location.assign(safeRedirectPath);
            return;
          }
        }

        // 2. Inspect existing MFA factors (without trusting stale ordering)
        const { data: factorsData, error: factorsErr } = await withTimeout(
          supabase.auth.mfa.listFactors(),
          MFA_TIMEOUT_MS,
          "Timed out checking enrolled authenticator factors. Please retry."
        );
        if (mySeq !== initSeqRef.current) return;

        if (factorsErr) {
          if (isMfaDisabledError(factorsErr)) {
            setTotpDisabledInSupabase(true);
            return;
          }
          throw new Error(formatMfaErrorMessage(factorsErr, { phase: "init" }));
        }

        const activeVerified = sortTotpFactorsNewestFirst(
          (factorsData?.totp || []).filter((f) => f.status === "verified")
        ).map((f) => ({
          id: f.id,
          friendly_name: f.friendly_name || "MockMate Authenticator",
          factor_type: f.factor_type || "totp",
          status: f.status || "verified",
          created_at: f.created_at,
          updated_at: f.updated_at,
        }));

        setVerifiedFactors(activeVerified);

        // If verified factor(s) exist:
        if (activeVerified.length > 0 && !opts.afterRecovery) {
          // If user came with ?setup=true while at AAL1, client unenroll is disallowed by Supabase:
          // surface verified factor AND open recovery panel instead of silently failing.
          if (forceSetup && currentAal !== "aal2") {
            setIsExistingFactor(true);
            setFactorId(activeVerified[0].id);
            setQrCodeSvg(null);
            setSecretKey(null);
            setShowRecovery(true);
            setError(
              "An existing verified authenticator factor is already active. Enter its 6-digit code, or verify your identity below to reset & re-enroll."
            );
            return;
          }

          // Already at AAL2 and explicitly requested setup/reset? Keep user confirmation clear.
          if (!forceSetup) {
            setIsExistingFactor(true);
            setFactorId(activeVerified[0].id);
            setQrCodeSvg(null);
            setSecretKey(null);
            return;
          }
        }

        // 3. Preserve all existing factors — NEVER delete existing factors automatically!
        const allFactors = factorsData?.all || [];
        const existingUnverified = allFactors.filter((f) => f.status === "unverified");
        setUnverifiedFactorIds(existingUnverified.map((f) => f.id));

        // 4. Enroll single fresh Supabase TOTP factor with collision-safe name
        setIsExistingFactor(false);
        const existingNames = new Set(
          allFactors.map((f) => (f.friendly_name || "").trim().toLowerCase()).filter(Boolean)
        );
        const baseName = `MockMate Admin (${userRole})`;
        const uniqueSuffix = new Date().toISOString().slice(11, 19).replace(/:/g, "");
        const candidateFriendlyName = existingNames.has(baseName.toLowerCase())
          ? `${baseName} #${uniqueSuffix}`
          : baseName;

        let enrollRes = await withTimeout(
          supabase.auth.mfa.enroll({
            factorType: "totp",
            issuer: "MockMate",
            friendlyName: candidateFriendlyName,
          }),
          MFA_TIMEOUT_MS,
          "Timed out generating authenticator QR code. Please retry."
        );
        if (mySeq !== initSeqRef.current) return;

        // Retry once with unique timestamp suffix ONLY if friendlyName still collided
        if (
          enrollRes.error &&
          ((enrollRes.error as any)?.code === "mfa_factor_name_conflict" ||
            enrollRes.error.message?.toLowerCase().includes("friendly name"))
        ) {
          enrollRes = await withTimeout(
            supabase.auth.mfa.enroll({
              factorType: "totp",
              issuer: "MockMate",
              friendlyName: `${baseName} #${Date.now().toString().slice(-6)}`,
            }),
            MFA_TIMEOUT_MS,
            "Timed out generating authenticator QR code. Please retry."
          );
          if (mySeq !== initSeqRef.current) return;
        }

        if (enrollRes.error) {
          if (isMfaDisabledError(enrollRes.error)) {
            setTotpDisabledInSupabase(true);
            return;
          }
          throw new Error(formatMfaErrorMessage(enrollRes.error, { phase: "init" }));
        }

        const enrollData = enrollRes.data;
        const consistency = verifyEnrollmentConsistency(enrollData as any);
        if (!consistency.valid) {
          throw new Error(consistency.reason || "Invalid authenticator enrollment payload.");
        }

        // Bind factorId, QR code, and secret atomically from the exact same enroll() response
        setFactorId(enrollData!.id);
        setQrCodeSvg(enrollData!.totp.qr_code);
        setSecretKey(enrollData!.totp.secret);
      } catch (err: any) {
        if (mySeq !== initSeqRef.current) return;
        console.error("[MFA_INIT_ERROR]", err?.message || "Initialization error");
        if (isMfaDisabledError(err)) {
          setTotpDisabledInSupabase(true);
        } else {
          setError(formatMfaErrorMessage(err, { phase: "init" }));
        }
      } finally {
        initInFlightRef.current = false;
        if (mySeq === initSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [forceSetup, safeRedirectPath, sessionExpiredReason, userRole]
  );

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
      setError("No MFA factor found. Click Retry below to reload setup.");
      return;
    }

    setVerifying(true);
    setError(null);

    try {
      const supabase = createClient();

      // Step 1: Explicitly create a challenge bound to the exact displayed factorId
      const { data: challengeData, error: challengeErr } = await withTimeout(
        supabase.auth.mfa.challenge({ factorId }),
        MFA_TIMEOUT_MS,
        "Timed out starting authenticator verification challenge. Please try again."
      );

      if (challengeErr) {
        if (isMfaDisabledError(challengeErr)) {
          setTotpDisabledInSupabase(true);
          return;
        }
        throw new Error(
          formatMfaErrorMessage(challengeErr, {
            hasExistingFactor: isExistingFactor,
            phase: "challenge",
          })
        );
      }

      if (!challengeData?.id) {
        throw new Error("Verification challenge ID was not returned. Please try again.");
      }

      // Step 2: Explicitly verify using matching factorId + challengeId + 6-digit code
      const { error: verifyErr } = await withTimeout(
        supabase.auth.mfa.verify({
          factorId,
          challengeId: challengeData.id,
          code: cleanCode,
        }),
        MFA_TIMEOUT_MS,
        "Verification request timed out. Please try again."
      );

      if (verifyErr) {
        if (isMfaDisabledError(verifyErr)) {
          setTotpDisabledInSupabase(true);
          return;
        }
        throw new Error(
          formatMfaErrorMessage(verifyErr, {
            hasExistingFactor: isExistingFactor,
            phase: "verify",
          })
        );
      }

      // Step 3: Verify client session transitioned to AAL2 before establishing server session
      const { data: aalAfter } = await withTimeout(
        supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
        MFA_TIMEOUT_MS,
        "Session assurance check timed out."
      );
      if (aalAfter?.currentLevel !== "aal2") {
        await supabase.auth.refreshSession().catch(() => {});
        const { data: aalRetried } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
        if (aalRetried?.currentLevel !== "aal2") {
          throw new Error(
            "Verification succeeded, but your browser session did not upgrade to AAL2. Please refresh and sign in again."
          );
        }
      }

      // Step 4: Verify server sees AAL2 session cookies & start admin session / optional trusted device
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
          if (tdRes.status === 403 || tdRes.status === 401) {
            throw new Error(
              tdData?.error ||
                "Server session is not synchronized at AAL2 yet. Please retry or sign out and log back in."
            );
          }
          // Fallback to establishing session cleanly if trusted-device table hasn't migrated yet
          const sessRes = await fetch("/api/admin/auth/session", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "start", authMethod: "totp" }),
          });
          if (!sessRes.ok) {
            throw new Error("Unable to start admin session on server. Please try again.");
          }
        }
      } else {
        const sessRes = await withTimeout(
          fetch("/api/admin/auth/session", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "start", authMethod: "totp" }),
          }),
          MFA_TIMEOUT_MS,
          "Starting admin session timed out. Please retry."
        );
        if (!sessRes.ok) {
          const sessData = await sessRes.json().catch(() => ({}));
          throw new Error(
            sessData?.error ||
              "Server did not confirm your AAL2 session cookies. Please reload and try again."
          );
        }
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

  const handleRecoveryReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecoveryError(null);
    setRecoverySuccessNote(null);

    if (!recoveryCredential.trim()) {
      setRecoveryError(
        recoveryMethod === "password"
          ? "Enter your account password to verify your identity."
          : "Enter your server ADMIN_RECOVERY_KEY to verify your identity."
      );
      return;
    }

    if (recoveryConfirmText.trim().toUpperCase().replace(/\s+/g, "_") !== "RESET_MFA") {
      setRecoveryError('Type "RESET MFA" to confirm removing existing MFA factors.');
      return;
    }

    if (!recoveryAckChecked) {
      setRecoveryError("Please tick the confirmation box to proceed.");
      return;
    }

    setRecovering(true);
    try {
      const res = await withTimeout(
        fetch("/api/admin/auth/mfa-recovery", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            verificationMethod: recoveryMethod,
            credential: recoveryCredential,
            confirmPhrase: recoveryConfirmText,
            acknowledgeRemoval: recoveryAckChecked,
          }),
        }),
        MFA_TIMEOUT_MS,
        "Recovery request timed out. Please try again."
      );

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Failed to verify identity for MFA reset.");
      }

      setShowRecovery(false);
      setRecoveryCredential("");
      setRecoveryConfirmText("");
      setRecoveryAckChecked(false);
      setVerifyCode("");
      setIsExistingFactor(false);
      setFactorId(null);
      setVerifiedFactors([]);
      setRecoverySuccessNote(
        "Old authenticator factors removed. Scan this new QR code in Google Authenticator and enter the 6-digit code to complete enrollment."
      );

      await initMfa({ bypassLock: true, afterRecovery: true });
    } catch (err: any) {
      setRecoveryError(err?.message || "Unable to reset MFA factor.");
    } finally {
      setRecovering(false);
    }
  };

  const handleExplicitClearUnverified = async () => {
    if (unverifiedFactorIds.length === 0) return;
    setClearingUnverified(true);
    setError(null);
    try {
      const supabase = createClient();
      for (const id of unverifiedFactorIds) {
        const { error: unenrollErr } = await withTimeout(
          supabase.auth.mfa.unenroll({ factorId: id }),
          MFA_TIMEOUT_MS,
          "Timed out removing incomplete authenticator setup."
        );
        if (unenrollErr) {
          throw new Error(unenrollErr.message);
        }
      }
      setUnverifiedFactorIds([]);
      await initMfa({ bypassLock: true });
    } catch (err: any) {
      setError(formatMfaErrorMessage(err, { phase: "init" }));
    } finally {
      setClearingUnverified(false);
    }
  };

  const activeFactorSummary = verifiedFactors.find((f) => f.id === factorId);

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

        {/* Recovery Success Notice */}
        {recoverySuccessNote && !success && (
          <div
            role="status"
            className="p-3.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/80 text-indigo-900 dark:text-indigo-200 text-xs flex items-start gap-2.5"
          >
            <KeyRound className="w-4 h-4 shrink-0 mt-0.5 text-indigo-600 dark:text-indigo-400" />
            <p className="leading-relaxed">{recoverySuccessNote}</p>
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
                Go to <strong className="text-foreground">Authentication → Multi-Factor Authentication</strong>
              </li>
              <li>
                Enable <strong className="text-foreground">TOTP (App Authenticator)</strong> and Save
              </li>
            </ol>
            <button
              type="button"
              onClick={() => initMfa({ bypassLock: true })}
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
              <span className="break-words min-w-0 leading-relaxed">{error}</span>
            </div>
            {!qrCodeSvg && !isExistingFactor && (
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => initMfa({ bypassLock: true })}
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 rounded-xl bg-muted hover:bg-border text-foreground font-semibold transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry</span>
                </button>
                {unverifiedFactorIds.length > 0 && (
                  <button
                    type="button"
                    disabled={clearingUnverified}
                    onClick={handleExplicitClearUnverified}
                    className="w-full inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold transition-colors disabled:opacity-50"
                  >
                    <span>
                      {clearingUnverified
                        ? "Removing Incomplete Setups..."
                        : `Remove ${unverifiedFactorIds.length} Incomplete Unverified Setup(s)`}
                    </span>
                  </button>
                )}
              </div>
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
              onClick={() => initMfa({ bypassLock: true })}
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
                    Manual setup key (matches the QR code above):
                  </label>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 bg-card border border-border rounded-lg px-2.5 py-2 text-xs text-accent-text font-mono tracking-wider overflow-x-auto select-all">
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
              {factorId && (
                <p className="text-[10px] font-mono text-muted-foreground">
                  Enrolling factor …{factorId.slice(-6)} · Ensure phone clock is set to Automatic
                </p>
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

        {/* Verify-Only Form (Existing Verified Factor) */}
        {!loading && !success && isExistingFactor && !totpDisabledInSupabase && (
          <div className="space-y-4">
            <form onSubmit={handleVerify} className="space-y-4">
              <div className="space-y-1.5">
                <p className="text-xs text-secondary leading-relaxed">
                  Enter the 6-digit verification code from Google Authenticator for{" "}
                  <strong className="text-foreground">MockMate</strong>.
                </p>
                {activeFactorSummary && (
                  <p className="text-[11px] text-muted-foreground font-mono">
                    Factor: {activeFactorSummary.friendly_name} (…{activeFactorSummary.id.slice(-6)})
                  </p>
                )}
              </div>

              {verifiedFactors.length > 1 && (
                <div className="space-y-1">
                  <label htmlFor="mfa-factor-select" className="text-[11px] font-medium text-muted-foreground">
                    Multiple enrolled authenticators detected — choose factor:
                  </label>
                  <select
                    id="mfa-factor-select"
                    value={factorId || ""}
                    onChange={(e) => {
                      setFactorId(e.target.value);
                      setError(null);
                    }}
                    className="w-full bg-surface border border-input rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {verifiedFactors.map((f, idx) => (
                      <option key={f.id} value={f.id}>
                        {idx === 0 ? "Latest · " : ""}
                        {f.friendly_name} (…{f.id.slice(-6)})
                      </option>
                    ))}
                  </select>
                </div>
              )}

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

            {/* Safe Identity-Verified Recovery Panel */}
            <div className="pt-2 border-t border-border">
              <button
                type="button"
                onClick={() => {
                  setShowRecovery((prev) => !prev);
                  setRecoveryError(null);
                }}
                className="text-xs font-medium text-accent-text hover:underline inline-flex items-center gap-1.5"
              >
                <LifeBuoy className="w-3.5 h-3.5" />
                <span>
                  {showRecovery
                    ? "Hide authenticator recovery"
                    : "Lost access or codes failing? Reset & re-enroll authenticator"}
                </span>
              </button>

              {showRecovery && (
                <form
                  onSubmit={handleRecoveryReset}
                  className="mt-3 p-4 rounded-xl bg-surface border border-border space-y-3"
                >
                  <p className="text-xs text-secondary leading-relaxed">
                    Verify your identity and explicitly confirm removing the old factor so you can scan a fresh QR code.
                  </p>

                  {hasRecoveryKeyConfigured && (
                    <div className="flex items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => setRecoveryMethod("password")}
                        className={`px-2.5 py-1.5 rounded-lg border font-medium ${
                          recoveryMethod === "password"
                            ? "bg-accent-soft text-accent-text border-indigo-300 dark:border-indigo-700"
                            : "bg-card text-muted-foreground border-border"
                        }`}
                      >
                        Account Password
                      </button>
                      <button
                        type="button"
                        onClick={() => setRecoveryMethod("recovery_key")}
                        className={`px-2.5 py-1.5 rounded-lg border font-medium ${
                          recoveryMethod === "recovery_key"
                            ? "bg-accent-soft text-accent-text border-indigo-300 dark:border-indigo-700"
                            : "bg-card text-muted-foreground border-border"
                        }`}
                      >
                        Server Recovery Key
                      </button>
                    </div>
                  )}

                  <div className="space-y-1">
                    <label htmlFor="mfa-recovery-cred" className="text-[11px] font-medium text-foreground block">
                      {recoveryMethod === "password"
                        ? "Current account password"
                        : "Server ADMIN_RECOVERY_KEY"}
                    </label>
                    <input
                      id="mfa-recovery-cred"
                      type="password"
                      autoComplete="current-password"
                      value={recoveryCredential}
                      onChange={(e) => setRecoveryCredential(e.target.value)}
                      placeholder={
                        recoveryMethod === "password"
                          ? "Enter your MockMate password"
                          : "Enter configured ADMIN_RECOVERY_KEY"
                      }
                      className="w-full bg-card border border-input rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="mfa-recovery-confirm" className="text-[11px] font-medium text-foreground block">
                      Type <code className="font-mono font-bold">RESET MFA</code> to confirm
                    </label>
                    <input
                      id="mfa-recovery-confirm"
                      type="text"
                      value={recoveryConfirmText}
                      onChange={(e) => setRecoveryConfirmText(e.target.value)}
                      placeholder="RESET MFA"
                      className="w-full bg-card border border-input rounded-lg px-3 py-2 text-xs font-mono text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <label className="flex items-start gap-2 text-[11px] text-secondary cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={recoveryAckChecked}
                      onChange={(e) => setRecoveryAckChecked(e.target.checked)}
                      className="mt-0.5 h-3.5 w-3.5 rounded border-border text-rose-600"
                    />
                    <span>
                      I confirm removing my existing MFA factor(s) and will immediately enroll & verify a new authenticator code.
                    </span>
                  </label>

                  {recoveryError && (
                    <p className="text-xs text-rose-600 dark:text-rose-400 break-words">
                      {recoveryError}
                    </p>
                  )}

                  <ButtonLoading
                    type="submit"
                    loading={recovering}
                    loadingText="Verifying & Resetting..."
                    className="w-full min-h-[40px] py-2 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white transition-colors"
                  >
                    Verify Identity &amp; Re-Enroll MFA
                  </ButtonLoading>
                </form>
              )}
            </div>
          </div>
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
            onClick={() => initMfa({ bypassLock: true })}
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
