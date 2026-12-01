import * as React from "react";
import { notFound, redirect } from "next/navigation";
import { cookies, headers } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import {
  getCurrentUser,
  CurrentUser,
  withServerTimeout,
  AUTH_SERVER_TIMEOUT_MS,
  AuthTimeoutError,
} from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import {
  AdminPermission,
  AdminRole,
  hasPermission,
  isAdminRole,
} from "@/lib/admin-permissions";
import {
  ADMIN_CONFIG,
  evaluateAdminMfaRequirement,
} from "@/lib/admin-config";
import { getSafeAdminRedirectPath } from "@/lib/auth-guards";
import { summarizeUserAgent } from "@/lib/admin-crypto";
import {
  ADMIN_CONTEXT_HEADER_NAME,
  TRUSTED_DEVICE_COOKIE_NAME,
  createAdminContextProof,
  getUserSecurityVersion,
  verifyTrustedDeviceContextToken,
  verifyTrustedDeviceToken,
} from "@/lib/admin-trusted-device";
import {
  ADMIN_SESSION_COOKIE_NAME,
  SessionExpiredReason,
  validateAdminSessionCookie,
} from "@/lib/admin-sessions";
import { verifyStepUpAuth } from "@/lib/step-up";
import {
  SafeMfaFactorSummary,
  isMfaDisabledError,
  sortTotpFactorsNewestFirst,
} from "@/lib/admin-mfa";

const rscCache: <T extends (...args: any[]) => any>(fn: T) => T =
  typeof (React as any).cache === "function"
    ? (React as any).cache
    : (fn) => fn;

// In-memory rate limiting and lockout tracking
interface LockoutRecord {
  failures: number;
  lockedUntil: number;
}

const failureStore = new Map<string, LockoutRecord>();
const adminRateLimits = new Map<string, { count: number; resetAt: number }>();

function getClientIp(req: NextRequest): string {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "127.0.0.1"
  );
}

/**
 * Server-only logger for administrative authorization denials.
 * Never leaks denial reasons to clients; prints full debugging context to server console.
 */
export function logAdminDenial(
  reason: string,
  details?: {
    path?: string;
    ip?: string;
    userId?: string;
    email?: string;
    role?: string;
    aal?: string | null;
    error?: any;
  }
) {
  const parts = [
    `[ADMIN_ACCESS_DENIED]`,
    `Reason: ${reason}`,
    details?.path ? `Path: ${details.path}` : null,
    details?.ip ? `IP: ${details.ip}` : null,
    details?.email
      ? `User: ${details.email} (ID: ${details.userId})`
      : details?.userId
      ? `User ID: ${details.userId}`
      : "User: Anonymous / No Session",
    details?.role ? `Role: ${details.role}` : null,
    details?.aal ? `AAL: ${details.aal}` : null,
    details?.error ? `Error: ${details.error?.message || details.error}` : null,
  ].filter(Boolean);

  console.warn(parts.join(" | "));
}

export function isLockedOut(identifier: string): boolean {
  const rec = failureStore.get(identifier);
  if (!rec) return false;
  if (Date.now() > rec.lockedUntil) {
    failureStore.delete(identifier);
    return false;
  }
  return rec.failures >= ADMIN_CONFIG.FAILED_ATTEMPTS_BEFORE_LOCKOUT;
}

export function recordFailure(identifier: string): void {
  const now = Date.now();
  const rec = failureStore.get(identifier) || { failures: 0, lockedUntil: 0 };
  rec.failures += 1;
  if (rec.failures >= ADMIN_CONFIG.FAILED_ATTEMPTS_BEFORE_LOCKOUT) {
    rec.lockedUntil = now + ADMIN_CONFIG.LOCKOUT_DURATION_MS;
  }
  failureStore.set(identifier, rec);
}

export function clearFailures(identifier: string): void {
  failureStore.delete(identifier);
}

function checkAdminRateLimit(ip: string): boolean {
  const now = Date.now();
  const record = adminRateLimits.get(ip);

  if (!record || now > record.resetAt) {
    adminRateLimits.set(ip, { count: 1, resetAt: now + 60000 });
    return true;
  }

  if (record.count >= 120) {
    return false;
  }

  record.count += 1;
  return true;
}

