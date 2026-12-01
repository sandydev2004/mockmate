import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

function hasSupabaseAuthCookie(request: NextRequest): boolean {
  return request.cookies.getAll().some(
    (c) =>
      (c.name.startsWith("sb-") && c.name.includes("auth-token")) ||
      c.name === "sb-access-token"
  );
}

export async function middleware(request: NextRequest) {
  const rawPathname = request.nextUrl.pathname;

  // Skip static assets defensively if matched
  if (
    rawPathname.startsWith("/_next") ||
    rawPathname === "/favicon.ico" ||
    /\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js)$/i.test(rawPathname)
  ) {
    return NextResponse.next();
  }

  // Canonicalize trailing slash on /admin/ -> /admin (single redirect, no loops)
  if (rawPathname === "/admin/") {
    const canonicalUrl = new URL("/admin", request.url);
    canonicalUrl.search = request.nextUrl.search;
    return NextResponse.redirect(canonicalUrl, 308);
  }

  const pathname =
    rawPathname.length > 1 && rawPathname.endsWith("/")
      ? rawPathname.slice(0, -1)
      : rawPathname;

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-mockmate-path", pathname);

  // Skip expensive work on Next.js RSC prefetch probes
  const isRscPrefetch =
    request.headers.get("next-router-prefetch") === "1" ||
    request.headers.get("purpose") === "prefetch";

  let response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
  response.headers.set("x-mockmate-path", pathname);

  if (isRscPrefetch) {
    return response;
  }

  // Support local test simulation in development
  if (process.env.NODE_ENV !== "production" && request.headers.get("x-test-auth-role")) {
    return response;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey || supabaseUrl.includes("mockmate-demo")) {
    return response;
  }

  // Fast cookie-only check for /admin and /admin/mfa (no slow remote getUser() network call in middleware)
  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    if (!hasSupabaseAuthCookie(request)) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("redirect", pathname);
      return NextResponse.redirect(loginUrl);
    }
    return response;
  }

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: Array<{ name: string; value: string; options?: any }>) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({
          request: {
            headers: requestHeaders,
          },
        });
        response.headers.set("x-mockmate-path", pathname);
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set({ name, value, ...options })
        );
      },
    },
  });

  // Lightweight local cookie/session check in middleware; full verification happens in Server Components / API routes
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const user = session?.user ?? null;

  const isProtectedPath =
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/interview") ||
    pathname.startsWith("/progress") ||
    pathname.startsWith("/resume-tailor");

  const isAuthPath =
    pathname === "/login" ||
    pathname === "/register" ||
    pathname === "/forgot-password" ||
    pathname === "/reset-password";

  if (isProtectedPath) {
    if (!user) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("redirect", pathname);
      return NextResponse.redirect(loginUrl);
    }

    const isGoogleUser =
      user.app_metadata?.provider === "google" ||
      user.app_metadata?.providers?.includes("google") ||
      user.identities?.some((i: any) => i.provider === "google");
    const isEmailVerified = Boolean(user.email_confirmed_at || isGoogleUser);

    if (!isEmailVerified) {
      const verifyUrl = new URL("/verify-email", request.url);
      if (user.email) {
        verifyUrl.searchParams.set("email", user.email);
      }
      return NextResponse.redirect(verifyUrl);
    }
  }

  const isGoogleUser =
    user?.app_metadata?.provider === "google" ||
    user?.app_metadata?.providers?.includes("google") ||
    user?.identities?.some((i: any) => i.provider === "google");
  const isEmailVerified = Boolean(user?.email_confirmed_at || isGoogleUser);

  if (isAuthPath && user && isEmailVerified) {
    const rawRedirect =
      request.nextUrl.searchParams.get("redirect") ||
      request.nextUrl.searchParams.get("next");
    const target =
      rawRedirect && rawRedirect.startsWith("/") && !rawRedirect.startsWith("//")
        ? rawRedirect
        : "/dashboard";
    return NextResponse.redirect(new URL(target, request.url));
  }

  return response;
}

export const config = {
  matcher: [
    "/dashboard",
    "/dashboard/:path*",
    "/interview",
    "/interview/:path*",
    "/progress",
    "/progress/:path*",
    "/resume-tailor",
    "/resume-tailor/:path*",
    "/login",
    "/register",
    "/forgot-password",
    "/reset-password",
    "/verify-email",
    "/admin",
    "/admin/:path*",
  ],
};
