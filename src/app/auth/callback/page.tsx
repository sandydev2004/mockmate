import { redirect } from "next/navigation";
import { getSafeRedirectPath } from "@/lib/auth-guards";
import { AuthCallbackHandler } from "@/components/auth/AuthCallbackHandler";

export const dynamic = "force-dynamic";

interface CallbackPageProps {
  searchParams?: Promise<{
    code?: string;
    next?: string;
    error?: string;
    error_description?: string;
  }>;
}

export default async function AuthCallbackPage({ searchParams }: CallbackPageProps) {
  const params = searchParams ? await searchParams : {};
  const errorParam = params.error_description || params.error;

  if (errorParam) {
    console.error("[AUTH_CALLBACK_OAUTH_ERROR]", errorParam);
    redirect(`/login?error=${encodeURIComponent(errorParam)}`);
  }

  if (!params.code) {
    console.error("[AUTH_CALLBACK_NO_CODE] No authorization code found in callback query params");
    redirect(
      `/login?error=${encodeURIComponent(
        "No authorization code provided from authentication provider."
      )}`
    );
  }

  const safeNext = getSafeRedirectPath(params.next, "/dashboard");

  return <AuthCallbackHandler code={params.code} nextPath={safeNext} />;
}