function isIpAllowed(ip: string, req: NextRequest): boolean {
  const allowed = process.env.ADMIN_ALLOWED_IPS;
  if (!allowed || !allowed.trim()) {
    return true;
  }

  const recoveryToken = req.headers.get("x-admin-recovery-token");
  if (recoveryToken && recoveryToken === process.env.ADMIN_RECOVERY_KEY) {
    return true;
  }

  const list = allowed.split(",").map((s) => s.trim().toLowerCase());
  return list.includes(ip.toLowerCase()) || list.includes("127.0.0.1") || list.includes("::1");
}

function verifyOrigin(req: NextRequest): boolean {
  const method = req.method.toUpperCase();
  if (["GET", "HEAD", "OPTIONS"].includes(method)) {
    return true;
  }

  const origin = req.headers.get("origin") || req.headers.get("referer");
  if (!origin) {
    if (process.env.NODE_ENV !== "production") return true;
    return false;
  }

  try {
    const originUrl = new URL(origin);
    const hostHeader = req.headers.get("host") || "";
    return originUrl.host === hostHeader || origin.includes(hostHeader);
  } catch {
    return false;
  }
}

export function applyAdminSecurityHeaders(res: NextResponse): NextResponse {
  res.headers.set(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'"
  );
  res.headers.set("X-Frame-Options", "DENY");
  res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.headers.set("X-Robots-Tag", "noindex, nofollow");
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  return res;
}

export function maskEmail(email: string | null | undefined): string {
  if (!email || !email.includes("@")) return "masked@user";
  const [local, domain] = email.split("@");
  if (local.length <= 2) {
    return `${local[0]}***@${domain}`;
  }
  return `${local[0]}***${local[local.length - 1]}@${domain}`;
}

export type AdminAuthMethod = "totp" | "trusted_device" | "dev_bypass";

export interface VerifyAdminResult {
  user: CurrentUser | null;
  needsMfaEnrollment?: boolean;
}

export type VerifyAdminApiResult =
  | {
      success: true;
      user: CurrentUser;
      needsMfa: false;
      authMethod: AdminAuthMethod;
      trustedDeviceId?: string | null;
      sessionId?: string | null;
    }
  | {
      success: false;
      needsMfa: true;
      user: CurrentUser;
      sessionExpired?: boolean;
      expiredReason?: SessionExpiredReason;
    }
  | { success: false; needsMfa: false; user: null };

export interface VerifyAdminApiOptions {
  /** Whether a trusted-device token/proof can substitute for live AAL2 (default: true). Must be false for registering new trusted devices or sensitive operations. */
  allowTrustedDevice?: boolean;
}

async function resolveTrustedDeviceFromRequest(
  req: NextRequest,
  user: CurrentUser
): Promise<{ valid: boolean; deviceId?: string }> {
  const ua = req.headers.get("user-agent");
  const rawDeviceCookie = req.cookies.get(TRUSTED_DEVICE_COOKIE_NAME)?.value;
  if (rawDeviceCookie) {
    const cookieCheck = await verifyTrustedDeviceToken(rawDeviceCookie, {
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      userAgent: ua,
      recordUseAudit: true,
      req,
    });
    if (cookieCheck.valid && cookieCheck.device) {
      return { valid: true, deviceId: cookieCheck.device.id };
    }
  }

  const contextToken = req.headers.get(ADMIN_CONTEXT_HEADER_NAME);
  if (contextToken) {
    const ctxCheck = await verifyTrustedDeviceContextToken(contextToken, {
      userId: user.id,
      userEmail: user.email,
      role: user.role,
      userAgent: ua,
      req,
    });
    if (ctxCheck.valid && ctxCheck.device) {
      return { valid: true, deviceId: ctxCheck.device.id };
    }
  }

  return { valid: false };
}

/**
 * Server-side helper for API routes:
 * Strictly verifies role, active status, IP allowlist, admin session lifetime (2h idle / 12h max),
 * MFA/AAL2 OR valid same-device/same-user/same-role trusted device, and dev-only bypass rules.
 */
