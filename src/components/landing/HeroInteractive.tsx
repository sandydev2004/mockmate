"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { ArrowRight, PlayCircle, Sparkles, ShieldCheck } from "lucide-react";

export function HeroInteractive() {
  const [registerUrl, setRegisterUrl] = useState("/register");

  useEffect(() => {
    if (typeof window !== "undefined" && window.location.search) {
      setRegisterUrl(`/register${window.location.search}`);
    }
  }, []);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
      {/* Left column: Hero Copy & CTAs */}
      <div className="lg:col-span-6 space-y-6 text-left min-w-0 animate-fade-up">
        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-accent-soft text-accent-soft-foreground border border-indigo-200 dark:border-indigo-800/80 max-w-full">
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate sm:whitespace-normal">
            Built for Indian engineering campus placements
          </span>
        </div>

        <h1 className="text-[40px] sm:text-5xl lg:text-[60px] font-extrabold tracking-tight text-foreground leading-[1.08] break-words">
          Crack your campus placement interview with{" "}
          <span className="bg-gradient-to-r from-indigo-600 to-violet-600 dark:from-indigo-400 dark:to-violet-400 bg-clip-text text-transparent">
            AI mock interviews
          </span>
        </h1>

        <p className="text-base sm:text-lg lg:text-xl text-secondary max-w-xl leading-relaxed">
          Practice DSA, Core CS and HR rounds, get instant feedback, and see exactly what to improve. In English or Hinglish.
        </p>

        <div className="space-y-3 pt-1">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <Link
              href={registerUrl}
              className="min-h-[48px] inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl font-bold text-sm sm:text-base bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white shadow-lg shadow-indigo-500/20 transition-all"
            >
              <PlayCircle className="w-5 h-5 shrink-0" />
              <span>Start your free mock interview</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </Link>

            <a
              href="#how-it-works"
              className="min-h-[48px] inline-flex items-center justify-center px-5 py-3.5 rounded-xl font-semibold text-sm sm:text-base border border-border bg-card hover:bg-muted text-foreground transition-colors"
            >
              See how it works
            </a>
          </div>

          <p className="text-xs sm:text-sm font-medium text-muted-foreground">
            1 free interview. No card needed.
          </p>
        </div>
      </div>

      {/* Right column (below on mobile): Realistic Product Mock in Browser Frame */}
      <div className="lg:col-span-6 min-w-0 animate-fade-up">
        <div className="rounded-2xl border border-border bg-card shadow-xl overflow-hidden text-left">
          {/* Browser Chrome */}
          <div className="px-4 py-3 bg-surface border-b border-border flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block shrink-0" />
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block shrink-0" />
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block shrink-0" />
              <span className="ml-2 px-2.5 py-0.5 rounded-md bg-muted border border-border text-xs font-mono text-muted-foreground truncate">
                app.mockmate
              </span>
            </div>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-accent-soft text-accent-soft-foreground border border-indigo-200 dark:border-indigo-800 shrink-0">
              Sample
            </span>
          </div>

          {/* Mock Workspace Body */}
          <div className="p-4 sm:p-5 space-y-4">
            {/* Chat with AI Interviewer */}
            <div className="p-3.5 rounded-xl bg-surface border border-border space-y-2.5">
              <div className="flex items-start gap-2.5">
                <div className="w-7 h-7 rounded-lg bg-gradient-to-tr from-indigo-600 to-violet-600 text-white flex items-center justify-center text-xs font-bold shrink-0">
                  AI
                </div>
                <div className="min-w-0 space-y-0.5">
                  <p className="text-xs font-semibold text-foreground">AI Interviewer</p>
                  <p className="text-xs text-secondary leading-relaxed">
                    Let&apos;s solve Longest Substring Without Repeating Characters. How can you achieve O(n) time?
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-2.5 pl-4">
                <div className="w-7 h-7 rounded-lg bg-muted border border-border text-foreground flex items-center justify-center text-xs font-semibold shrink-0">
                  You
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Using a sliding window with a last-seen character map so the left pointer never moves backward.
                </p>
              </div>
            </div>

            {/* Compact Code Editor */}
            <div className="rounded-xl overflow-hidden border border-slate-800 bg-slate-950 text-slate-100">
              <div className="px-3 py-2 bg-slate-900 border-b border-slate-800 flex items-center justify-between text-[11px] font-mono">
                <span className="text-slate-300">solution.cpp</span>
                <span className="text-emerald-300 font-sans font-semibold">Tests passed (Sample)</span>
              </div>
              <pre className="p-3 text-[11px] font-mono leading-relaxed overflow-x-auto text-slate-200">
                <code>
{`int lengthOfLongestSubstring(string s) {
  unordered_map<char, int> seen;
  int left = 0, best = 0;
  for (int r = 0; r < s.size(); r++) {
    if (seen.count(s[r])) left = max(left, seen[s[r]] + 1);
    seen[s[r]] = r;
    best = max(best, r - left + 1);
  }
  return best;
}`}
                </code>
              </pre>
            </div>

            {/* Compact Score Card */}
            <div className="p-3.5 rounded-xl bg-surface border border-border flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-accent-soft text-accent-soft-foreground flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Sample Evaluation Score</p>
                  <p className="text-xl font-extrabold text-foreground">84 / 100</p>
                </div>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="px-2.5 py-1 rounded-lg bg-success-soft text-success-foreground font-semibold">
                  DSA: 88%
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-accent-soft text-accent-soft-foreground font-semibold">
                  Clarity: 82%
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
