import { NextRequest, NextResponse } from "next/server";
import { withAdminApi } from "@/lib/admin-auth";
import {
  ADMIN_CONTEXT_HEADER_NAME,
  AdminContextProofPayload,
  TRUSTED_DEVICE_COOKIE_NAME,
  listTrustedDevicesForUser,
  revokeAllTrustedDevicesForUser,
  revokeTrustedDeviceById,
} from "@/lib/admin-trusted-device";
import {
  ADMIN_SESSION_COOKIE_NAME,
  SignedAdminSessionCookiePayload,
  listSessionsForUser,
  revokeAdminSessionById,
  revokeAllAdminSessionsForUser,
} from "@/lib/admin-sessions";
import { hashSecretToken, verifySignedAdminToken } from "@/lib/admin-crypto";
import {
  evaluateAdminMfaRequirement,
  getAdminSessionLimits,
  getTrustedDeviceDays,
} from "@/lib/admin-config";
import { z } from "zod";

export const dynamic = "force-dynamic";

function resolveCurrentIds(req: NextRequest): {
  currentDeviceId: string | null;
  currentDeviceHash: string | null;
  currentSessionId: string | null;
} {
  const rawDeviceCookie = req.cookies.get(TRUSTED_DEVICE_COOKIE_NAME)?.value;
  const currentDeviceHash = rawDeviceCookie ? hashSecretToken(rawDeviceCookie) : null;

  const ctxToken = req.headers.get(ADMIN_CONTEXT_HEADER_NAME);
  const ctxPayload = verifySignedAdminToken<AdminContextProofPayload>(ctxToken);

  const rawSessionCookie = req.cookies.get(ADMIN_SESSION_COOKIE_NAME)?.value;
  const sessPayload = verifySignedAdminToken<SignedAdminSessionCookiePayload>(rawSessionCookie);

  return {
    currentDeviceId: ctxPayload?.did || null,
    currentDeviceHash,
    currentSessionId: sessPayload?.sid || ctxPayload?.sid || null,
  };
}

export const GET = withAdminApi(async (adminUser, req: NextRequest) => {
  const [devices, sessions] = await Promise.all([
    listTrustedDevicesForUser(adminUser.id),
    listSessionsForUser(adminUser.id),
  ]);

  const { currentDeviceId, currentSessionId } = resolveCurrentIds(req);
  const { idleTimeoutMs, maxLifetimeMs, idleHoursLabel, maxHoursLabel } = getAdminSessionLimits();
  const trustedDeviceDays = getTrustedDeviceDays();
  const mfaRequirement = evaluateAdminMfaRequirement(
    process.env.NODE_ENV,
    process.env.ADMIN_REQUIRE_MFA,
    { suppressWarningLog: true }
  );

  const now = Date.now();
  const mappedDevices = devices.map((d) => {
    const expired = new Date(d.expires_at).getTime() <= now;
    const status = d.revoked_at ? "revoked" : expired ? "expired" : "active";
    return {
      id: d.id,
      user_agent_summary: d.user_agent_summary,
      role_snapshot: d.role_snapshot,
      ip_address: d.ip_address,
      created_at: d.created_at,
      last_used_at: d.last_used_at,
      expires_at: d.expires_at,
      revoked_at: d.revoked_at,
      revoked_reason: d.revoked_reason,
      status,
      is_current: Boolean(currentDeviceId && d.id === currentDeviceId),
    };
  });

  const mappedSessions = sessions.map((s) => {
    const idleExpired = now - new Date(s.last_activity_at).getTime() > idleTimeoutMs;
    const maxExpired = now >= new Date(s.expires_at).getTime();
    const status = s.revoked_at
      ? "revoked"
      : maxExpired || idleExpired
      ? "expired"
      : "active";
    return {
      id: s.id,
      auth_method: s.auth_method,
      user_agent_summary: s.user_agent_summary,
      ip_address: s.ip_address,
      created_at: s.created_at,
      last_activity_at: s.last_activity_at,
      expires_at: s.expires_at,
      revoked_at: s.revoked_at,
      revoked_reason: s.revoked_reason,
      status,
      is_current: Boolean(currentSessionId && s.id === currentSessionId),
    };
  });

  return NextResponse.json({
    trustedDevices: mappedDevices,
    sessions: mappedSessions,
    policy: {
      trustedDeviceDays,
      idleTimeoutMs,
      maxLifetimeMs,
      idleHoursLabel,
      maxHoursLabel,
      stepUpValiditySeconds: 300,
    },
    mfaConfig: {
      ...mfaRequirement,
      nodeEnv: process.env.NODE_ENV || "unknown",
    },
  });
});

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("revoke_device"),
    deviceId: z.string().min(1),
  }),
  z.object({
    action: z.literal("revoke_all_devices"),
  }),
  z.object({
    action: z.literal("revoke_session"),
    sessionId: z.string().min(1),
  }),
  z.object({
    action: z.literal("revoke_all_sessions"),
  }),
  z.object({
    action: z.literal("revoke_all"),
  }),
]);

