import * as React from "react";
import { createClient } from "./supabase/server";
import { createAdminClient } from "./supabase/admin";
import { headers } from "next/headers";
import { appStore } from "./store";
import { UserRole } from "@/types";

const rscCache: <T extends (...args: any[]) => any>(fn: T) => T =
  typeof (React as any).cache === "function"
    ? (React as any).cache
    : (fn) => fn;

export const AUTH_SERVER_TIMEOUT_MS = 5000;

export class AuthTimeoutError extends Error {
  constructor(message = "Authentication check timed out after 5 seconds.") {
    super(message);
    this.name = "AuthTimeoutError";
  }
}

export async function withServerTimeout<T>(
  promise: PromiseLike<T>,
  ms: number = AUTH_SERVER_TIMEOUT_MS,
  stepLabel: string = "auth_step"
): Promise<T> {
  return Promise.race([
    Promise.resolve(promise),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new AuthTimeoutError(`Server step '${stepLabel}' timed out after ${ms}ms`)), ms)
    ),
  ]);
}

export const ADMIN_EMAILS = new Set(
  [
    "sandy.dev2004@gmail.com",
    ...(process.env.ADMIN_EMAILS ? process.env.ADMIN_EMAILS.split(",") : []),
  ].map((e) => e.trim().toLowerCase())
);

export interface CurrentUser {
  id: string;
  email: string;
  full_name: string;
  credits: number;
  role: UserRole;
  is_suspended: boolean;
  email_confirmed_at?: string | null;
}

/**
 * Per-request memoized (React cache) authentication & profile resolver.
 * Guarantees AT MOST ONE supabase.auth.getUser() and ONE profiles query per request
 * across RootLayout, AdminLayout, and Server Component pages.
 */
export const getCurrentUser = rscCache(async (): Promise<CurrentUser | null> => {
  const tStart = performance.now();

  // Support local test simulation when Supabase remote URL is unreachable
  if (process.env.NODE_ENV !== "production") {
    try {
      const headersList = (await headers()) as any;
      const testRole = headersList.get("x-test-auth-role");
      const testEmail = headersList.get("x-test-auth-email");
      if (testRole || (testEmail && ADMIN_EMAILS.has(testEmail.toLowerCase()))) {
        const testId = headersList.get("x-test-auth-id") || "test-user-id";
        const p = appStore.getProfile(testId);
        const effectiveRole = (testRole as UserRole) || "super_admin";
        const isSuspended = headersList.get("x-test-auth-suspended") === "true";
        const testCreditsHeader = headersList.get("x-test-auth-credits");
        if (testCreditsHeader !== null) {
          p.credits = Number(testCreditsHeader);
        }
        return {
          id: testId,
          email: testEmail || p.email || "user@mockmate.internal",
          full_name: p.full_name || "Test User",
          credits: p.credits ?? 1,
          role: effectiveRole,
          is_suspended: isSuspended,
          email_confirmed_at: new Date().toISOString(),
        };
      }
    } catch {
      // In contexts where headers() cannot be called
    }
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !anonKey || supabaseUrl.includes("mockmate-demo")) {
    return null;
  }

  try {
    const supabase = await createClient();
    let token: string | undefined;

    try {
      const headersList = (await headers()) as any;
      const authHeader = headersList.get("authorization");
      if (authHeader && authHeader.startsWith("Bearer ")) {
        token = authHeader.substring(7).trim();
      }
    } catch {
      // In contexts where headers() cannot be called
    }

    const tUser0 = performance.now();
    const {
      data: { user },
      error: authError,
    } = await withServerTimeout(
      token ? supabase.auth.getUser(token) : supabase.auth.getUser(),
      AUTH_SERVER_TIMEOUT_MS,
      "supabase.auth.getUser"
    );
    const getUserMs = Math.round(performance.now() - tUser0);

    if (authError || !user) {
      return null;
    }

    const userEmail = (user.email || "").toLowerCase();
    const candidateName =
      user.user_metadata?.full_name ||
      user.user_metadata?.name ||
      (user.email ? user.email.split("@")[0] : "Candidate");
    const isSuperAdminEmail = Boolean(userEmail && ADMIN_EMAILS.has(userEmail));
    let effectiveRole: UserRole = isSuperAdminEmail ? "super_admin" : "user";

    // Single profile query (with 5s timeout)
    const tProf0 = performance.now();
    const { data: profile, error: profileError } = await withServerTimeout(
      supabase
        .from("profiles")
        .select("credits, full_name, role, is_suspended")
        .eq("id", user.id)
        .single(),
      AUTH_SERVER_TIMEOUT_MS,
      "profiles.select"
    );
    const profileMs = Math.round(performance.now() - tProf0);

    if (profileError) {
      console.warn("[AUTH] Profile fetch warning:", profileError.message);
      if (profileError.code === "PGRST116" || profileError.message?.includes("0 rows")) {
        try {
          const adminClient = createAdminClient();
          const { data: createdProfile } = await adminClient
            .from("profiles")
            .insert({
              id: user.id,
              email: userEmail,
              full_name: candidateName,
              credits: 1,
              role: effectiveRole,
            })
            .select("credits, full_name, role, is_suspended")
            .maybeSingle();
          if (createdProfile) {
            return {
              id: user.id,
              email: user.email || "",
              full_name: createdProfile.full_name || candidateName,
              credits: createdProfile.credits ?? 1,
              role: (createdProfile.role as UserRole) || effectiveRole,
              is_suspended: !!createdProfile.is_suspended,
              email_confirmed_at: user.email_confirmed_at,
            };
          }
        } catch (insertErr) {
          console.warn("[AUTH] Auto-create missing profile exception:", insertErr);
        }
      }
    }

    effectiveRole = isSuperAdminEmail
      ? "super_admin"
      : ((profile?.role as UserRole) || "user");
    const finalCandidateName = profile?.full_name || candidateName;

    // Background role sync if super_admin email isn't synced yet in DB
    if (isSuperAdminEmail && profile && profile.role !== "super_admin") {
      try {
        const adminClient = createAdminClient();
        adminClient
          .from("profiles")
          .update({ role: "super_admin" })
          .eq("id", user.id)
          .then(
            ({ error }: any) => {
              if (error) {
                console.warn("[AUTH] Auto-promote profile warning:", error.message);
              }
            },
            (e: any) => console.warn("[AUTH] Auto-promote profile exception:", e)
          );
      } catch {
        // Safe fallback
      }
    }

    const totalMs = Math.round(performance.now() - tStart);
    if (isAdminOrElevated(effectiveRole)) {
      console.log(
        `[ADMIN_AUTH_TIMING] step=getCurrentUser getUserMs=${getUserMs} profileMs=${profileMs} totalMs=${totalMs} role=${effectiveRole}`
      );
    }

    return {
      id: user.id,
      email: user.email || "",
      full_name: finalCandidateName,
      credits: profile?.credits ?? 1,
      role: effectiveRole,
      is_suspended: !!profile?.is_suspended,
      email_confirmed_at: user.email_confirmed_at,
    };
  } catch (err: any) {
    if (err?.digest === "DYNAMIC_SERVER_USAGE") {
      throw err;
    }
    if (err instanceof AuthTimeoutError) {
      throw err;
    }
    console.error("[AUTH] Error resolving user session:", err?.message || err);
    return null;
  }
});

function isAdminOrElevated(role: UserRole): boolean {
  return role === "support" || role === "admin" || role === "super_admin";
}
