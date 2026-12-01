import { createAdminClient } from "@/lib/supabase/admin";
import { NextRequest } from "next/server";
import { logAdminAction } from "@/lib/audit";
import { getTrustedDeviceDays } from "@/lib/admin-config";
import {
  computeDeviceFingerprint,
  generateRandomDeviceToken,
  hashSecretToken,
  signAdminToken,
  summarizeUserAgent,
  verifySignedAdminToken,
} from "@/lib/admin-crypto";

export const TRUSTED_DEVICE_COOKIE_NAME = "admin_trusted_device";
export const ADMIN_CONTEXT_HEADER_NAME = "x-admin-context-token";

export interface TrustedDeviceRecord {
  id: string;
  user_id: string;
  token_hash: string;
  role_snapshot: string;
  security_version: number;
  user_agent_summary: string;
  device_fingerprint: string;
  ip_address: string | null;
  created_at: string;
  expires_at: string;
  last_used_at: string;
  revoked_at: string | null;
  revoked_reason: string | null;
}

export interface AdminContextProofPayload {
  uid: string;
  did?: string | null;
  sid?: string | null;
  role: string;
  secVer: number;
  uaSummary: string;
  authMethod: "aal2" | "trusted_device" | "dev_bypass";
  iat: number;
  exp: number;
}

interface GlobalDeviceStore {
  devices: Map<string, TrustedDeviceRecord>; // id -> record
  hashIndex: Map<string, string>; // token_hash -> id
  securityVersions: Map<string, number>; // user_id -> security_version
  recentUseAuditAt: Map<string, number>; // deviceId -> epoch ms
}

const globalForDevices = globalThis as unknown as {
  __mockmateTrustedDeviceStore?: GlobalDeviceStore;
};

if (!globalForDevices.__mockmateTrustedDeviceStore) {
  globalForDevices.__mockmateTrustedDeviceStore = {
    devices: new Map(),
    hashIndex: new Map(),
    securityVersions: new Map(),
    recentUseAuditAt: new Map(),
  };
}

const memStore = globalForDevices.__mockmateTrustedDeviceStore;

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

export async function getUserSecurityVersion(userId: string): Promise<number> {
  const memVer = memStore.securityVersions.get(userId);
  if (!hasLiveSupabase()) {
    return memVer || 1;
  }

  try {
    const supabase = createAdminClient();
    const { data, error } = await supabase
      .from("profiles")
      .select("admin_security_version")
      .eq("id", userId)
      .maybeSingle();

    if (!error && typeof data?.admin_security_version === "number") {
      memStore.securityVersions.set(userId, data.admin_security_version);
      return data.admin_security_version;
    }
  } catch {
    // Column might not exist yet prior to migration
  }
  return memVer || 1;
}

export async function bumpUserSecurityVersion(userId: string): Promise<number> {
  const nextMem = (memStore.securityVersions.get(userId) || 1) + 1;
  memStore.securityVersions.set(userId, nextMem);

  if (hasLiveSupabase()) {
    try {
      const supabase = createAdminClient();
      const { data } = await supabase
        .from("profiles")
        .select("admin_security_version")
        .eq("id", userId)
        .maybeSingle();
      const current = typeof data?.admin_security_version === "number" ? data.admin_security_version : 1;
      const updated = current + 1;
      await supabase
        .from("profiles")
        .update({
          admin_security_version: updated,
          admin_session_revoked_at: new Date().toISOString(),
        })
        .eq("id", userId);
      memStore.securityVersions.set(userId, updated);
      return updated;
    } catch {}
  }

  return nextMem;
}

/**
 * Creates a cryptographically random trusted-device token, persists ONLY its SHA-256 hash,
 * logs the creation in the tamper-proof audit log (without secrets), and returns the cookie metadata.
 */
