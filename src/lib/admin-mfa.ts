export interface SafeMfaFactorSummary {
  id: string;
  friendly_name: string;
  factor_type: string;
  status: string;
  created_at?: string;
  updated_at?: string;
}

/**
 * Extracts the Base32 TOTP `secret` query parameter from an otpauth:// URI.
 * Never logs or persists the extracted secret.
 */
export function extractSecretFromTotpUri(uri: string | null | undefined): string | null {
  if (!uri || typeof uri !== "string") return null;
  try {
    const parsed = new URL(uri);
    const secret = parsed.searchParams.get("secret");
    return secret ? secret.trim().toUpperCase() : null;
  } catch {
    const match = uri.match(/[?&]secret=([^&]+)/i);
    return match ? decodeURIComponent(match[1]).trim().toUpperCase() : null;
  }
}

/**
 * Validates that a Supabase MFA enrollment response contains a valid factorId,
 * QR code, manual secret, and that any otpauth URI encodes the exact same secret.
 */
export function verifyEnrollmentConsistency(enrollData: {
  id?: string | null;
  totp?: {
    qr_code?: string | null;
    secret?: string | null;
    uri?: string | null;
  } | null;
} | null): { valid: boolean; reason?: string } {
  if (!enrollData?.id) {
    return { valid: false, reason: "Enrollment response did not include a factor ID." };
  }
  const qr = enrollData.totp?.qr_code;
  const secret = enrollData.totp?.secret?.trim();
  const uri = enrollData.totp?.uri;

  if (!qr || !secret) {
    return {
      valid: false,
      reason: "Authenticator enrollment did not return both a QR code and setup secret.",
    };
  }

  if (uri) {
    const uriSecret = extractSecretFromTotpUri(uri);
    if (!uriSecret || uriSecret !== secret.toUpperCase()) {
      return {
        valid: false,
        reason: "Enrollment QR URI secret mismatch detected. Please regenerate setup.",
      };
    }
  }

  return { valid: true };
}

/**
 * Sorts TOTP factors newest-first so newly enrolled factors take precedence over stale ones.
 */
export function sortTotpFactorsNewestFirst<T extends { created_at?: string; updated_at?: string }>(
  factors: T[] | null | undefined
): T[] {
  if (!Array.isArray(factors)) return [];
  return [...factors].sort((a, b) => {
    const ta = new Date(a.updated_at || a.created_at || 0).getTime();
    const tb = new Date(b.updated_at || b.created_at || 0).getTime();
    return tb - ta;
  });
}

/**
 * Produces clear, actionable MFA error messages without exposing secrets or conflating
 * network/config/factor/clock-skew issues with "Invalid TOTP".
 */
export function formatMfaErrorMessage(
  err: any,
  context: { hasExistingFactor?: boolean; phase?: "init" | "challenge" | "verify" } = {}
): string {
  const rawMsg = (err?.message || (typeof err === "string" ? err : "") || "").trim();
  const code = (err?.code || "").toLowerCase();
  const lower = rawMsg.toLowerCase();

  if (
    lower.includes("not allowed") ||
    lower.includes("disabled") ||
    lower.includes("not enabled") ||
    code === "mfa_factor_type_not_allowed"
  ) {
    return "2-step login (TOTP) is not enabled in Supabase Authentication settings for this project.";
  }

  if (lower.includes("challenge") && lower.includes("expired")) {
    return "Verification challenge expired. Please enter the current 6-digit code from Google Authenticator and try again.";
  }

  if (code === "mfa_factor_not_found" || lower.includes("factor not found")) {
    return "This authenticator factor no longer exists or was reset. Click Refresh / Retry below to inspect your MFA status or set up a new QR code.";
  }

  if (code === "mfa_factor_name_conflict" || lower.includes("friendly name")) {
    return "An authenticator setup with the same label already exists on this account. Retry setup or use Admin MFA Recovery below to replace stale factors.";
  }

  if (lower.includes("aal2") && lower.includes("unenroll")) {
    return "An existing verified authenticator factor cannot be removed directly from an unverified session. Verify with your current authenticator app or use the Identity-Verified Recovery panel below.";
  }

  if (
    code === "over_request_rate_limit" ||
    err?.status === 429 ||
    lower.includes("rate limit") ||
    lower.includes("too many")
  ) {
    return "Too many verification attempts. Please wait 30-60 seconds before trying a fresh code.";
  }

  if (
    lower.includes("invalid totp") ||
    code === "mfa_verification_failed" ||
    lower.includes("verification code")
  ) {
    if (context.hasExistingFactor) {
      return "That 6-digit code did not match this MockMate factor. Ensure your device clock is set to Automatic time sync, check if Google Authenticator has an older MockMate entry, or use Admin MFA Recovery below to re-enroll.";
    }
    return "That 6-digit code did not match the QR code / key above. Make sure you scanned the current QR code shown on screen, your phone time is set to Automatic, and the code has not rolled over.";
  }

  if (lower.includes("timed out") || lower.includes("network") || lower.includes("fetch")) {
    return rawMsg || "Network timeout communicating with Supabase Auth. Please check connection and retry.";
  }

  return rawMsg || "Unable to complete 2-step verification. Please retry.";
}

export function isMfaDisabledError(err: any): boolean {
  const msg = (err?.message || "").toLowerCase();
  const code = (err?.code || "").toLowerCase();
  return (
    msg.includes("not allowed") ||
    msg.includes("disabled") ||
    msg.includes("not enabled") ||
    code === "mfa_factor_type_not_allowed"
  );
}
