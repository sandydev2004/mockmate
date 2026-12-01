import crypto from "node:crypto";

const globalForCrypto = globalThis as unknown as {
  __mockmateAdminEphemeralSecret?: string;
};

/**
 * Returns a server-only HMAC signing key for short-lived admin session/context/step-up tokens.
 * Never exposed to client code and works cleanly across Node & Next.js runtimes.
 */
export function getAdminSigningSecret(): string {
  const configured =
    process.env.ADMIN_SESSION_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.ADMIN_RECOVERY_KEY;

  if (configured && configured.trim().length >= 16) {
    return crypto
      .createHmac("sha256", "mockmate-admin-hmac-salt-v1")
      .update(configured.trim())
      .digest("hex");
  }

  if (!globalForCrypto.__mockmateAdminEphemeralSecret) {
    globalForCrypto.__mockmateAdminEphemeralSecret = crypto.randomBytes(32).toString("hex");
  }
  return globalForCrypto.__mockmateAdminEphemeralSecret;
}

export function hashSecretToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
}

export function generateRandomDeviceToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

/**
 * Derives a compact, human-readable browser + OS label without storing verbose raw headers.
 */
export function summarizeUserAgent(rawUa: string | null | undefined): string {
  const ua = (rawUa || "").trim();
  if (!ua) return "Unknown browser";

  let browser = "Browser";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/OPR\/|Opera/i.test(ua)) browser = "Opera";
  else if (/Chrome\/|CriOS\//i.test(ua) && !/Chromium/i.test(ua)) browser = "Chrome";
  else if (/Firefox\/|FxiOS\//i.test(ua)) browser = "Firefox";
  else if (/Safari\//i.test(ua) && !/Chrome|Chromium/i.test(ua)) browser = "Safari";
  else if (/curl|node|undici|postman/i.test(ua)) browser = "API Client";

  let os = "Unknown OS";
  if (/Windows NT/i.test(ua)) os = "Windows";
  else if (/iPhone|iPad|iPod/i.test(ua)) os = "iOS";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
  else if (/CrOS/i.test(ua)) os = "ChromeOS";
  else if (/Linux/i.test(ua)) os = "Linux";

  if (browser === "Browser" && os === "Unknown OS") {
    return ua.slice(0, 48);
  }
  return `${browser} on ${os}`;
}

export function computeDeviceFingerprint(uaSummary: string): string {
  return crypto.createHash("sha256").update(uaSummary.toLowerCase(), "utf8").digest("hex").slice(0, 32);
}

/**
 * Signs an arbitrary JSON payload as `base64url(payload).base64url(hmac)`.
 */
export function signAdminToken<T extends Record<string, any>>(payload: T): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getAdminSigningSecret())
    .update(encoded, "utf8")
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySignedAdminToken<T extends Record<string, any>>(token: string | null | undefined): T | null {
  if (!token || typeof token !== "string" || !token.includes(".")) {
    return null;
  }
  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac("sha256", getAdminSigningSecret())
    .update(encoded, "utf8")
    .digest("base64url");

  try {
    const a = Buffer.from(sig, "utf8");
    const b = Buffer.from(expectedSig, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }
    const decoded = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    return decoded as T;
  } catch {
    return null;
  }
}
