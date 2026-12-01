import { NextRequest, NextResponse } from "next/server";
import { withAdminApi } from "@/lib/admin-auth";
import {
  createTrustedDevice,
  TRUSTED_DEVICE_COOKIE_NAME,
} from "@/lib/admin-trusted-device";
import {
  ADMIN_SESSION_COOKIE_NAME,
  createAdminSession,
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
 * Registers a trusted device cookie strictly AFTER real AAL2 TOTP verification
 * (allowTrustedDevice: false prevents bootstrapping a new trusted device from an old one).
 */
export const POST = withAdminApi(
  async (adminUser, req: NextRequest) => {
    const ipAddress = getClientIp(req);
    const userAgent = req.headers.get("user-agent");

    const { rawToken, device, days, maxAgeSeconds } = await createTrustedDevice({
      userId: adminUser.id,
      userEmail: adminUser.email,
      role: adminUser.role,
      userAgent,
      ipAddress,
      req,
    });

    const { cookieValue: sessionCookie } = await createAdminSession({
      userId: adminUser.id,
      userEmail: adminUser.email,
      role: adminUser.role,
      authMethod: "totp",
      trustedDeviceId: device.id,
      userAgent,
      ipAddress,
      req,
    });

    const stepUpToken = createStepUpToken(adminUser.id);
    const { maxLifetimeMs } = getAdminSessionLimits();

    const res = NextResponse.json({
      success: true,
      device: {
        id: device.id,
        user_agent_summary: device.user_agent_summary,
        created_at: device.created_at,
        expires_at: device.expires_at,
      },
      trustedDeviceDays: days,
      stepUpToken,
    });

    res.cookies.set(TRUSTED_DEVICE_COOKIE_NAME, rawToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/admin",
      maxAge: maxAgeSeconds,
    });

    res.cookies.set(ADMIN_SESSION_COOKIE_NAME, sessionCookie, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/admin",
      maxAge: Math.ceil(maxLifetimeMs / 1000),
    });

    res.cookies.set("admin_step_up", stepUpToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: Math.ceil(ADMIN_CONFIG.STEP_UP_VALIDITY_MS / 1000),
    });

    return res;
  },
  { allowTrustedDevice: false }
);
