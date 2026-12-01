import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSafeRedirectPath, resolveAllowedAuthOrigin } from "@/lib/auth-guards";
import { appStore } from "@/lib/store";

function splitEmailName(email: string): string {
  if (!email || !email.includes("@")) return "Candidate";
  const namePart = email.split("@")[0];
  return (
    namePart
      .split(/[._-]/)
      .filter(Boolean)
      .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
      .join(" ") || "Candidate"
  );
}

function resolveRequestOrigin(req: NextRequest): string {
  const requestUrl = new URL(req.url);
  const forwardedHost = req.headers.get("x-forwarded-host") || req.headers.get("host");
  const forwardedProto =
    req.headers.get("x-forwarded-proto") ||
    (forwardedHost?.includes("localhost") || forwardedHost?.includes("127.0.0.1")
      ? "http"
      : "https");

  const candidateOrigin = forwardedHost
    ? `${forwardedProto}://${forwardedHost}`
    : requestUrl.origin;

  return resolveAllowedAuthOrigin(candidateOrigin);
}

/**
 * Ensures the user has exactly one profile row without duplicating users or granting duplicate credits.
 */
async function ensureGoogleOrEmailProfile(user: any): Promise<{
  durationMs: number;
  outcome: "existing_id" | "linked_email" | "created_new" | "skipped" | "error";
}> {
  const t0 = performance.now();
  if (!user?.id || !user?.email) {
    return { durationMs: Math.round(performance.now() - t0), outcome: "skipped" };
  }

  try {
    const adminClient = createAdminClient();
    const normalizedEmail = user.email.toLowerCase();
    const candidateName =
      user.user_metadata?.full_name ||
      user.user_metadata?.name ||
      splitEmailName(user.email);

    // 1. Fast primary lookup by user.id (covers both existing logins & DB-trigger-created new Google users)
    const { data: profileById } = await adminClient
      .from("profiles")
      .select("id, full_name, credits, role")
      .eq("id", user.id)
      .maybeSingle();

    if (profileById) {
      if (!profileById.full_name && candidateName) {
        await adminClient
          .from("profiles")
          .update({ full_name: candidateName })
          .eq("id", user.id);
      }
      appStore.updateProfile(user.id, {
        full_name: profileById.full_name || candidateName,
        email: normalizedEmail,
        credits: profileById.credits ?? 1,
        role: (profileById as any).role || "user",
      });
      return { durationMs: Math.round(performance.now() - t0), outcome: "existing_id" };
    }

    // 2. Fallback: Check if a profile already exists by email (e.g. email/password user signing in with Google)
    const { data: profileByEmail } = await adminClient
      .from("profiles")
      .select("id, full_name, credits, role")
      .ilike("email", normalizedEmail)
      .maybeSingle();

    if (profileByEmail) {
      await adminClient.from("profiles").upsert({
        id: user.id,
        email: normalizedEmail,
        full_name: profileByEmail.full_name || candidateName,
        credits: profileByEmail.credits ?? 1,
        role: (profileByEmail as any).role || "user",
      });
      appStore.updateProfile(user.id, {
        full_name: profileByEmail.full_name || candidateName,
        email: normalizedEmail,
        credits: profileByEmail.credits ?? 1,
        role: (profileByEmail as any).role || "user",
      });
      return { durationMs: Math.round(performance.now() - t0), outcome: "linked_email" };
    }

    // 3. Brand new user whose DB trigger didn't run: create profile with exactly 1 free credit
    await adminClient.from("profiles").insert({
      id: user.id,
      email: normalizedEmail,
      full_name: candidateName,
      credits: 1,
    });
    appStore.updateProfile(user.id, {
      full_name: candidateName,
      email: normalizedEmail,
      credits: 1,
      role: "user",
    });
    return { durationMs: Math.round(performance.now() - t0), outcome: "created_new" };
  } catch (err: any) {
    console.warn("[AUTH_CALLBACK_PROFILE_WARN]", err?.message || err);
    return { durationMs: Math.round(performance.now() - t0), outcome: "error" };
  }
}

async function handleCodeExchangeAndProfile(
  req: NextRequest,
  code: string,
  responseCarrier: NextResponse
): Promise<{
  success: boolean;
  error?: string;
  codeExchangeMs: number;
  profileMs: number;
  outcome: string;
}> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://mockmate-demo.supabase.co";
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "mock-anon-key";

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return req.cookies.getAll();
      },
      setAll(cookiesToSet: Array<{ name: string; value: string; options?: any }>) {
        cookiesToSet.forEach(({ name, value, options }) => {
          responseCarrier.cookies.set(name, value, options);
        });
      },
    },
  });

  const tEx0 = performance.now();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  const codeExchangeMs = Math.round(performance.now() - tEx0);

  if (error) {
    console.error(
      `[AUTH_CALLBACK_EXCHANGE_ERROR] codeExchangeMs=${codeExchangeMs} error=${error.message}`
    );
    return {
      success: false,
      error: error.message || "Failed to exchange authorization code for session.",
      codeExchangeMs,
      profileMs: 0,
      outcome: "exchange_error",
    };
  }

  const profileResult = await ensureGoogleOrEmailProfile(data?.user);
  return {
    success: true,
    codeExchangeMs,
    profileMs: profileResult.durationMs,
    outcome: profileResult.outcome,
  };
}

