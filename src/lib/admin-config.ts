const DEFAULT_TRUSTED_DEVICE_DAYS = 14;
const MAX_TRUSTED_DEVICE_DAYS = 30;
const DEFAULT_IDLE_TIMEOUT_MS = 2 * 60 * 60 * 1000; // 2 hours
const DEFAULT_MAX_LIFETIME_MS = 12 * 60 * 60 * 1000; // 12 hours

function parsePositiveFloat(val: string | undefined): number | null {
  if (!val) return null;
  const parsed = Number(val.trim());
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return parsed;
}

/**
 * Trusted device remember duration in days:
 * Reads TRUSTED_DEVICE_DAYS (default 14, clamped 1..30).
 */
export function getTrustedDeviceDays(rawValue: string | undefined = process.env.TRUSTED_DEVICE_DAYS): number {
  const parsed = rawValue ? parseInt(rawValue.trim(), 10) : NaN;
  if (!Number.isFinite(parsed) || parsed < 1) {
    return DEFAULT_TRUSTED_DEVICE_DAYS;
  }
  return Math.min(MAX_TRUSTED_DEVICE_DAYS, parsed);
}

/**
 * Dynamic admin session timing limits backed by environment variables:
 * - Idle timeout: ADMIN_SESSION_IDLE_MS / ADMIN_SESSION_IDLE_MINUTES / ADMIN_SESSION_IDLE_HOURS (default 2h)
 * - Max lifetime: ADMIN_SESSION_MAX_MS / ADMIN_SESSION_MAX_MINUTES / ADMIN_SESSION_MAX_HOURS (default 12h)
 */
export function getAdminSessionLimits(): {
  idleTimeoutMs: number;
  maxLifetimeMs: number;
  idleHoursLabel: string;
  maxHoursLabel: string;
} {
  const idleMsEnv = parsePositiveFloat(process.env.ADMIN_SESSION_IDLE_MS);
  const idleMinsEnv = parsePositiveFloat(process.env.ADMIN_SESSION_IDLE_MINUTES);
  const idleHoursEnv = parsePositiveFloat(process.env.ADMIN_SESSION_IDLE_HOURS);

  let idleTimeoutMs = DEFAULT_IDLE_TIMEOUT_MS;
  if (idleMsEnv !== null) {
    idleTimeoutMs = Math.max(1000, Math.round(idleMsEnv));
  } else if (idleMinsEnv !== null) {
    idleTimeoutMs = Math.max(1000, Math.round(idleMinsEnv * 60 * 1000));
  } else if (idleHoursEnv !== null) {
    idleTimeoutMs = Math.max(60_000, Math.round(idleHoursEnv * 60 * 60 * 1000));
  }

  const maxMsEnv = parsePositiveFloat(process.env.ADMIN_SESSION_MAX_MS);
  const maxMinsEnv = parsePositiveFloat(process.env.ADMIN_SESSION_MAX_MINUTES);
  const maxHoursEnv = parsePositiveFloat(process.env.ADMIN_SESSION_MAX_HOURS);

  let maxLifetimeMs = DEFAULT_MAX_LIFETIME_MS;
  if (maxMsEnv !== null) {
    maxLifetimeMs = Math.max(idleTimeoutMs, Math.round(maxMsEnv));
  } else if (maxMinsEnv !== null) {
    maxLifetimeMs = Math.max(idleTimeoutMs, Math.round(maxMinsEnv * 60 * 1000));
  } else if (maxHoursEnv !== null) {
    maxLifetimeMs = Math.max(idleTimeoutMs, Math.round(maxHoursEnv * 60 * 60 * 1000));
  }

  const formatHours = (ms: number) => {
    const mins = ms / 60_000;
    if (mins < 60) return `${Math.round(mins)} min`;
    const hrs = ms / (60 * 60 * 1000);
    return Number.isInteger(hrs) ? `${hrs} hours` : `${hrs.toFixed(1)} hours`;
  };

  return {
    idleTimeoutMs,
    maxLifetimeMs,
    idleHoursLabel: formatHours(idleTimeoutMs),
    maxHoursLabel: formatHours(maxLifetimeMs),
  };
}

let loggedProdBypassWarning = false;

/**
 * Evaluates ADMIN_REQUIRE_MFA=false safety rule:
 * ONLY honoured when NODE_ENV === "development".
 * In production/staging/test builds, ADMIN_REQUIRE_MFA=false is ignored and logs a server warning.
 */
export function evaluateAdminMfaRequirement(
  nodeEnv: string | undefined = process.env.NODE_ENV,
  rawRequireMfa: string | undefined = process.env.ADMIN_REQUIRE_MFA,
  options?: { suppressWarningLog?: boolean }
): {
  requireMfa: boolean;
  envBypassFlagSet: boolean;
  bypassActiveInDev: boolean;
  ignoredInNonDev: boolean;
} {
  const normalized = (rawRequireMfa || "").trim().toLowerCase();
  const envBypassFlagSet = normalized === "false" || normalized === "0" || normalized === "no";

  if (!envBypassFlagSet) {
    return {
      requireMfa: true,
      envBypassFlagSet: false,
      bypassActiveInDev: false,
      ignoredInNonDev: false,
    };
  }

  if (nodeEnv === "development") {
    return {
      requireMfa: false,
      envBypassFlagSet: true,
      bypassActiveInDev: true,
      ignoredInNonDev: false,
    };
  }

  if (!options?.suppressWarningLog && !loggedProdBypassWarning) {
    loggedProdBypassWarning = true;
    console.warn(
      `[ADMIN_SECURITY_WARNING] ADMIN_REQUIRE_MFA=${rawRequireMfa} is set in non-development environment (NODE_ENV=${nodeEnv || "unknown"}). Bypass is IGNORED; full 2-step MFA remains mandatory.`
    );
  }

  return {
    requireMfa: true,
    envBypassFlagSet: true,
    bypassActiveInDev: false,
    ignoredInNonDev: true,
  };
}

export const ADMIN_CONFIG = {
  // Session timing defaults (dynamic limits also exposed via getAdminSessionLimits())
  SESSION_IDLE_TIMEOUT_MS: DEFAULT_IDLE_TIMEOUT_MS, // 2 hours
  SESSION_MAX_LIFETIME_MS: DEFAULT_MAX_LIFETIME_MS, // 12 hours
  STEP_UP_VALIDITY_MS: 5 * 60 * 1000, // 5 minutes
  TRUSTED_DEVICE_DEFAULT_DAYS: DEFAULT_TRUSTED_DEVICE_DAYS,
  TRUSTED_DEVICE_MAX_DAYS: MAX_TRUSTED_DEVICE_DAYS,

  // Least-privilege thresholds
  SMALL_CREDIT_THRESHOLD: 10, // Max credits 'support' can grant/deduct
  DUAL_APPROVAL_CREDIT_THRESHOLD: 50, // Granting > 50 credits requires second super_admin approval
  DUAL_APPROVAL_DELETE_THRESHOLD: 1, // Deleting > 1 user requires second super_admin approval

  // Per-admin daily limits
  DAILY_LIMIT_CREDITS_GRANTED: 100,
  DAILY_LIMIT_USERS_DELETED: 10,
  DAILY_LIMIT_EXPORTS: 5,

  // Soft delete & data retention
  SOFT_DELETE_GRACE_PERIOD_DAYS: 14,

  // Exports
  MAX_EXPORT_ROWS: 100,

  // Rate limits & lockouts
  FAILED_ATTEMPTS_BEFORE_LOCKOUT: 5,
  LOCKOUT_DURATION_MS: 15 * 60 * 1000, // 15 minutes
};
