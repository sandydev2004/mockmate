import { NextRequest, NextResponse } from "next/server";
import { withAdminApi } from "@/lib/admin-auth";
import {
  ADMIN_SESSION_COOKIE_NAME,
  AdminSessionAuthMethod,
  createAdminSession,
  revokeAdminSessionById,
  validateAdminSessionCookie,
} from "@/lib/admin-sessions";
import { ADMIN_CONFIG, getAdminSessionLimits } from "@/lib/admin-config";
import { createStepUpToken } from "@/lib/step-up";

export const dynamic = "force-dynamic";

function getClientIp(req: NextRequest): string | null {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    null
  );
}

/**
 * Starts or refreshes an admin session cookie (idle timeout 2h, max 12h, path=/admin).
 * Note: Mounted under /api/admin/auth/session, while also honoring `admin_session` cookie
 * when called from /admin or returning session tokens cleanly.
 */
export const POST = withAdminApi(async (adminUser, req: NextRequest) => {
  const body = await req.json().catch(() => ({}));
  const action = body?.action === "start" ? "start" : "touch";
  const authMethodHeader = req.headers.get("x-admin-auth-method") as AdminSessionAuthMethod | null;
  const requestedMethod: AdminSessionAuthMethod =
    body?.authMethod === "totp" || body?.authMethod === "trusted_device" || body?.authMethod === "dev_bypass"
      ? body.authMethod
      : authMethodHeader || "totp";

  const { maxLifetimeMs } = getAdminSessionLimits();
  const maxAgeSeconds = Math.ceil(maxLifetimeMs / 1000);

  if (action === "touch") {
    const rawCookie = req.cookies.get(ADMIN_SESSION_COOKIE_NAME)?.value;
    if (rawCookie) {
      const check = await validateAdminSessionCookie(rawCookie, {
        userId: adminUser.id,
        role: adminUser.role,
        touch: true,
      });

      if (check.status === "active" && check.refreshedCookieValue) {
        const res = NextResponse.json({
          success: true,
          status: "refreshed",
          sessionId: check.payload?.sid,
        });
        res.cookies.set(ADMIN_SESSION_COOKIE_NAME, check.refreshedCookieValue, {
          httpOnly: true,
          secure: process.env.NODE_ENV === "production",
          sameSite: "strict",
          path: "/admin",
          maxAge: maxAgeSeconds,
        });
        return res;
      }

      if (check.status === "expired") {
        return NextResponse.json(
          {
            error: "Admin session expired. Please verify again.",
            code: "ADMIN_SESSION_EXPIRED",
            expired_reason: check.reason,
          },
          { status: 401 }
        );
      }
    }
  }

  // Create fresh admin session
  const { cookieValue, session } = await createAdminSession({
    userId: adminUser.id,
    userEmail: adminUser.email,
    role: adminUser.role,
    authMethod: requestedMethod,
    userAgent: req.headers.get("user-agent"),
    ipAddress: getClientIp(req),
    req,
  });

  const stepUpToken = requestedMethod === "totp" ? createStepUpToken(adminUser.id) : undefined;

  const res = NextResponse.json({
    success: true,
    status: "created",
    sessionId: session.id,
    expiresAt: session.expires_at,
    stepUpToken,
  });

  res.cookies.set(ADMIN_SESSION_COOKIE_NAME, cookieValue, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/admin",
    maxAge: maxAgeSeconds,
  });

  if (stepUpToken) {
    res.cookies.set("admin_step_up", stepUpToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: Math.ceil(ADMIN_CONFIG.STEP_UP_VALIDITY_MS / 1000),
    });
  }

  return res;
});

export const DELETE = withAdminApi(async (adminUser, req: NextRequest) => {
  const rawCookie = req.cookies.get(ADMIN_SESSION_COOKIE_NAME)?.value;
  if (rawCookie) {
    const check = await validateAdminSessionCookie(rawCookie, {
      userId: adminUser.id,
      role: adminUser.role,
      touch: false,
    });
    if (check.payload?.sid) {
      await revokeAdminSessionById(check.payload.sid, adminUser.id, adminUser.email, "logout", req);
    }
  }

  const res = NextResponse.json({ success: true });
  res.cookies.set(ADMIN_SESSION_COOKIE_NAME, "", { path: "/admin", maxAge: 0 });
  res.cookies.set("admin_step_up", "", { path: "/", maxAge: 0 });
  return res;
});