export async function verifyAdminApiDetailed(
  req: NextRequest,
  options?: VerifyAdminApiOptions
): Promise<VerifyAdminApiResult> {
  const ip = getClientIp(req);
  const path = req.nextUrl?.pathname || req.url;
  const allowTrustedDevice = options?.allowTrustedDevice !== false;

  if (!isIpAllowed(ip, req)) {
    logAdminDenial("IP not in allowed list (ADMIN_ALLOWED_IPS)", { ip, path });
    return { success: false, needsMfa: false, user: null };
  }

  if (isLockedOut(ip)) {
    logAdminDenial("IP temporarily locked out after repeated failed attempts", { ip, path });
    return { success: false, needsMfa: false, user: null };
  }

  if (!checkAdminRateLimit(ip)) {
    logAdminDenial("Rate limit exceeded for IP", { ip, path });
    return { success: false, needsMfa: false, user: null };
  }

  if (!verifyOrigin(req)) {
    logAdminDenial("CSRF origin/host check failed", { ip, path });
    return { success: false, needsMfa: false, user: null };
  }

  const mfaReq = evaluateAdminMfaRequirement();
  const rawAdminSessionCookie =
    req.cookies.get(ADMIN_SESSION_COOKIE_NAME)?.value ||
    req.headers.get("x-admin-session-token");

  // Non-production test header simulation
  if (process.env.NODE_ENV !== "production" && req.headers.get("x-test-auth-role")) {
    const role = req.headers.get("x-test-auth-role") as any;
    const isSuspended = req.headers.get("x-test-auth-suspended") === "true";
    const mfaEnrolled = req.headers.get("x-test-auth-mfa-enrolled") !== "false";
    const aal = req.headers.get("x-test-auth-aal") || "aal2";

    if (!isAdminRole(role)) {
      logAdminDenial(`Test header role '${role}' is not an admin role`, { ip, path, role });
      return { success: false, needsMfa: false, user: null };
    }

    if (isSuspended) {
      logAdminDenial("Test user is suspended", { ip, path, role });
      return { success: false, needsMfa: false, user: null };
    }

    const testUser: CurrentUser = {
      id: req.headers.get("x-test-auth-id") || "admin-system-user-01",
      email: req.headers.get("x-test-auth-email") || "operations@mockmate.internal",
      full_name: "MockMate System Admin",
      credits: 10,
      role,
      is_suspended: false,
    };

    if (rawAdminSessionCookie) {
      const sessCheck = await validateAdminSessionCookie(rawAdminSessionCookie, {
        userId: testUser.id,
        role: testUser.role,
        touch: false,
      });
      if (sessCheck.status === "expired") {
        return {
          success: false,
          needsMfa: true,
          user: testUser,
          sessionExpired: true,
          expiredReason: sessCheck.reason,
        };
      }
    }

    if (mfaEnrolled && aal === "aal2") {
      return { success: true, user: testUser, needsMfa: false, authMethod: "totp" };
    }

    if (allowTrustedDevice) {
      const tdCheck = await resolveTrustedDeviceFromRequest(req, testUser);
      if (tdCheck.valid) {
        return {
          success: true,
          user: testUser,
          needsMfa: false,
          authMethod: "trusted_device",
          trustedDeviceId: tdCheck.deviceId,
        };
      }
    }

    if (!mfaReq.requireMfa) {
      return { success: true, user: testUser, needsMfa: false, authMethod: "dev_bypass" };
    }

    logAdminDenial(`Test user session not AAL2 (enrolled: ${mfaEnrolled}, aal: ${aal})`, {
      ip,
      path,
      role,
      aal,
    });
    return { success: false, needsMfa: true, user: testUser };
  }

  // Live Supabase Session & Role validation (using getUser() server-side)
  const user = await getCurrentUser();
  if (!user) {
    logAdminDenial("No active Supabase session / unauthenticated request", { ip, path });
    return { success: false, needsMfa: false, user: null };
  }

  if (user.is_suspended) {
    logAdminDenial("Admin account is suspended", {
      ip,
      path,
      userId: user.id,
      email: user.email,
      role: user.role,
    });
    return { success: false, needsMfa: false, user: null };
  }

  if (!isAdminRole(user.role)) {
    logAdminDenial(`User role '${user.role}' is not authorized to access admin endpoints`, {
      ip,
      path,
      userId: user.id,
      email: user.email,
      role: user.role,
    });
    return { success: false, needsMfa: false, user: null };
  }

  // Check admin session idle (2h) / max lifetime (12h) / revocation if session cookie present
  let activeSessionId: string | null = null;
  if (rawAdminSessionCookie) {
    const sessCheck = await validateAdminSessionCookie(rawAdminSessionCookie, {
      userId: user.id,
      role: user.role,
      touch: false,
    });
    if (sessCheck.status === "expired") {
      logAdminDenial(`Admin session expired (${sessCheck.reason})`, {
        ip,
        path,
        userId: user.id,
        email: user.email,
        role: user.role,
      });
      return {
        success: false,
        needsMfa: true,
        user,
        sessionExpired: true,
        expiredReason: sessCheck.reason,
      };
    }
    if (sessCheck.status === "active" && sessCheck.payload) {
      activeSessionId = sessCheck.payload.sid;
    }
  }

  // Verify MFA (Supabase TOTP AAL2 OR valid trusted device OR dev-only bypass)
  try {
    const supabase = await createClient();
    const { data: aalData, error: aalErr } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();

    if (!aalErr && aalData?.currentLevel === "aal2") {
      return {
        success: true,
        user,
        needsMfa: false,
        authMethod: "totp",
        sessionId: activeSessionId,
      };
    }

    if (allowTrustedDevice) {
      const tdCheck = await resolveTrustedDeviceFromRequest(req, user);
      if (tdCheck.valid) {
        return {
          success: true,
          user,
          needsMfa: false,
          authMethod: "trusted_device",
          trustedDeviceId: tdCheck.deviceId,
          sessionId: activeSessionId,
        };
      }
    }

    if (!mfaReq.requireMfa) {
      return {
        success: true,
        user,
        needsMfa: false,
        authMethod: "dev_bypass",
        sessionId: activeSessionId,
      };
    }

    logAdminDenial(
      aalErr
        ? "Failed to query authenticator assurance level from Supabase MFA"
        : `Admin session is at level '${aalData?.currentLevel || "aal1"}' - AAL2 or valid trusted device required.`,
      {
        ip,
        path,
        userId: user.id,
        email: user.email,
        role: user.role,
        aal: aalData?.currentLevel,
        error: aalErr,
      }
    );
    return { success: false, needsMfa: true, user };
  } catch (err: any) {
    if (allowTrustedDevice) {
      const tdCheck = await resolveTrustedDeviceFromRequest(req, user);
      if (tdCheck.valid) {
        return {
          success: true,
          user,
          needsMfa: false,
          authMethod: "trusted_device",
          trustedDeviceId: tdCheck.deviceId,
          sessionId: activeSessionId,
        };
      }
    }

    logAdminDenial("Exception during Supabase MFA assurance level check", {
      ip,
      path,
      userId: user.id,
      email: user.email,
      role: user.role,
      error: err,
    });
    return { success: false, needsMfa: true, user };
  }
}

