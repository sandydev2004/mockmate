"use client";

import React, { useEffect, useRef, useState } from "react";
import { ShieldCheck, AlertCircle, X } from "lucide-react";
import { getAdminClientHeaders, setAdminStepUpToken } from "@/lib/admin-fetch";
import { ButtonLoading } from "@/components/loading";

interface StepUpTotpModalProps {
  open: boolean;
  title?: string;
  description?: string;
  onClose: () => void;
  onVerified: (stepUpToken: string) => void;
}

export function StepUpTotpModal({
  open,
  title = "Confirm With Authenticator",
  description = "This sensitive action requires a fresh 6-digit code from Google Authenticator (valid for 5 minutes).",
  onClose,
  onVerified,
}: StepUpTotpModalProps) {
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setCode("");
      setError(null);
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = code.replace(/\D/g, "").trim();
    if (!/^\d{6}$/.test(clean)) {
      setError("Please enter the 6-digit authenticator code.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/auth/step-up", {
        method: "POST",
        headers: getAdminClientHeaders({
          "Content-Type": "application/json",
        }),
        body: JSON.stringify({ code: clean }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Invalid authenticator code");
      }

      if (data.stepUpToken) {
        setAdminStepUpToken(data.stepUpToken);
      }
      onVerified(data.stepUpToken || "");
    } catch (err: any) {
      setError(err?.message || "Verification failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stepup-modal-title"
    >
      <div className="w-full max-w-md bg-card border border-border rounded-xl p-6 shadow-xl space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-accent-soft text-accent-text flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 id="stepup-modal-title" className="text-base font-bold text-foreground">
                {title}
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
                {description}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/80 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="stepup-totp-input" className="block text-xs font-semibold text-foreground mb-1.5">
              6-digit Google Authenticator code
            </label>
            <input
              ref={inputRef}
              id="stepup-totp-input"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => {
                setCode(e.target.value.replace(/\D/g, "").slice(0, 6));
                if (error) setError(null);
              }}
              onPaste={(e) => {
                const digits = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
                if (digits) {
                  e.preventDefault();
                  setCode(digits);
                  if (error) setError(null);
                }
              }}
              placeholder="123456"
              className="w-full bg-surface border border-input rounded-xl p-3 text-center text-xl font-mono tracking-widest text-foreground placeholder-muted-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold bg-muted hover:bg-border text-foreground transition-colors"
            >
              Cancel
            </button>
            <ButtonLoading
              type="submit"
              loading={submitting}
              loadingText="Verifying..."
              disabled={code.length < 6}
              className="min-h-[40px] px-5 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white transition-colors"
            >
              Verify &amp; Continue
            </ButtonLoading>
          </div>
        </form>
      </div>
    </div>
  );
}