export async function createTrustedDevice(params: {
  userId: string;
  userEmail: string;
  role: string;
  userAgent: string | null | undefined;
  ipAddress?: string | null;
  req?: NextRequest;
}): Promise<{
  rawToken: string;
  device: TrustedDeviceRecord;
  days: number;
  maxAgeSeconds: number;
}> {
  const days = getTrustedDeviceDays();
  const maxAgeSeconds = days * 24 * 60 * 60;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + maxAgeSeconds * 1000).toISOString();

  const rawToken = generateRandomDeviceToken();
  const tokenHash = hashSecretToken(rawToken);
  const uaSummary = summarizeUserAgent(params.userAgent);
  const fingerprint = computeDeviceFingerprint(uaSummary);
  const securityVersion = await getUserSecurityVersion(params.userId);
  const id = crypto.randomUUID();

  let record: TrustedDeviceRecord = {
    id,
    user_id: params.userId,
    token_hash: tokenHash,
    role_snapshot: params.role,
    security_version: securityVersion,
    user_agent_summary: uaSummary,
    device_fingerprint: fingerprint,
    ip_address: params.ipAddress || null,
    created_at: now.toISOString(),
    expires_at: expiresAt,
    last_used_at: now.toISOString(),
    revoked_at: null,
    revoked_reason: null,
  };

  if (hasLiveSupabase()) {
    try {
      const supabase = createAdminClient();
      const { data, error } = await supabase
        .from("admin_trusted_devices")
        .insert({
          id,
          user_id: params.userId,
          token_hash: tokenHash,
          role_snapshot: params.role,
          security_version: securityVersion,
          user_agent_summary: uaSummary,
          device_fingerprint: fingerprint,
          ip_address: params.ipAddress || null,
          expires_at: expiresAt,
        })
        .select("*")
        .single();

      if (!error && data) {
        record = data as TrustedDeviceRecord;
      } else if (error) {
        console.warn("[ADMIN_TRUSTED_DEVICE_INSERT_WARN]", error.message);
      }
    } catch (err: any) {
      console.warn("[ADMIN_TRUSTED_DEVICE_INSERT_ERR]", err?.message || err);
    }
  }

  memStore.devices.set(record.id, record);
  memStore.hashIndex.set(tokenHash, record.id);

  await logAdminAction({
    adminId: params.userId,
    adminEmail: params.userEmail,
    action: "admin.trusted_device.created",
    targetType: "trusted_device",
    targetId: record.id,
    details: {
      deviceId: record.id,
      userAgentSummary: uaSummary,
      days,
      expiresAt,
      roleSnapshot: params.role,
    },
    req: params.req,
  });

  return { rawToken, device: record, days, maxAgeSeconds };
}

export interface ValidateTrustedDeviceResult {
  valid: boolean;
  device?: TrustedDeviceRecord;
  reason?: string;
}

/**
 * Validates a trusted device against ALL security invariants:
 * - Same user_id
 * - Exact same role_snapshot (invalidated if admin role changed)
 * - Matching security_version (invalidated if password or status changed)
 * - Unrevoked (revoked_at === null)
 * - Unexpired (expires_at > now)
 * - Matching browser/device UA summary
 */
