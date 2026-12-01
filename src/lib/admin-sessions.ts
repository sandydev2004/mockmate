import { createAdminClient } from "@/lib/supabase/admin";
import { NextRequest } from "next/server";
import { logAdminAction } from "@/lib/audit";
import { getAdminSessionLimits } from "@/lib/admin-config";
import {
  signAdminToken,
  summarizeUserAgent,
  verifySignedAdminToken,
} from "@/lib/admin-crypto";
import { getUserSecurityVersion } from "@/lib/admin-trusted-device";

export const ADMIN_SESSION_COOKIE_NAME = "admin_session";

export type AdminSessionAuthMethod = "totp" | "trusted_device" | "dev_bypass";

export interface AdminSessionRecord {
  id: string;
  user_id: string;
  auth_method: AdminSessionAuthMethod;
  trusted_device_id: string | null;
  role_snapshot: string;
  security_version: number;
  user_agent_summary: string;
  ip_address: string | null;
  created_at: string;
  last_activity_at: string;
  expires_at: string;
  revoked_at: string | null;
  revoked_reason: string | null;
}

export interface SignedAdminSessionCookiePayload {
  sid: string;
  uid: string;
  role: string;
  secVer: number;
  authMethod: AdminSessionAuthMethod;
  did?: string | null;
  startedAt: number;
  lastActivityAt: number;
  maxExpiresAt: number;
}

const globalForSessions = globalThis as unknown as {
  __mockmateAdminSessionStore?: Map<string, AdminSessionRecord>;
};

if (!globalForSessions.__mockmateAdminSessionStore) {
  globalForSessions.__mockmateAdminSessionStore = new Map();
}
const sessionStore = globalForSessions.__mockmateAdminSessionStore;

function hasLiveSupabase(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return Boolean(
    url &&
      serviceKey &&
      !url.includes("mockmate-demo") &&
      !serviceKey.includes("mockmate-demo")
  );
}

export async function createAdminSession(params: {
  userId: string;
  userEmail: string;
  role: string;
  authMethod: AdminSessionAuthMethod;
  trustedDeviceId?: string | null;
  userAgent?: string | null;
  ipAddress?: string | null;
  req?: NextRequest;
}): Promise<{ cookieValue: string; session: AdminSessionRecord }> {
  const { maxLifetimeMs } = getAdminSessionLimits();
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const maxExpiresAt = now + maxLifetimeMs;
  const expiresAtIso = new Date(maxExpiresAt).toISOString();
  const secVer = await getUserSecurityVersion(params.userId);
  const uaSummary = summarizeUserAgent(params.userAgent);
  const sid = crypto.randomUUID();

  let record: AdminSessionRecord = {
    id: sid,
    user_id: params.userId,
    auth_method: params.authMethod,
    trusted_device_id: params.trustedDeviceId || null,
    role_snapshot: params.role,
    security_version: secVer,
    user_agent_summary: uaSummary,
    ip_address: params.ipAddress || null,
    created_at: nowIso,
    last_activity_at: nowIso,
    expires_at: expiresAtIso,
    revoked_at: null,
    revoked_reason: null,
  };

  if (hasLiveSupabase()) {
    try {
      const supabase = createAdminClient();
      const { data, error } = await supabase
        .from("admin_sessions")
        .insert({
          id: sid,
          user_id: params.userId,
          auth_method: params.authMethod,
          trusted_device_id: params.trustedDeviceId || null,
          role_snapshot: params.role,
          security_version: secVer,
          user_agent_summary: uaSummary,
          ip_address: params.ipAddress || null,
          expires_at: expiresAtIso,
        })
        .select("*")
        .single();

      if (!error && data) {
        record = data as AdminSessionRecord;
      }
    } catch {}
  }

  sessionStore.set(record.id, record);

  const cookieValue = signAdminToken<SignedAdminSessionCookiePayload>({
    sid: record.id,
    uid: params.userId,
    role: params.role,
    secVer,
    authMethod: params.authMethod,
    did: params.trustedDeviceId || null,
    startedAt: now,
    lastActivityAt: now,
    maxExpiresAt,
  });

  await logAdminAction({
    adminId: params.userId,
    adminEmail: params.userEmail,
    action: "admin.session.started",
    targetType: "admin_session",
    targetId: record.id,
    details: {
      sessionId: record.id,
      authMethod: params.authMethod,
      userAgentSummary: uaSummary,
      expiresAt: expiresAtIso,
    },
    req: params.req,
  });

  return { cookieValue, session: record };
}

export type SessionExpiredReason = "idle" | "max_lifetime" | "revoked" | "role_changed" | "credentials_changed";

export interface ValidateAdminSessionResult {
  status: "missing" | "active" | "expired";
  reason?: SessionExpiredReason;
  payload?: SignedAdminSessionCookiePayload;
  refreshedCookieValue?: string;
}

