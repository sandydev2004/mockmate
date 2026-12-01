import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { createClient as createStatelessSupabaseClient } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { isAdminRole } from "@/lib/admin-permissions";
import {
  applyAdminSecurityHeaders,
  clearFailures,
  isLockedOut,
  logAdminDenial,
  recordFailure,
} from "@/lib/admin-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { logAdminAction } from "@/lib/audit";
import {
  TRUSTED_DEVICE_COOKIE_NAME,
  bumpUserSecurityVersion,
  revokeAllTrustedDevicesForUser,
} from "@/lib/admin-trusted-device";
import {
  ADMIN_SESSION_COOKIE_NAME,
  revokeAllAdminSessionsForUser,
} from "@/lib/admin-sessions";
import { z } from "zod";

export const dynamic = "force-dynamic";

function getClientIp(req: NextRequest): string {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "127.0.0.1"
  );
}

function timingSafeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getRecoveryKeyConfigured(): boolean {
  return Boolean(process.env.ADMIN_RECOVERY_KEY && process.env.ADMIN_RECOVERY_KEY.trim().length >= 8);
}

/**
 * GET /api/admin/auth/mfa-recovery
 * Returns non-secret recovery capability & factor summary for the currently authenticated admin.
 * Strictly requires an active authenticated session + admin role (does NOT require AAL2, never grants AAL2).
 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user || !isAdminRole(user.role) || user.is_suspended) {
    return applyAdminSecurityHeaders(
      NextResponse.json({ error: "Not Found", code: "ADMIN_404" }, { status: 404 })
    );
  }

  let factors: Array<{
    idSuffix: string;
    friendly_name: string;
    factor_type: string;
    status: string;
    created_at?: string;
  }> = [];

  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (supabaseUrl && serviceKey && !supabaseUrl.includes("mockmate-demo")) {
      const adminClient = createAdminClient();
      const { data } = await adminClient.auth.admin.mfa.listFactors({ userId: user.id });
      factors = (data?.factors || []).map((f: any) => ({
        idSuffix: String(f.id || "").slice(-6),
        friendly_name: f.friendly_name || "MockMate Authenticator",
        factor_type: f.factor_type || "totp",
        status: f.status || "unknown",
        created_at: f.created_at,
      }));
    }
  } catch {
    // Non-fatal; return empty list cleanly
  }

  return applyAdminSecurityHeaders(
    NextResponse.json({
      hasRecoveryKeyConfigured: getRecoveryKeyConfigured(),
      factors,
      email: user.email,
    })
  );
}

const recoverySchema = z.object({
  verificationMethod: z.enum(["password", "recovery_key"]),
  credential: z.string().min(1, "Verification credential is required"),
  confirmPhrase: z.string(),
  acknowledgeRemoval: z.literal(true, {
    message: "You must explicitly confirm removing existing MFA factors before proceeding.",
  }),
});

/**
 * POST /api/admin/auth/mfa-recovery
 * Safe identity-verified MFA factor reset for locked-out admins:
 * 1. Requires active authenticated admin session (never callable anonymously).
 * 2. Requires explicit confirmation phrase ("RESET MFA" / "RESET_MFA") + checkbox acknowledgement.
 * 3. Verifies admin identity via Supabase signInWithPassword OR server-only ADMIN_RECOVERY_KEY.
 * 4. Removes existing MFA factors server-side via service_role (never exposed to client).
 * 5. Revokes trusted devices & sessions, records tamper-proof audit entry, NEVER grants AAL2.
 */
