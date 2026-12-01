import { getSafeAdminRedirectPath } from "@/lib/auth-guards";

export interface AdminFetchResult<T> {
  data: T | null;
  error: string | null;
  code?: string;
  requestId?: string;
  sessionExpired?: boolean;
  expiredReason?: string;
  stepUpRequired?: boolean;
}

let clientContextProof: string | null = null;
let clientAuthMethod: string | null = null;
let clientStepUpToken: string | null = null;

export function setAdminClientAuthContext(ctx: {
  contextProof?: string | null;
  authMethod?: string | null;
}) {
  if (ctx.contextProof) {
    clientContextProof = ctx.contextProof;
  }
  if (ctx.authMethod) {
    clientAuthMethod = ctx.authMethod;
  }
}

export function setAdminStepUpToken(token: string | null) {
  clientStepUpToken = token;
}

export function getAdminClientHeaders(extraHeaders?: HeadersInit): Record<string, string> {
  const merged: Record<string, string> = {};
  if (extraHeaders) {
    if (extraHeaders instanceof Headers) {
      extraHeaders.forEach((v, k) => {
        merged[k] = v;
      });
    } else if (Array.isArray(extraHeaders)) {
      for (const [k, v] of extraHeaders) {
        merged[k] = v;
      }
    } else {
      Object.assign(merged, extraHeaders);
    }
  }

  if (clientContextProof && !merged["x-admin-context-token"]) {
    merged["x-admin-context-token"] = clientContextProof;
  }
  if (clientAuthMethod && !merged["x-admin-auth-method"]) {
    merged["x-admin-auth-method"] = clientAuthMethod;
  }
  if (clientStepUpToken && !merged["x-step-up-token"]) {
    merged["x-step-up-token"] = clientStepUpToken;
  }

  return merged;
}

/**
 * Fetch helper for admin client pages:
 * 1. 15-second timeout via AbortController
 * 2. Extracts x-request-id and error codes for Vercel log tracking
 * 3. Attaches HMAC-signed context proof & step-up token headers cleanly
 * 4. Redirects cleanly on MFA / Session Expiry instead of leaving blank screens
 */
export async function adminFetch<T>(
  url: string,
  options: RequestInit = {}
): Promise<AdminFetchResult<T>> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);

  try {
    const res = await fetch(url, {
      ...options,
      signal: options.signal || controller.signal,
      headers: getAdminClientHeaders({
        Accept: "application/json",
        ...(options.headers || {}),
      }),
    });

    const headerReqId = res.headers.get("x-request-id") || undefined;
    const body = await res.json().catch(() => null);

    if (!res.ok) {
      const requestId = body?.request_id || body?.requestId || headerReqId;
      const code = body?.code;

      if (res.status === 401 && code === "ADMIN_SESSION_EXPIRED") {
        if (typeof window !== "undefined") {
          const redirectTarget = getSafeAdminRedirectPath(window.location.pathname, "/admin");
          const expType = encodeURIComponent(body?.expired_reason || "idle");
          window.location.href = `/admin/mfa?reason=session_expired&expired_type=${expType}&redirect=${encodeURIComponent(
            redirectTarget
          )}`;
        }
        return {
          data: null,
          error: body?.error || "Your admin session expired. Please verify your authenticator code again.",
          code: "ADMIN_SESSION_EXPIRED",
          sessionExpired: true,
          expiredReason: body?.expired_reason,
          requestId,
        };
      }

      if (res.status === 401 && code === "STEP_UP_REQUIRED") {
        return {
          data: null,
          error:
            body?.error ||
            "Fresh 6-digit authenticator verification is required for this sensitive action.",
          code: "STEP_UP_REQUIRED",
          stepUpRequired: true,
          requestId,
        };
      }

      // Handle MFA requirement: redirect cleanly to /admin/mfa
      if (res.status === 403 && (code === "MFA_REQUIRED" || body?.mfa_required)) {
        if (typeof window !== "undefined") {
          const redirectTarget = getSafeAdminRedirectPath(window.location.pathname, "/admin");
          window.location.href = `/admin/mfa?redirect=${encodeURIComponent(redirectTarget)}`;
        }
        return {
          data: null,
          error: "2-Step verification (MFA/AAL2) required. Redirecting to verification...",
          code: "MFA_REQUIRED",
          requestId,
        };
      }

      if (res.status === 404) {
        return {
          data: null,
          error:
            body?.error ||
            "Access denied or session unverified. If you are an administrator, your session may require 2-step verification (MFA/AAL2).",
          code: code || "ADMIN_404",
          requestId,
        };
      }
      return {
        data: null,
        error: body?.error || body?.message || `Request failed (HTTP ${res.status})`,
        code: code || `HTTP_${res.status}`,
        requestId,
      };
    }

    return {
      data: body as T,
      error: null,
      requestId: body?.request_id || body?.requestId || headerReqId,
    };
  } catch (err: any) {
    if (err.name === "AbortError") {
      return {
        data: null,
        error: "Request timed out after 15 seconds. Please check database connectivity and retry.",
        code: "TIMEOUT",
      };
    }
    return {
      data: null,
      error: err.message || "Network error occurred",
      code: "NETWORK_ERROR",
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Raw mutation helper that automatically attaches admin context + step-up headers.
 */
export async function adminMutate(url: string, options: RequestInit = {}): Promise<Response> {
  return fetch(url, {
    ...options,
    headers: getAdminClientHeaders({
      "Content-Type": "application/json",
      ...(options.headers || {}),
    }),
  });
}