/**
 * POST /api/auth/callback
 * Fast JSON session exchange used by /auth/callback page while rendering "Signing you in...".
 */
export async function POST(req: NextRequest) {
  const tStart = performance.now();
  try {
    const body = await req.json().catch(() => ({}));
    const code = typeof body?.code === "string" ? body.code : "";
    const safeNext = getSafeRedirectPath(body?.next, "/dashboard");

    if (!code) {
      return NextResponse.json(
        {
          success: false,
          error: "No authorization code provided from authentication provider.",
        },
        { status: 400 }
      );
    }

    const res = NextResponse.json({ success: true, redirectTo: safeNext });
    const result = await handleCodeExchangeAndProfile(req, code, res);
    const totalMs = Math.round(performance.now() - tStart);

    console.log(
      `[AUTH_CALLBACK_TIMING] method=POST success=${result.success} codeExchangeMs=${result.codeExchangeMs} profileMs=${result.profileMs} totalMs=${totalMs} outcome=${result.outcome}`
    );

    if (!result.success) {
      return NextResponse.json(
        {
          success: false,
          error: result.error,
          timings: {
            codeExchangeMs: result.codeExchangeMs,
            profileMs: result.profileMs,
            totalMs,
          },
        },
        {
          status: 401,
          headers: {
            "Server-Timing": `exchange;dur=${result.codeExchangeMs}, total;dur=${totalMs}`,
          },
        }
      );
    }

    res.headers.set(
      "Server-Timing",
      `exchange;dur=${result.codeExchangeMs}, profile;dur=${result.profileMs}, total;dur=${totalMs}`
    );
    return res;
  } catch (err: any) {
    const totalMs = Math.round(performance.now() - tStart);
    console.error(`[AUTH_CALLBACK_POST_EXCEPTION] totalMs=${totalMs}`, err?.message || err);
    return NextResponse.json(
      {
        success: false,
        error: err?.message || "An unexpected error occurred during Google sign-in.",
      },
      { status: 500 }
    );
  }
}

/**
 * GET /api/auth/callback
 * Direct redirect compatibility handler (e.g. email confirmation links & API redirect callers).
 */
export async function GET(req: NextRequest) {
  const tStart = performance.now();
  const requestUrl = new URL(req.url);
  const code = requestUrl.searchParams.get("code");
  const rawNext = requestUrl.searchParams.get("next");
  const errorParam =
    requestUrl.searchParams.get("error_description") || requestUrl.searchParams.get("error");

  const origin = resolveRequestOrigin(req);
  const safeNext = getSafeRedirectPath(rawNext, "/dashboard");

  if (errorParam) {
    console.error("[AUTH_CALLBACK_OAUTH_ERROR]", errorParam);
    const loginUrl = new URL("/login", origin);
    loginUrl.searchParams.set("error", errorParam);
    return NextResponse.redirect(loginUrl);
  }

  if (!code) {
    console.error("[AUTH_CALLBACK_NO_CODE] No authorization code found in callback query params");
    const loginUrl = new URL("/login", origin);
    loginUrl.searchParams.set(
      "error",
      "No authorization code provided from authentication provider."
    );
    return NextResponse.redirect(loginUrl);
  }

  const redirectTarget = new URL(safeNext, origin);
  const response = NextResponse.redirect(redirectTarget);

  try {
    const result = await handleCodeExchangeAndProfile(req, code, response);
    const totalMs = Math.round(performance.now() - tStart);

    console.log(
      `[AUTH_CALLBACK_TIMING] method=GET success=${result.success} codeExchangeMs=${result.codeExchangeMs} profileMs=${result.profileMs} totalMs=${totalMs} outcome=${result.outcome}`
    );

    if (!result.success) {
      const loginUrl = new URL("/login", origin);
      loginUrl.searchParams.set("error", result.error || "Authentication failed.");
      return NextResponse.redirect(loginUrl);
    }

    response.headers.set(
      "Server-Timing",
      `exchange;dur=${result.codeExchangeMs}, profile;dur=${result.profileMs}, total;dur=${totalMs}`
    );
    return response;
  } catch (err: any) {
    const totalMs = Math.round(performance.now() - tStart);
    console.error(`[AUTH_CALLBACK_GET_EXCEPTION] totalMs=${totalMs}`, err);
    const loginUrl = new URL("/login", origin);
    loginUrl.searchParams.set(
      "error",
      err?.message || "An unexpected error occurred during Google sign-in."
    );
    return NextResponse.redirect(loginUrl);
  }
}
