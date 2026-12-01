"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, ShieldCheck } from "lucide-react";
import { Spinner } from "@/components/loading";

interface AuthCallbackHandlerProps {
  code: string;
  nextPath: string;
}

export function AuthCallbackHandler({ code, nextPath }: AuthCallbackHandlerProps) {
  const startedRef = useRef(false);
  const [statusMessage, setStatusMessage] = useState("Signing you in...");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);

    async function completeSignIn() {
      try {
        const res = await fetch("/api/auth/callback", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code, next: nextPath }),
          signal: controller.signal,
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.success) {
          const msg =
            data?.error ||
            "Could not complete Google sign-in. Please try logging in again.";
          setError(msg);
          setStatusMessage("Sign-in failed");
          window.location.replace(`/login?error=${encodeURIComponent(msg)}`);
          return;
        }

        window.dispatchEvent(new Event("auth-state-change"));
        window.location.replace(data.redirectTo || nextPath || "/dashboard");
      } catch (err: any) {
        const msg =
          err?.name === "AbortError"
            ? "Sign-in request timed out. Please try again."
            : err?.message || "Unexpected error during sign-in.";
        setError(msg);
        window.location.replace(`/login?error=${encodeURIComponent(msg)}`);
      } finally {
        clearTimeout(timeoutId);
      }
    }

    completeSignIn();

    return () => {
      clearTimeout(timeoutId);
      controller.abort();
    };
  }, [code, nextPath]);

  return (
    <div className="min-h-[70vh] flex items-center justify-center p-4 bg-background text-foreground">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 shadow-xl text-center space-y-5">
        <div className="w-12 h-12 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto">
          {error ? <AlertCircle className="w-6 h-6 text-rose-500" /> : <ShieldCheck className="w-6 h-6" />}
        </div>

        <div className="space-y-1.5">
          <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
            {statusMessage}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {error
              ? error
              : "Completing your Google authentication and preparing your MockMate workspace."}
          </p>
        </div>

        {!error ? (
          <div className="py-2 flex justify-center" role="status" aria-busy="true">
            <Spinner size="lg" className="text-indigo-600 dark:text-indigo-400" />
          </div>
        ) : (
          <div className="pt-2">
            <Link
              href={`/login?error=${encodeURIComponent(error)}`}
              className="inline-flex items-center justify-center min-h-[44px] px-5 py-2.5 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors"
            >
              Return to Login
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
