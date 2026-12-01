"use client";

import React, { useState } from "react";
import Link from "next/link";
import { AlertCircle, RefreshCw, Shield, Copy, Check } from "lucide-react";

interface AdminErrorStateProps {
  title?: string;
  error: string;
  requestId?: string;
  onRetry?: () => void;
  isRetrying?: boolean;
}

export function AdminErrorState({
  title = "Failed to Load Admin Data",
  error,
  requestId,
  onRetry,
  isRetrying = false,
}: AdminErrorStateProps) {
  const [copied, setCopied] = useState(false);

  const handleCopyRequestId = () => {
    if (!requestId) return;
    navigator.clipboard.writeText(requestId);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="w-full max-w-xl mx-auto my-6 p-6 sm:p-8 text-center bg-card border border-border rounded-xl shadow-sm space-y-4 min-w-0 break-words">
      <div className="w-11 h-11 rounded-full bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/80 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto shrink-0">
        <AlertCircle className="w-5 h-5" />
      </div>

      <div className="space-y-1.5 min-w-0">
        <h2 className="text-base font-semibold text-foreground tracking-tight break-words">{title}</h2>
        <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed max-w-md mx-auto break-words min-w-0">
          {error}
        </p>
      </div>

      {requestId && (
        <div className="inline-flex max-w-full flex-wrap items-center justify-center gap-2 px-3 py-1.5 bg-surface border border-border rounded-lg text-xs font-mono text-muted-foreground break-all">
          <span className="shrink-0">Request ID:</span>
          <span className="text-accent-text font-semibold break-all">{requestId}</span>
          <button
            type="button"
            onClick={handleCopyRequestId}
            className="p-1 hover:text-foreground transition-colors min-h-[32px] min-w-[32px] inline-flex items-center justify-center shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded"
            title="Copy Request ID"
            aria-label="Copy Request ID"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      )}

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 pt-2 w-full max-w-sm sm:max-w-md mx-auto">
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            disabled={isRetrying}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 text-xs font-semibold rounded-xl bg-muted hover:bg-border text-foreground transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRetrying ? "animate-spin" : ""}`} />
            <span>{isRetrying ? "Retrying..." : "Try Again"}</span>
          </button>
        )}

        <Link
          href="/admin/mfa"
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 text-xs font-semibold rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white transition-colors shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          <Shield className="w-3.5 h-3.5" />
          <span>Verify 2-Step Login (MFA)</span>
        </Link>
      </div>
    </div>
  );
}