async function validateDeviceRecord(
  record: TrustedDeviceRecord | null,
  params: {
    userId: string;
    userEmail: string;
    role: string;
    userAgent: string | null | undefined;
    recordUseAudit?: boolean;
    req?: NextRequest;
  }
): Promise<ValidateTrustedDeviceResult> {
  if (!record) {
    return { valid: false, reason: "not_found" };
  }
  if (record.user_id !== params.userId) {
    return { valid: false, reason: "user_mismatch" };
  }
  if (record.revoked_at) {
    return { valid: false, reason: `revoked:${record.revoked_reason || "manual"}` };
  }
  if (new Date(record.expires_at).getTime() <= Date.now()) {
    return { valid: false, reason: "expired" };
  }
  if (record.role_snapshot !== params.role) {
    await revokeTrustedDeviceById(record.id, params.userId, params.userEmail, "role_changed", params.req);
    return { valid: false, reason: "role_changed" };
  }

  const currentSecVer = await getUserSecurityVersion(params.userId);
  if (record.security_version !== currentSecVer) {
    await revokeTrustedDeviceById(record.id, params.userId, params.userEmail, "credentials_changed", params.req);
    return { valid: false, reason: "security_version_mismatch" };
  }

  const currentUa = summarizeUserAgent(params.userAgent);
  const currentFp = computeDeviceFingerprint(currentUa);
  if (record.device_fingerprint && record.device_fingerprint !== currentFp) {
    return { valid: false, reason: "device_or_browser_mismatch" };
  }

  // Update last_used_at & record audit usage
  const nowIso = new Date().toISOString();
  const prevUsedMs = record.last_used_at ? new Date(record.last_used_at).getTime() : 0;
  record.last_used_at = nowIso;
  memStore.devices.set(record.id, record);

  const shouldAudit =
    params.recordUseAudit !== false &&
    (!memStore.recentUseAuditAt.has(record.id) ||
      Date.now() - (memStore.recentUseAuditAt.get(record.id) || 0) > 60_000 ||
      Math.abs(Date.now() - prevUsedMs) > 60_000);

  if (shouldAudit) {
    memStore.recentUseAuditAt.set(record.id, Date.now());
    if (hasLiveSupabase()) {
      try {
        const supabase = createAdminClient();
        await supabase
          .from("admin_trusted_devices")
          .update({ last_used_at: nowIso })
          .eq("id", record.id);
      } catch {}
    }

    await logAdminAction({
      adminId: params.userId,
      adminEmail: params.userEmail,
      action: "admin.trusted_device.used",
      targetType: "trusted_device",
      targetId: record.id,
      details: {
        deviceId: record.id,
        userAgentSummary: currentUa,
      },
      req: params.req,
    });
  }

  return { valid: true, device: record };
}

export async function verifyTrustedDeviceToken(
  rawToken: string | null | undefined,
  params: {
    userId: string;
    userEmail: string;
    role: string;
    userAgent: string | null | undefined;
    recordUseAudit?: boolean;
    req?: NextRequest;
  }
): Promise<ValidateTrustedDeviceResult> {
  if (!rawToken || rawToken.length < 16) {
    return { valid: false, reason: "missing_token" };
  }

  const tokenHash = hashSecretToken(rawToken);
  let record: TrustedDeviceRecord | null = null;

  if (hasLiveSupabase()) {
    try {
      const supabase = createAdminClient();
      const { data, error } = await supabase
        .from("admin_trusted_devices")
        .select("*")
        .eq("token_hash", tokenHash)
        .maybeSingle();

      if (!error && data) {
        record = data as TrustedDeviceRecord;
        memStore.devices.set(record.id, record);
        memStore.hashIndex.set(tokenHash, record.id);
      }
    } catch {}
  }

  if (!record) {
    const memId = memStore.hashIndex.get(tokenHash);
    if (memId) {
      record = memStore.devices.get(memId) || null;
    }
  }

  return validateDeviceRecord(record, params);
}

/**
 * Verifies a short-lived HMAC-signed admin context token passed by /admin UI fetches,
 * ALWAYS re-checking the referenced trusted device in the database so revocations take effect immediately.
 */
export async function verifyTrustedDeviceContextToken(
  contextToken: string | null | undefined,
  params: {
    userId: string;
    userEmail: string;
    role: string;
    userAgent: string | null | undefined;
    req?: NextRequest;
  }
): Promise<ValidateTrustedDeviceResult> {
  const payload = verifySignedAdminToken<AdminContextProofPayload>(contextToken);
  if (!payload) {
    return { valid: false, reason: "invalid_context_token" };
  }
  if (payload.uid !== params.userId || payload.exp <= Date.now()) {
    return { valid: false, reason: "expired_context_token" };
  }
  if (payload.authMethod !== "trusted_device" || !payload.did) {
    return { valid: false, reason: "not_trusted_device_context" };
  }

  let record: TrustedDeviceRecord | null = memStore.devices.get(payload.did) || null;

  if (hasLiveSupabase()) {
    try {
      const supabase = createAdminClient();
      const { data, error } = await supabase
        .from("admin_trusted_devices")
        .select("*")
        .eq("id", payload.did)
        .maybeSingle();

      if (!error && data) {
        record = data as TrustedDeviceRecord;
        memStore.devices.set(record.id, record);
      } else if (!error && !data) {
        record = null;
      }
    } catch {}
  }

  return validateDeviceRecord(record, {
    ...params,
    recordUseAudit: false,
  });
}