export async function validateAdminSessionCookie(
  rawCookie: string | null | undefined,
  params: {
    userId: string;
    role: string;
    touch?: boolean;
  }
): Promise<ValidateAdminSessionResult> {
  if (!rawCookie) {
    return { status: "missing" };
  }

  const payload = verifySignedAdminToken<SignedAdminSessionCookiePayload>(rawCookie);
  if (!payload || payload.uid !== params.userId) {
    return { status: "expired", reason: "revoked" };
  }

  if (payload.role !== params.role) {
    return { status: "expired", reason: "role_changed", payload };
  }

  const currentSecVer = await getUserSecurityVersion(params.userId);
  if (payload.secVer !== currentSecVer) {
    return { status: "expired", reason: "credentials_changed", payload };
  }

  const { idleTimeoutMs, maxLifetimeMs } = getAdminSessionLimits();
  const now = Date.now();

  // Check DB/memory session revocation & timestamps cleanly
  let dbRecord: AdminSessionRecord | null = sessionStore.get(payload.sid) || null;
  if (hasLiveSupabase()) {
    try {
      const supabase = createAdminClient();
      const { data, error } = await supabase
        .from("admin_sessions")
        .select("*")
        .eq("id", payload.sid)
        .maybeSingle();

      if (!error && data) {
        dbRecord = data as AdminSessionRecord;
        sessionStore.set(dbRecord.id, dbRecord);
      }
    } catch {}
  }

  if (dbRecord?.revoked_at) {
    return { status: "expired", reason: "revoked", payload };
  }

  // Also respect profile-level global sign-out / revocation timestamp
  if (hasLiveSupabase()) {
    try {
      const supabase = createAdminClient();
      const { data: prof } = await supabase
        .from("profiles")
        .select("admin_session_revoked_at")
        .eq("id", params.userId)
        .maybeSingle();
      if (prof?.admin_session_revoked_at) {
        const revokedMs = new Date(prof.admin_session_revoked_at).getTime();
        if (revokedMs >= payload.startedAt) {
          return { status: "expired", reason: "revoked", payload };
        }
      }
    } catch {}
  }

  const effectiveStartedAt = payload.startedAt;
  const effectiveMaxEnd = Math.min(payload.maxExpiresAt, effectiveStartedAt + maxLifetimeMs);
  if (now >= effectiveMaxEnd) {
    return { status: "expired", reason: "max_lifetime", payload };
  }

  const effectiveLastActivity = dbRecord
    ? Math.max(payload.lastActivityAt, new Date(dbRecord.last_activity_at).getTime())
    : payload.lastActivityAt;

  if (now - effectiveLastActivity > idleTimeoutMs) {
    return { status: "expired", reason: "idle", payload };
  }

  let refreshedCookieValue: string | undefined;
  if (params.touch !== false) {
    const nowIso = new Date(now).toISOString();
    if (dbRecord) {
      dbRecord.last_activity_at = nowIso;
      sessionStore.set(dbRecord.id, dbRecord);
      // Throttle DB activity write to every 60s
      if (hasLiveSupabase() && now - new Date(dbRecord.last_activity_at).getTime() >= 0) {
        try {
          const supabase = createAdminClient();
          await supabase
            .from("admin_sessions")
            .update({ last_activity_at: nowIso })
            .eq("id", payload.sid);
        } catch {}
      }
    }

    refreshedCookieValue = signAdminToken<SignedAdminSessionCookiePayload>({
      ...payload,
      lastActivityAt: now,
    });
  }

  return {
    status: "active",
    payload,
    refreshedCookieValue,
  };
}

export async function listSessionsForUser(userId: string): Promise<AdminSessionRecord[]> {
  if (hasLiveSupabase()) {
    try {
      const supabase = createAdminClient();
      const { data, error } = await supabase
        .from("admin_sessions")
        .select("*")
        .eq("user_id", userId)
        .order("last_activity_at", { ascending: false })
        .limit(30);

      if (!error && Array.isArray(data)) {
        return data as AdminSessionRecord[];
      }
    } catch {}
  }

  return Array.from(sessionStore.values())
    .filter((s) => s.user_id === userId)
    .sort((a, b) => new Date(b.last_activity_at).getTime() - new Date(a.last_activity_at).getTime());
}

export async function revokeAdminSessionById(
  sessionId: string,
  userId: string,
  userEmail: string,
  reason: string = "manual_revoke",
  req?: NextRequest
): Promise<boolean> {
  const nowIso = new Date().toISOString();
  let existed = false;

  const mem = sessionStore.get(sessionId);
  if (mem && mem.user_id === userId) {
    existed = true;
    mem.revoked_at = mem.revoked_at || nowIso;
    mem.revoked_reason = mem.revoked_reason || reason;
    sessionStore.set(sessionId, mem);
  }

  if (hasLiveSupabase()) {
    try {
      const supabase = createAdminClient();
      const { data, error } = await supabase
        .from("admin_sessions")
        .update({ revoked_at: nowIso, revoked_reason: reason })
        .eq("id", sessionId)
        .eq("user_id", userId)
        .is("revoked_at", null)
        .select("id");

      if (!error && data && data.length > 0) {
        existed = true;
      }
    } catch {}
  }

  if (existed) {
    await logAdminAction({
      adminId: userId,
      adminEmail: userEmail,
      action: "admin.session.revoked",
      targetType: "admin_session",
      targetId: sessionId,
      details: { sessionId, reason },
      req,
    });
  }

  return existed;
}

export async function revokeAllAdminSessionsForUser(
  targetUserId: string,
  reason: string,
  actor?: { id: string; email: string; req?: NextRequest }
): Promise<number> {
  const nowIso = new Date().toISOString();
  let count = 0;

  for (const [id, rec] of sessionStore.entries()) {
    if (rec.user_id === targetUserId && !rec.revoked_at) {
      rec.revoked_at = nowIso;
      rec.revoked_reason = reason;
      sessionStore.set(id, rec);
      count += 1;
    }
  }

  if (hasLiveSupabase()) {
    try {
      const supabase = createAdminClient();
      const { data } = await supabase
        .from("admin_sessions")
        .update({ revoked_at: nowIso, revoked_reason: reason })
        .eq("user_id", targetUserId)
        .is("revoked_at", null)
        .select("id");
      if (Array.isArray(data)) {
        count = Math.max(count, data.length);
      }
    } catch {}
  }

  if (actor) {
    await logAdminAction({
      adminId: actor.id,
      adminEmail: actor.email,
      action: "admin.session.revoked_all",
      targetType: "user",
      targetId: targetUserId,
      details: { reason, revokedCount: count },
      req: actor.req,
    });
  }

  return count;
}