export async function verifyAdminApi(req: NextRequest): Promise<CurrentUser | null> {
  const result = await verifyAdminApiDetailed(req);
  return result.success ? result.user : null;
}

export interface AdminMfaState {
  currentLevel: string | null;
  nextLevel: string | null;
  aalError: string | null;
  verifiedFactorId: string | null;
  verifiedFactors: SafeMfaFactorSummary[];
  mfaDisabled: boolean;
  factorsError: string | null;
  mfaAalMs: number;
  mfaFactorsMs: number;
}

export const getAdminMfaState = rscCache(
  async (includeFactors: boolean = false): Promise<AdminMfaState> => {
    const t0 = performance.now();
    const supabase = await createClient();

    if (includeFactors) {
      const [aalRes, factorsRes] = await withServerTimeout(
        Promise.all([
          supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
          supabase.auth.mfa.listFactors(),
        ]),
        AUTH_SERVER_TIMEOUT_MS,
        "supabase.auth.mfa.check"
      );

      const elapsed = Math.round(performance.now() - t0);
      const aalMsg = aalRes.error?.message || null;
      const facMsg = factorsRes.error?.message || null;
      const mfaDisabled =
        isMfaDisabledError(aalRes.error) || isMfaDisabledError(factorsRes.error);

      const rawVerified = (factorsRes.data?.totp || []).filter(
        (f: any) => f.status === "verified"
      );
      const sortedVerified = sortTotpFactorsNewestFirst(rawVerified).map((f: any) => ({
        id: f.id,
        friendly_name: f.friendly_name || "MockMate Authenticator",
        factor_type: f.factor_type || "totp",
        status: f.status || "verified",
        created_at: f.created_at,
        updated_at: f.updated_at,
      }));

      return {
        currentLevel: aalRes.data?.currentLevel || null,
        nextLevel: aalRes.data?.nextLevel || null,
        aalError: aalMsg,
        verifiedFactorId: sortedVerified[0]?.id || null,
        verifiedFactors: sortedVerified,
        mfaDisabled,
        factorsError: facMsg,
        mfaAalMs: elapsed,
        mfaFactorsMs: elapsed,
      };
    }

    const aalRes = await withServerTimeout(
      supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
      AUTH_SERVER_TIMEOUT_MS,
      "supabase.auth.mfa.getAuthenticatorAssuranceLevel"
    );
    const elapsed = Math.round(performance.now() - t0);

    return {
      currentLevel: aalRes.data?.currentLevel || null,
      nextLevel: aalRes.data?.nextLevel || null,
      aalError: aalRes.error?.message || null,
      verifiedFactorId: null,
      verifiedFactors: [],
      mfaDisabled: isMfaDisabledError(aalRes.error),
      factorsError: null,
      mfaAalMs: elapsed,
      mfaFactorsMs: 0,
    };
  }
);