export function createAdminContextProof(params: {
  userId: string;
  deviceId?: string | null;
  sessionId?: string | null;
  role: string;
  secVer: number;
  uaSummary: string;
  authMethod: "aal2" | "trusted_device" | "dev_bypass";
}): string {
  const now = Date.now();
  return signAdminToken<AdminContextProofPayload>({
    uid: params.userId,
    did: params.deviceId || null,
    sid: params.sessionId || null,
    role: params.role,
    secVer: params.secVer,
    uaSummary: params.uaSummary,
    authMethod: params.authMethod,
    iat: now,
    exp: now + 15 * 60 * 1000, // 15m UI context proof (re-checked against DB row)
  });
}

export async function listTrustedDevicesForUser(userId: string): Promise<TrustedDeviceRecord[]> {
  if (hasLiveSupabase()) {
    try {
      const supabase = createAdminClient();
      const { data, error } = await supabase
        .from("admin_trusted_devices")
        .select(
          "id, user_id, role_snapshot, security_version, user_agent_summary, device_fingerprint, ip_address, created_at, expires_at, last_used_at, revoked_at, revoked_reason"
        )
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(50);

      if (!error && Array.isArray(data)) {
        return data.map((d: any) => ({ ...d, token_hash: "" }));
      }
    } catch {}
  }

  return Array.from(memStore.devices.values())
    .filter((d) => d.user_id === userId)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .map((d) => ({ ...d, token_hash: "" }));
}

export async function revokeTrustedDeviceById(
  deviceId: string,
  userId: string,
  userEmail: string,
  reason: string = "manual_revoke",
  req?: NextRequest
): Promise<boolean> {
  const nowIso = new Date().toISOString();
  let existed = false;

  const mem = memStore.devices.get(deviceId);
  if (mem && mem.user_id === userId) {
    existed = true;
    mem.revoked_at = mem.revoked_at || nowIso;
    mem.revoked_reason = mem.revoked_reason || reason;
    memStore.devices.set(deviceId, mem);
  }

  if (hasLiveSupabase()) {
    try {
      const supabase = createAdminClient();
      const { data, error } = await supabase
        .from("admin_trusted_devices")
        .update({ revoked_at: nowIso, revoked_reason: reason })
        .eq("id", deviceId)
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
      action: "admin.trusted_device.revoked",
      targetType: "trusted_device",
      targetId: deviceId,
      details: { deviceId, reason },
      req,
    });
  }

  return existed;
}

export async function revokeAllTrustedDevicesForUser(
  targetUserId: string,
  reason: string,
  actor?: { id: string; email: string; req?: NextRequest }
): Promise<number> {
  const nowIso = new Date().toISOString();
  let revokedCount = 0;

  for (const [id, rec] of memStore.devices.entries()) {
    if (rec.user_id === targetUserId && !rec.revoked_at) {
      rec.revoked_at = nowIso;
      rec.revoked_reason = reason;
      memStore.devices.set(id, rec);
      revokedCount += 1;
    }
  }

  if (hasLiveSupabase()) {
    try {
      const supabase = createAdminClient();
      const { data, error } = await supabase
        .from("admin_trusted_devices")
        .update({ revoked_at: nowIso, revoked_reason: reason })
        .eq("user_id", targetUserId)
        .is("revoked_at", null)
        .select("id");

      if (!error && Array.isArray(data)) {
        revokedCount = Math.max(revokedCount, data.length);
      }
    } catch {}
  }

  if (actor) {
    await logAdminAction({
      adminId: actor.id,
      adminEmail: actor.email,
      action: "admin.trusted_device.revoked_all",
      targetType: "user",
      targetId: targetUserId,
      details: { reason, revokedCount },
      req: actor.req,
    });
  }

  return revokedCount;
}
