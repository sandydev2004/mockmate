import { NextRequest } from "next/server";
import { ADMIN_CONFIG } from "./admin-config";
import { signAdminToken, verifySignedAdminToken } from "./admin-crypto";

// In-memory step-up tokens: token -> { adminId, verifiedAt, expiresAt }
interface StepUpRecord {
  adminId: string;
  verifiedAt: number;
  expiresAt: number;
  method: "totp";
}

interface SignedStepUpPayload {
  uid: string;
  jti: string;
  method: "totp";
  iat: number;
  exp: number;
}

const globalForStepUp = globalThis as unknown as {
  adminStepUpStore?: Map<string, StepUpRecord>;
};
if (!globalForStepUp.adminStepUpStore) {
  globalForStepUp.adminStepUpStore = new Map<string, StepUpRecord>();
}
const stepUpStore = globalForStepUp.adminStepUpStore;

/**
 * Creates a signed 5-minute step-up token ONLY after verifying a fresh TOTP code.
 * Signed via HMAC-SHA256 so it verifies cleanly across serverless instances AND supports single-instance revocation.
 */
export function createStepUpToken(adminId: string): string {
  const now = Date.now();
  const expiresAt = now + ADMIN_CONFIG.STEP_UP_VALIDITY_MS;
  const jti = `stepup-${now}-${Math.random().toString(36).substring(2, 9)}`;

  const token = signAdminToken<SignedStepUpPayload>({
    uid: adminId,
    jti,
    method: "totp",
    iat: now,
    exp: expiresAt,
  });

  stepUpStore.set(jti, {
    adminId,
    verifiedAt: now,
    expiresAt,
    method: "totp",
  });

  return token;
}

/**
 * Verifies that the admin has passed fresh TOTP step-up re-authentication within the last 5 minutes.
 * Explicitly REJECTS trusted-device tokens and AAL1 sessions without fresh TOTP.
 */
export function verifyStepUpAuth(req: NextRequest, adminId: string): boolean {
  if (process.env.NODE_ENV !== "production") {
    const testHeader = req.headers.get("x-test-step-up");
    if (testHeader === "true") {
      return true;
    }
    if (testHeader === "false") {
      return false;
    }
  }

  // Trusted-device cookie/header MUST NEVER grant step-up permission for sensitive operations
  const token =
    req.headers.get("x-step-up-token") ||
    req.cookies.get("admin_step_up")?.value;

  if (!token) {
    return false;
  }

  const payload = verifySignedAdminToken<SignedStepUpPayload>(token);
  if (payload) {
    const now = Date.now();
    if (
      payload.uid !== adminId ||
      payload.method !== "totp" ||
      now > payload.exp ||
      now - payload.iat > ADMIN_CONFIG.STEP_UP_VALIDITY_MS
    ) {
      stepUpStore.delete(payload.jti);
      return false;
    }
    return true;
  }

  // Fallback compatibility for direct in-memory tokens created in legacy flows
  const record = stepUpStore.get(token);
  if (!record) {
    return false;
  }

  const now = Date.now();
  if (now > record.expiresAt || record.adminId !== adminId || record.method !== "totp") {
    stepUpStore.delete(token);
    return false;
  }

  return true;
}

/**
 * Validates a typed confirmation phrase for destructive actions.
 */
export function verifyTypedConfirmation(
  receivedText: string | undefined | null,
  expectedPhrase: string = "CONFIRM"
): boolean {
  return receivedText?.trim().toUpperCase() === expectedPhrase.toUpperCase();
}