export const POST = withAdminApi(async (adminUser, req: NextRequest) => {
  const body = await req.json().catch(() => null);
  const parsed = actionSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid security action request", details: parsed.error.format() },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const { currentDeviceId, currentSessionId } = resolveCurrentIds(req);
  let clearDeviceCookie = false;
  let clearSessionCookie = false;

  if (data.action === "revoke_device") {
    const ok = await revokeTrustedDeviceById(
      data.deviceId,
      adminUser.id,
      adminUser.email,
      "manual_revoke",
      req
    );
    if (!ok) {
      return NextResponse.json({ error: "Trusted device not found or already revoked" }, { status: 404 });
    }
    if (currentDeviceId && currentDeviceId === data.deviceId) {
      clearDeviceCookie = true;
    }
  } else if (data.action === "revoke_all_devices") {
    await revokeAllTrustedDevicesForUser(adminUser.id, "manual_revoke_all", {
      id: adminUser.id,
      email: adminUser.email,
      req,
    });
    clearDeviceCookie = true;
  } else if (data.action === "revoke_session") {
    const ok = await revokeAdminSessionById(
      data.sessionId,
      adminUser.id,
      adminUser.email,
      "manual_revoke",
      req
    );
    if (!ok) {
      return NextResponse.json({ error: "Session not found or already revoked" }, { status: 404 });
    }
    if (currentSessionId && currentSessionId === data.sessionId) {
      clearSessionCookie = true;
    }
  } else if (data.action === "revoke_all_sessions") {
    await revokeAllAdminSessionsForUser(adminUser.id, "manual_revoke_all", {
      id: adminUser.id,
      email: adminUser.email,
      req,
    });
    clearSessionCookie = true;
  } else if (data.action === "revoke_all") {
    await Promise.all([
      revokeAllTrustedDevicesForUser(adminUser.id, "manual_revoke_all_security", {
        id: adminUser.id,
        email: adminUser.email,
        req,
      }),
      revokeAllAdminSessionsForUser(adminUser.id, "manual_revoke_all_security", {
        id: adminUser.id,
        email: adminUser.email,
        req,
      }),
    ]);
    clearDeviceCookie = true;
    clearSessionCookie = true;
  }

  const res = NextResponse.json({
    success: true,
    requiresReverification: clearSessionCookie,
    message: "Security revocation completed and logged to audit trail.",
  });

  if (clearDeviceCookie) {
    res.cookies.set(TRUSTED_DEVICE_COOKIE_NAME, "", { path: "/admin", maxAge: 0 });
  }
  if (clearSessionCookie) {
    res.cookies.set(ADMIN_SESSION_COOKIE_NAME, "", { path: "/admin", maxAge: 0 });
    res.cookies.set("admin_step_up", "", { path: "/", maxAge: 0 });
  }

  return res;
});