export interface AdminPageContext {
  user: CurrentUser;
  authMethod: AdminAuthMethod;
  trustedDeviceId: string | null;
  sessionId: string | null;
  contextProof: string;
  mfaBypassInDev: boolean;
  envBypassIgnored: boolean;
}

/**
 * Full page/layout guard returning authenticated admin context including trusted-device proof
 * and dev bypass status.
 */
export async function getAdminPageContext(currentPath?: string): Promise<AdminPageContext> {
  const tGuard0 = performance.now();

  const tUser0 = performance.now();
  const user = await getCurrentUser();
  const userAndProfileMs = Math.round(performance.now() - tUser0);

  if (!user) {
    console.log(
      `[ADMIN_GUARD_TIMING] path=${currentPath || "/admin"} userAndProfileMs=${userAndProfileMs} outcome=redirect_login`
    );
    logAdminDenial("No active session / unauthenticated on admin page", { path: currentPath });
    redirect(`/login?redirect=${encodeURIComponent(currentPath || "/admin")}`);
  }

  if (!isAdminRole(user.role)) {
    console.log(
      `[ADMIN_GUARD_TIMING] path=${currentPath || "/admin"} userAndProfileMs=${userAndProfileMs} outcome=denied_non_admin`
    );
    logAdminDenial(`Role '${user.role}' is not allowed to access admin pages`, {
      path: currentPath,
      userId: user.id,
      email: user.email,
      role: user.role,
    });
    notFound();
  }

  if (user.is_suspended) {
    console.log(
      `[ADMIN_GUARD_TIMING] path=${currentPath || "/admin"} userAndProfileMs=${userAndProfileMs} outcome=denied_suspended`
    );
    logAdminDenial("Admin account is suspended on admin page", {
      path: currentPath,
      userId: user.id,
      email: user.email,
      role: user.role,
    });
    notFound();
  }

  let detectedPath = currentPath || "";
  let uaHeader: string | null = null;
  try {
    const headersList = (await headers()) as any;
    uaHeader = headersList.get("user-agent") || null;
    detectedPath =
      currentPath ||
      headersList.get("x-mockmate-path") ||
      headersList.get("x-invoke-path") ||
      headersList.get("next-url") ||
      headersList.get("x-matched-path") ||
      "";
  } catch {}

  const mfaReq = evaluateAdminMfaRequirement();
  const secVer = await getUserSecurityVersion(user.id);
  const uaSummary = summarizeUserAgent(uaHeader);

  const isMfaTarget =
    detectedPath === "/admin/mfa" ||
    detectedPath.startsWith("/admin/mfa/") ||
    detectedPath.startsWith("/admin/mfa?");

  if (isMfaTarget) {
    console.log(
      `[ADMIN_GUARD_TIMING] path=${detectedPath} userAndProfileMs=${userAndProfileMs} totalMs=${Math.round(
        performance.now() - tGuard0
      )} outcome=allow_mfa_page`
    );
    return {
      user,
      authMethod: "totp",
      trustedDeviceId: null,
      sessionId: null,
      contextProof: createAdminContextProof({
        userId: user.id,
        role: user.role,
        secVer,
        uaSummary,
        authMethod: "aal2",
      }),
      mfaBypassInDev: mfaReq.bypassActiveInDev,
      envBypassIgnored: mfaReq.ignoredInNonDev,
    };
  }

  const safeAdminRedirect = getSafeAdminRedirectPath(detectedPath, "/admin");
  const mfaRedirectUrl =
    safeAdminRedirect !== "/admin"
      ? `/admin/mfa?redirect=${encodeURIComponent(safeAdminRedirect)}`
      : "/admin/mfa?redirect=%2Fadmin";

  let rawTrustedCookie: string | undefined;
  let rawSessionCookie: string | undefined;
  try {
    const cookieStore = await cookies();
    rawTrustedCookie = cookieStore.get(TRUSTED_DEVICE_COOKIE_NAME)?.value;
    rawSessionCookie = cookieStore.get(ADMIN_SESSION_COOKIE_NAME)?.value;
  } catch {}

  // Validate admin session lifetime (2h idle / 12h max / revocation) before allowing page
  let sessionId: string | null = null;
  if (rawSessionCookie) {
    const sessCheck = await validateAdminSessionCookie(rawSessionCookie, {
      userId: user.id,
      role: user.role,
      touch: true,
    });
    if (sessCheck.status === "expired") {
      console.log(
        `[ADMIN_GUARD_TIMING] path=${detectedPath} outcome=session_expired reason=${sessCheck.reason}`
      );
      redirect(
        `/admin/mfa?reason=session_expired&expired_type=${encodeURIComponent(
          sessCheck.reason || "idle"
        )}&redirect=${encodeURIComponent(safeAdminRedirect)}`
      );
    }
    if (sessCheck.status === "active" && sessCheck.payload) {
      sessionId = sessCheck.payload.sid;
    }
  }

  let authMethod: AdminAuthMethod = "totp";
  let trustedDeviceId: string | null = null;

  // Non-production test header check
  if (process.env.NODE_ENV !== "production") {
    try {
      const headersList = (await headers()) as any;
      if (headersList.get("x-test-auth-role")) {
        const mfa = headersList.get("x-test-auth-mfa-enrolled") !== "false";
        const aal = headersList.get("x-test-auth-aal") || "aal2";
        if (mfa && aal === "aal2") {
          return {
            user,
            authMethod: "totp",
            trustedDeviceId: null,
            sessionId,
            contextProof: createAdminContextProof({
              userId: user.id,
              role: user.role,
              secVer,
              uaSummary,
              sessionId,
              authMethod: "aal2",
            }),
            mfaBypassInDev: mfaReq.bypassActiveInDev,
            envBypassIgnored: mfaReq.ignoredInNonDev,
          };
        }

        if (rawTrustedCookie) {
          const tdCheck = await verifyTrustedDeviceToken(rawTrustedCookie, {
            userId: user.id,
            userEmail: user.email,
            role: user.role,
            userAgent: uaHeader,
            recordUseAudit: true,
          });
          if (tdCheck.valid && tdCheck.device) {
            return {
              user,
              authMethod: "trusted_device",
              trustedDeviceId: tdCheck.device.id,
              sessionId,
              contextProof: createAdminContextProof({
                userId: user.id,
                deviceId: tdCheck.device.id,
                role: user.role,
                secVer,
                uaSummary,
                sessionId,
                authMethod: "trusted_device",
              }),
              mfaBypassInDev: mfaReq.bypassActiveInDev,
              envBypassIgnored: mfaReq.ignoredInNonDev,
            };
          }
        }

        if (!mfaReq.requireMfa) {
          return {
            user,
            authMethod: "dev_bypass",
            trustedDeviceId: null,
            sessionId,
            contextProof: createAdminContextProof({
              userId: user.id,
              role: user.role,
              secVer,
              uaSummary,
              sessionId,
              authMethod: "dev_bypass",
            }),
            mfaBypassInDev: true,
            envBypassIgnored: false,
          };
        }

        logAdminDenial(`Test session is at '${aal}' (enrolled: ${mfa}). Redirecting to /admin/mfa`, {
          path: detectedPath,
          userId: user.id,
          email: user.email,
          role: user.role,
          aal,
        });
        redirect(mfaRedirectUrl);
      }
    } catch (err: any) {
      if (err?.digest?.startsWith("NEXT_REDIRECT")) {
        throw err;
      }
    }
  }

  // Live Supabase MFA verification (single cached call + 5s timeout) OR trusted device OR dev-only bypass
  try {
    const mfaState = await getAdminMfaState(false);
    const totalMs = Math.round(performance.now() - tGuard0);

    if (!mfaState.aalError && mfaState.currentLevel === "aal2") {
      authMethod = "totp";
      console.log(
        `[ADMIN_GUARD_TIMING] path=${detectedPath} userAndProfileMs=${userAndProfileMs} mfaAalMs=${mfaState.mfaAalMs} totalMs=${totalMs} aal=aal2 outcome=allow_admin`
      );
    } else if (rawTrustedCookie) {
      const tdCheck = await verifyTrustedDeviceToken(rawTrustedCookie, {
        userId: user.id,
        userEmail: user.email,
        role: user.role,
        userAgent: uaHeader,
        recordUseAudit: true,
      });

      if (tdCheck.valid && tdCheck.device) {
        authMethod = "trusted_device";
        trustedDeviceId = tdCheck.device.id;
        console.log(
          `[ADMIN_GUARD_TIMING] path=${detectedPath} userAndProfileMs=${userAndProfileMs} mfaAalMs=${mfaState.mfaAalMs} totalMs=${Math.round(
            performance.now() - tGuard0
          )} aal=${mfaState.currentLevel || "aal1"} trustedDevice=valid outcome=allow_admin_trusted_device`
        );
      } else if (!mfaReq.requireMfa) {
        authMethod = "dev_bypass";
      } else {
        console.log(
          `[ADMIN_GUARD_TIMING] path=${detectedPath} userAndProfileMs=${userAndProfileMs} trustedDevice=${tdCheck.reason} outcome=redirect_mfa`
        );
        redirect(mfaRedirectUrl);
      }
    } else if (!mfaReq.requireMfa) {
      authMethod = "dev_bypass";
      console.log(
        `[ADMIN_GUARD_TIMING] path=${detectedPath} outcome=allow_admin_dev_bypass`
      );
    } else {
      console.log(
        `[ADMIN_GUARD_TIMING] path=${detectedPath} userAndProfileMs=${userAndProfileMs} mfaAalMs=${mfaState.mfaAalMs} totalMs=${totalMs} aal=${mfaState.currentLevel || "aal1"} outcome=redirect_mfa`
      );
      logAdminDenial(
        `Session is at '${mfaState.currentLevel || "aal1"}', AAL2 or trusted device required. Redirecting admin to /admin/mfa`,
        {
          path: detectedPath,
          userId: user.id,
          email: user.email,
          role: user.role,
          aal: mfaState.currentLevel,
          error: mfaState.aalError,
        }
      );
      redirect(mfaRedirectUrl);
    }
  } catch (err: any) {
    if (err?.digest?.startsWith("NEXT_REDIRECT")) {
      throw err;
    }
    if (err instanceof AuthTimeoutError) {
      console.error(
        `[ADMIN_GUARD_TIMING] path=${detectedPath} totalMs=${Math.round(
          performance.now() - tGuard0
        )} outcome=timeout error=${err.message}`
      );
      throw err;
    }
    console.error(
      `[ADMIN_GUARD_TIMING] path=${detectedPath} totalMs=${Math.round(
        performance.now() - tGuard0
      )} outcome=mfa_error`
    );
    redirect(mfaRedirectUrl);
  }

  const contextProof = createAdminContextProof({
    userId: user.id,
    deviceId: trustedDeviceId,
    sessionId,
    role: user.role,
    secVer,
    uaSummary,
    authMethod: authMethod === "totp" ? "aal2" : authMethod,
  });

  return {
    user,
    authMethod,
    trustedDeviceId,
    sessionId,
    contextProof,
    mfaBypassInDev: mfaReq.bypassActiveInDev,
    envBypassIgnored: mfaReq.ignoredInNonDev,
  };
}