export async function POST(req: NextRequest) {
  const ip = getClientIp(req);

  if (isLockedOut(`mfa_recovery_${ip}`)) {
    logAdminDenial("Rate limit lockout triggered on MFA recovery", { ip, path: "/api/admin/auth/mfa-recovery" });
    return applyAdminSecurityHeaders(
      NextResponse.json(
        { error: "Too many failed recovery attempts. Please wait 15 minutes before retrying." },
        { status: 429 }
      )
    );
  }

  const user = await getCurrentUser();
  if (!user || !isAdminRole(user.role) || user.is_suspended) {
    return applyAdminSecurityHeaders(
      NextResponse.json({ error: "Not Found", code: "ADMIN_404" }, { status: 404 })
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = recoverySchema.safeParse(body);

  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message || "Invalid recovery request.";
    return applyAdminSecurityHeaders(
      NextResponse.json({ error: firstIssue }, { status: 400 })
    );
  }

  const { verificationMethod, credential, confirmPhrase } = parsed.data;
  const normalizedConfirm = confirmPhrase.trim().toUpperCase().replace(/\s+/g, "_");
  if (normalizedConfirm !== "RESET_MFA") {
    return applyAdminSecurityHeaders(
      NextResponse.json(
        { error: 'Please type "RESET MFA" cleanly to confirm factor removal.' },
        { status: 400 }
      )
    );
  }

  // Identity verification (strictly server-side)
  let identityVerified = false;
  const isTestMode =
    process.env.NODE_ENV !== "production" && Boolean(req.headers.get("x-test-auth-role"));

  if (verificationMethod === "recovery_key") {
    const serverKey = process.env.ADMIN_RECOVERY_KEY?.trim();
    if (!serverKey) {
      return applyAdminSecurityHeaders(
        NextResponse.json(
          {
            error:
              "ADMIN_RECOVERY_KEY is not configured in server environment variables. Verify with your account password or reset factors in Supabase Dashboard → Authentication → Users.",
          },
          { status: 400 }
        )
      );
    }
    identityVerified = timingSafeCompare(credential.trim(), serverKey);
  } else {
    // Password verification using stateless anon client (never modifies cookies or skips MFA)
    if (isTestMode) {
      identityVerified = credential === "valid-test-password";
    } else {
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      if (!supabaseUrl || !anonKey || supabaseUrl.includes("mockmate-demo")) {
        return applyAdminSecurityHeaders(
          NextResponse.json({ error: "Supabase Auth is not configured." }, { status: 503 })
        );
      }

      const statelessClient = createStatelessSupabaseClient(supabaseUrl, anonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data: signInData, error: signInErr } = await statelessClient.auth.signInWithPassword({
        email: user.email,
        password: credential,
      });
      identityVerified = Boolean(!signInErr && signInData?.user?.id === user.id);
    }
  }

  if (!identityVerified) {
    recordFailure(`mfa_recovery_${ip}`);
    await logAdminAction({
      adminId: user.id,
      adminEmail: user.email,
      action: "admin.mfa.recovery_failed",
      targetType: "admin_mfa",
      targetId: user.id,
      details: { verificationMethod, reason: "invalid_identity_credential" },
      req,
    });
    return applyAdminSecurityHeaders(
      NextResponse.json(
        {
          error:
            verificationMethod === "password"
              ? "Incorrect account password. Identity verification failed."
              : "Invalid recovery key. Identity verification failed.",
        },
        { status: 401 }
      )
    );
  }

  clearFailures(`mfa_recovery_${ip}`);

  // Remove existing MFA factors server-side via service_role (without granting AAL2!)
  let removedFactorCount = 0;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!isTestMode && supabaseUrl && serviceKey && !supabaseUrl.includes("mockmate-demo")) {
    try {
      const adminClient = createAdminClient();
      const { data: listData, error: listErr } = await adminClient.auth.admin.mfa.listFactors({
        userId: user.id,
      });

      if (listErr) {
        return applyAdminSecurityHeaders(
          NextResponse.json(
            { error: `Failed to list enrolled MFA factors: ${listErr.message}` },
            { status: 500 }
          )
        );
      }

      const factors = listData?.factors || [];
      for (const factor of factors) {
        const { error: delErr } = await adminClient.auth.admin.mfa.deleteFactor({
          userId: user.id,
          id: factor.id,
        });
        if (delErr) {
          return applyAdminSecurityHeaders(
            NextResponse.json(
              { error: `Failed to remove old factor: ${delErr.message}` },
              { status: 500 }
            )
          );
        }
        removedFactorCount += 1;
      }
    } catch (err: any) {
      return applyAdminSecurityHeaders(
        NextResponse.json(
          { error: err?.message || "Server error resetting MFA factors." },
          { status: 500 }
        )
      );
    }
  }

  // Revoke trusted devices & admin sessions so new TOTP verification is strictly required
  await Promise.all([
    bumpUserSecurityVersion(user.id),
    revokeAllTrustedDevicesForUser(user.id, "mfa_recovery_reset", {
      id: user.id,
      email: user.email,
      req,
    }),
    revokeAllAdminSessionsForUser(user.id, "mfa_recovery_reset", {
      id: user.id,
      email: user.email,
      req,
    }),
  ]);

  await logAdminAction({
    adminId: user.id,
    adminEmail: user.email,
    action: "admin.mfa.recovery_reset",
    targetType: "admin_mfa",
    targetId: user.id,
    details: {
      verificationMethod,
      removedFactorCount,
      aalGranted: false,
    },
    req,
  });

  const res = NextResponse.json({
    success: true,
    removedFactorCount,
    nextStep: "enroll_required",
    message:
      "Existing MFA factors removed after identity verification. Scan the new QR code and verify a 6-digit code to activate 2-step login.",
  });

  // Never keep stale session / trusted device / step-up cookies after MFA reset
  res.cookies.set(TRUSTED_DEVICE_COOKIE_NAME, "", { path: "/admin", maxAge: 0 });
  res.cookies.set(ADMIN_SESSION_COOKIE_NAME, "", { path: "/admin", maxAge: 0 });
  res.cookies.set("admin_step_up", "", { path: "/", maxAge: 0 });

  return applyAdminSecurityHeaders(res);
}