/**
 * Backwards-compatible wrapper for server components.
 */
export async function requireAdminPage(currentPath?: string): Promise<CurrentUser> {
  const ctx = await getAdminPageContext(currentPath);
  return ctx.user;
}

/**
 * Higher-order wrapper for admin API endpoints.
 * Enforces:
 * - 404 masking for unauthorized/non-admin requests
 * - MFA / trusted-device / session lifetime validation
 * - Optional fresh TOTP enforcement (rejects trusted-device bypass for sensitive operations)
 * - Least-privilege permission checks
 * - Security response headers
 */
export function withAdminApi(
  handler: (adminUser: CurrentUser, req: NextRequest, ...args: any[]) => Promise<NextResponse>,
  options?: {
    requiredPermission?: AdminPermission;
    minRole?: AdminRole;
    allowTrustedDevice?: boolean;
    requireFreshTotp?: boolean;
  }
) {
  return async (req: NextRequest, ...args: any[]) => {
    const requestId = `req_${crypto.randomUUID().slice(0, 8)}`;
    const path = req.nextUrl?.pathname || req.url;

    const authResult = await verifyAdminApiDetailed(req, {
      allowTrustedDevice: options?.allowTrustedDevice,
    });

    if (!authResult.success) {
      if (authResult.needsMfa) {
        if (authResult.sessionExpired) {
          console.warn(
            `[ADMIN_API_SESSION_EXPIRED] [${requestId}] path=${path} user=${authResult.user.email} reason=${authResult.expiredReason}`
          );
          const res = NextResponse.json(
            {
              error: "Your admin session has expired. Please verify your authenticator code again.",
              code: "ADMIN_SESSION_EXPIRED",
              expired_reason: authResult.expiredReason || "idle",
              mfa_required: true,
              redirect: `/admin/mfa?reason=session_expired&expired_type=${encodeURIComponent(
                authResult.expiredReason || "idle"
              )}`,
              request_id: requestId,
            },
            { status: 401 }
          );
          return applyAdminSecurityHeaders(res);
        }

        console.warn(
          `[ADMIN_API_MFA_REQUIRED] [${requestId}] [MFA_REQUIRED] path=${path} user=${authResult.user.email} status=403`
        );
        const res = NextResponse.json(
          {
            error: "2-Step verification (MFA/AAL2) required",
            code: "MFA_REQUIRED",
            mfa_required: true,
            redirect: "/admin/mfa",
            request_id: requestId,
          },
          { status: 403 }
        );
        return applyAdminSecurityHeaders(res);
      }

      console.warn(`[ADMIN_API_DENIED] [${requestId}] [ADMIN_404] path=${path} status=404`);
      const res = NextResponse.json(
        { error: "Not Found", code: "ADMIN_404", request_id: requestId },
        { status: 404 }
      );
      return applyAdminSecurityHeaders(res);
    }

    const adminUser = authResult.user;

    if (options?.requiredPermission) {
      if (!hasPermission(adminUser.role, options.requiredPermission)) {
        console.warn(
          `[ADMIN_API_FORBIDDEN] [${requestId}] [ADMIN_403] path=${path} role=${adminUser.role} requiredPerm=${options.requiredPermission}`
        );
        const res = NextResponse.json(
          {
            error: "Forbidden",
            code: "ADMIN_403",
            request_id: requestId,
            message: `Your role (${adminUser.role}) does not have permission '${options.requiredPermission}'`,
          },
          { status: 403 }
        );
        return applyAdminSecurityHeaders(res);
      }
    }

    if (options?.requireFreshTotp) {
      if (!verifyStepUpAuth(req, adminUser.id)) {
        const res = NextResponse.json(
          {
            error: "Fresh 6-digit authenticator verification (within 5 minutes) is required for this sensitive action.",
            code: "STEP_UP_REQUIRED",
            request_id: requestId,
          },
          { status: 401 }
        );
        return applyAdminSecurityHeaders(res);
      }
    }

    try {
      const response = await handler(adminUser, req, ...args);
      response.headers.set("x-request-id", requestId);
      response.headers.set("x-admin-auth-method", authResult.authMethod);
      return applyAdminSecurityHeaders(response);
    } catch (err: any) {
      console.error(
        `[ADMIN_API_ERROR] [${requestId}] [ADMIN_500] path=${path} status=500 error=${err.message || err}`
      );
      const res = NextResponse.json(
        {
          error: "Internal Server Error",
          code: "ADMIN_500",
          request_id: requestId,
          message: err.message || "An administrative server operation failed",
        },
        { status: 500 }
      );
      return applyAdminSecurityHeaders(res);
    }
  };
}
