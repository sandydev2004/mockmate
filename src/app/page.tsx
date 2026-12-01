import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { CREDIT_PACKS } from "@/lib/razorpay";
import { HeroInteractive } from "@/components/landing/HeroInteractive";
import { FaqAccordion } from "@/components/landing/FaqAccordion";
import { StickyMobileCTA } from "@/components/landing/StickyMobileCTA";
import { SocialProofSection } from "@/components/landing/SocialProofSection";
import {
  Sparkles,
  Target,
  ShieldCheck,
  Code2,
  FileText,
  ArrowRight,
  CheckCircle2,
  Award,
  BarChart3,
  Lock,
  Cpu,
  MessageSquare,
  Briefcase,
  Layers,
} from "lucide-react";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "MockMate — AI Mock Interviews for Indian Campus Placements",
  description:
    "Practice DSA, Core CS and HR rounds, get instant feedback, and see exactly what to improve. In English or Hinglish.",
  openGraph: {
    title: "MockMate — AI Mock Interviews for Indian Campus Placements",
    description:
      "Practice DSA coding with a live code runner, CS fundamentals, system design basics, and HR rounds. 1 free interview credit on signup.",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "MockMate — AI Mock Interviews for Campus Placements",
    description:
      "Practice DSA, Core CS and HR rounds with instant feedback in English or Hinglish.",
  },
};

export default async function LandingPage() {
  // Redirect authenticated visitors straight to their dashboard
  const user = await getCurrentUser();
  if (user) {
    redirect("/dashboard");
  }

  const paymentsEnabled = process.env.PAYMENTS_ENABLED === "true";
  const starterPack = CREDIT_PACKS.starter;
  const proPack = CREDIT_PACKS.pro;

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      {/* 2. HERO SECTION */}
      <section className="py-12 sm:py-16 lg:py-24 border-b border-border bg-background">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <HeroInteractive />
        </div>
      </section>

      {/* 3. WHY MOCKMATE (3 CARDS) */}
      <section className="py-16 sm:py-20 bg-surface border-b border-border">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-12 space-y-3">
            <span className="inline-block px-3 py-1 rounded-full text-xs font-semibold uppercase tracking-wider bg-accent-soft text-accent-soft-foreground">
              Why MockMate
            </span>
            <h2 className="text-2xl sm:text-4xl font-bold tracking-tight text-foreground">
              Built for focused placement preparation
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="p-6 rounded-2xl bg-card border border-border shadow-sm space-y-3">
              <div className="w-11 h-11 rounded-xl bg-accent-soft text-accent-soft-foreground flex items-center justify-center">
                <Target className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-bold text-foreground">Real interview rounds</h3>
              <p className="text-sm text-secondary leading-relaxed">
                Rehearse DSA coding, Core CS (OS, DBMS, CN), system design basics, and HR rounds styled after campus hiring drives.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-card border border-border shadow-sm space-y-3">
              <div className="w-11 h-11 rounded-xl bg-accent-soft text-accent-soft-foreground flex items-center justify-center">
                <BarChart3 className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-bold text-foreground">Instant, specific feedback</h3>
              <p className="text-sm text-secondary leading-relaxed">
                Get structured scores, strengths, and concrete improvement tips on your code complexity and explanation right after finishing.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-card border border-border shadow-sm space-y-3">
              <div className="w-11 h-11 rounded-xl bg-success-soft text-success-foreground flex items-center justify-center">
                <Sparkles className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-bold text-foreground">Practice without pressure</h3>
              <p className="text-sm text-secondary leading-relaxed">
                Use relaxed Practice mode with no camera at your own pace, or switch to Proctored mode when you want test-day discipline.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 4. HOW IT WORKS (3 NUMBERED STEPS) */}
      <section
        id="how-it-works"
        className="py-16 sm:py-24 bg-background border-b border-border scroll-mt-20"
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-14 space-y-3">
            <span className="inline-block px-3 py-1 rounded-full text-xs font-semibold uppercase tracking-wider bg-accent-soft text-accent-soft-foreground">
              How it works
            </span>
            <h2 className="text-2xl sm:text-4xl font-bold tracking-tight text-foreground">
              Ready for your next drive in three steps
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 sm:gap-8">
            <div className="p-6 rounded-2xl bg-card border border-border shadow-sm flex flex-col space-y-4">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-600 to-violet-600 text-white font-bold flex items-center justify-center text-base shadow-sm">
                1
              </div>
              <h3 className="text-lg font-bold text-foreground">
                Choose role, company style and difficulty
              </h3>
              <p className="text-sm text-secondary leading-relaxed">
                Select your target role, round focus, difficulty level, and optional resume upload to tailor the interview questions.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-card border border-border shadow-sm flex flex-col space-y-4">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-600 to-violet-600 text-white font-bold flex items-center justify-center text-base shadow-sm">
                2
              </div>
              <h3 className="text-lg font-bold text-foreground">
                Take the interview (chat, code, optional voice)
              </h3>
              <p className="text-sm text-secondary leading-relaxed">
                Answer via chat or voice in English or Hinglish, solve coding tasks in the integrated editor, and respond to follow-ups.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-card border border-border shadow-sm flex flex-col space-y-4">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-600 to-violet-600 text-white font-bold flex items-center justify-center text-base shadow-sm">
                3
              </div>
              <h3 className="text-lg font-bold text-foreground">
                Get your score and improvement report
              </h3>
              <p className="text-sm text-secondary leading-relaxed">
                Inspect your overall score breakdown, review strengths, and follow actionable recommendations before your actual placement interview.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 5. ROUNDS COVERED */}
      <section
        id="features"
        className="py-16 sm:py-24 bg-surface border-b border-border scroll-mt-20"
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-14 space-y-3">
            <span className="inline-block px-3 py-1 rounded-full text-xs font-semibold uppercase tracking-wider bg-accent-soft text-accent-soft-foreground">
              Rounds covered
            </span>
            <h2 className="text-2xl sm:text-4xl font-bold tracking-tight text-foreground">
              Complete technical &amp; HR round coverage
            </h2>
            <p className="text-sm sm:text-base text-secondary">
              Everything you need to practice across coding tests, core concepts, and resume deep-dives.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            <div className="p-6 rounded-2xl bg-card border border-border shadow-sm space-y-3">
              <div className="w-10 h-10 rounded-xl bg-accent-soft text-accent-soft-foreground flex items-center justify-center">
                <Code2 className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-bold text-foreground">
                DSA and coding with a code runner
              </h3>
              <p className="text-sm text-secondary leading-relaxed">
                Write, execute, and verify algorithmic solutions against test cases while explaining time and space complexity.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-card border border-border shadow-sm space-y-3">
              <div className="w-10 h-10 rounded-xl bg-accent-soft text-accent-soft-foreground flex items-center justify-center">
                <Cpu className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-bold text-foreground">
                CS fundamentals (OS, DBMS, CN)
              </h3>
              <p className="text-sm text-secondary leading-relaxed">
                Test your understanding of deadlocks, normalization, indexing, SQL joins, TCP/IP, and OOP principles.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-card border border-border shadow-sm space-y-3">
              <div className="w-10 h-10 rounded-xl bg-accent-soft text-accent-soft-foreground flex items-center justify-center">
                <Layers className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-bold text-foreground">System design basics</h3>
              <p className="text-sm text-secondary leading-relaxed">
                Practice foundational HLD and LLD trade-offs including caching, database scaling, and API structure.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-card border border-border shadow-sm space-y-3">
              <div className="w-10 h-10 rounded-xl bg-accent-soft text-accent-soft-foreground flex items-center justify-center">
                <MessageSquare className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-bold text-foreground">
                HR and behavioural (STAR)
              </h3>
              <p className="text-sm text-secondary leading-relaxed">
                Rehearse teamwork, conflict resolution, project ownership, and placement fit questions using STAR structure.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-card border border-border shadow-sm space-y-3">
              <div className="w-10 h-10 rounded-xl bg-accent-soft text-accent-soft-foreground flex items-center justify-center">
                <Briefcase className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-bold text-foreground">Resume-based questions</h3>
              <p className="text-sm text-secondary leading-relaxed">
                Upload your PDF resume to get realistic cross-questions based on your own projects, stack, and internships.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-card border border-border shadow-sm space-y-3">
              <div className="w-10 h-10 rounded-xl bg-accent-soft text-accent-soft-foreground flex items-center justify-center">
                <FileText className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-bold text-foreground">
                Resume tailoring for a job description
              </h3>
              <p className="text-sm text-secondary leading-relaxed">
                Compare your resume against a target job description to surface missing keywords and strengthen bullet points.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 6. SAMPLE REPORT PREVIEW */}
      <section
        id="sample-report"
        className="py-16 sm:py-24 bg-background border-b border-border scroll-mt-20"
      >
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-12 space-y-3">
            <span className="inline-block px-3 py-1 rounded-full text-xs font-semibold uppercase tracking-wider bg-accent-soft text-accent-soft-foreground">
              Sample report
            </span>
            <h2 className="text-2xl sm:text-4xl font-bold tracking-tight text-foreground">
              See what your feedback report includes
            </h2>
            <p className="text-sm sm:text-base text-secondary">
              Every completed interview generates a clear scorecard, highlights your strengths, and gives specific next steps.
            </p>
          </div>

          <div className="rounded-2xl border border-border bg-card shadow-lg p-5 sm:p-8 space-y-6">
            {/* Report Header */}
            <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-border">
              <div className="space-y-1 min-w-0">
                <span className="inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold bg-success-soft text-success-foreground uppercase tracking-wide">
                  Sample report
                </span>
                <h3 className="text-lg sm:text-xl font-bold text-foreground">
                  SDE Mock Interview — DSA &amp; Core CS
                </h3>
                <p className="text-xs sm:text-sm text-muted-foreground">
                  Practice Round • Medium Difficulty
                </p>
              </div>

              <div className="flex items-center gap-3 bg-surface px-5 py-3 rounded-xl border border-border">
                <div>
                  <div className="text-xs text-muted-foreground font-medium">Composite Score</div>
                  <div className="text-2xl font-extrabold text-foreground">84 / 100</div>
                </div>
                <Award className="w-7 h-7 text-accent-text shrink-0" />
              </div>
            </div>

            {/* Category Scores */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl bg-surface border border-border space-y-2">
                <div className="text-xs font-medium text-muted-foreground">Problem Solving &amp; DSA</div>
                <div className="text-lg font-bold text-foreground">88%</div>
                <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
                  <div className="w-[88%] h-full bg-emerald-600 dark:bg-emerald-400 rounded-full" />
                </div>
              </div>

              <div className="p-4 rounded-xl bg-surface border border-border space-y-2">
                <div className="text-xs font-medium text-muted-foreground">Core CS Clarity</div>
                <div className="text-lg font-bold text-foreground">82%</div>
                <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
                  <div className="w-[82%] h-full bg-indigo-600 dark:bg-indigo-400 rounded-full" />
                </div>
              </div>

              <div className="p-4 rounded-xl bg-surface border border-border space-y-2">
                <div className="text-xs font-medium text-muted-foreground">Communication</div>
                <div className="text-lg font-bold text-foreground">81%</div>
                <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
                  <div className="w-[81%] h-full bg-violet-600 dark:bg-violet-400 rounded-full" />
                </div>
              </div>
            </div>

            {/* Strengths & Three Improvement Tips */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="p-5 rounded-xl bg-surface border border-border space-y-3">
                <h4 className="text-sm font-bold text-foreground uppercase tracking-wider">
                  Strengths
                </h4>
                <ul className="space-y-2.5 text-sm text-secondary">
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-success-foreground shrink-0 mt-0.5" />
                    <span>Identified optimal sliding window approach instead of O(n²) brute force.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-success-foreground shrink-0 mt-0.5" />
                    <span>Explained DBMS indexing trade-offs clearly with concrete examples.</span>
                  </li>
                </ul>
              </div>

              <div className="p-5 rounded-xl bg-surface border border-border space-y-3">
                <h4 className="text-sm font-bold text-foreground uppercase tracking-wider">
                  3 Improvement Tips
                </h4>
                <ol className="space-y-2.5 text-sm text-secondary">
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-accent-soft text-accent-soft-foreground text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <span>State time and space complexity upfront before writing code.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-accent-soft text-accent-soft-foreground text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <span>Dry-run empty array and duplicate-element edge cases out loud.</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-accent-soft text-accent-soft-foreground text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                      3
                    </span>
                    <span>Quantify project outcomes when answering behavioural questions with STAR.</span>
                  </li>
                </ol>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 7. PRIVACY AND FAIRNESS */}
      <section
        id="privacy"
        className="py-16 sm:py-24 bg-surface border-b border-border scroll-mt-20"
      >
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-12 space-y-3">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-success-soft text-success-foreground">
              <Lock className="w-3.5 h-3.5" />
              <span>Privacy &amp; fairness</span>
            </div>
            <h2 className="text-2xl sm:text-4xl font-bold tracking-tight text-foreground">
              Designed with student privacy in mind
            </h2>
            <p className="text-sm sm:text-base text-secondary">
              Clear rules on how camera checks, practice sessions, and your interview data work.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="p-5 rounded-2xl bg-card border border-border shadow-sm flex items-start gap-3.5">
              <ShieldCheck className="w-5 h-5 text-accent-text shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm sm:text-base font-bold text-foreground">
                  Camera is optional and only used in Proctored mode
                </h3>
                <p className="text-xs sm:text-sm text-secondary mt-1 leading-relaxed">
                  Enable Proctored mode only when you want to rehearse strict assessment conditions.
                </p>
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-card border border-border shadow-sm flex items-start gap-3.5">
              <Lock className="w-5 h-5 text-success-foreground shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm sm:text-base font-bold text-foreground">
                  Video stays on your device
                </h3>
                <p className="text-xs sm:text-sm text-secondary mt-1 leading-relaxed">
                  Camera presence checks run locally in your browser; video is never uploaded or stored on our servers.
                </p>
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-card border border-border shadow-sm flex items-start gap-3.5">
              <Sparkles className="w-5 h-5 text-accent-text shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm sm:text-base font-bold text-foreground">
                  Practice mode needs no camera
                </h3>
                <p className="text-xs sm:text-sm text-secondary mt-1 leading-relaxed">
                  Switch to Practice mode before starting an interview for a completely camera-free session.
                </p>
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-card border border-border shadow-sm flex items-start gap-3.5">
              <CheckCircle2 className="w-5 h-5 text-success-foreground shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm sm:text-base font-bold text-foreground">
                  You control your data
                </h3>
                <p className="text-xs sm:text-sm text-secondary mt-1 leading-relaxed">
                  You can delete your interview data from your dashboard / account settings whenever you choose.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 8. PRICING */}
      <section
        id="pricing"
        className="py-16 sm:py-24 bg-background border-b border-border scroll-mt-20"
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-14 space-y-3">
            <span className="inline-block px-3 py-1 rounded-full text-xs font-semibold uppercase tracking-wider bg-accent-soft text-accent-soft-foreground">
              Pricing in INR (₹)
            </span>
            <h2 className="text-2xl sm:text-4xl font-bold tracking-tight text-foreground">
              Start free, pay only for extra packs
            </h2>
            <p className="text-sm sm:text-base text-secondary">
              One free mock interview on signup. No subscriptions or hidden renewals.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 sm:gap-8 items-stretch">
            {/* Free Interview */}
            <div className="flex flex-col p-6 sm:p-8 rounded-2xl bg-card border border-border shadow-sm">
              <div className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                Free Interview
              </div>
              <div className="mt-4 flex items-baseline gap-1.5">
                <span className="text-4xl font-extrabold text-foreground">₹0</span>
                <span className="text-sm text-muted-foreground">/ 1 free credit</span>
              </div>
              <p className="text-sm text-secondary mt-2">
                Full mock interview + instant evaluation report to try MockMate before your drive.
              </p>

              <ul className="mt-6 space-y-3 text-sm text-secondary flex-1">
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-success-foreground shrink-0 mt-0.5" />
                  <span>1 complete mock interview credit</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-success-foreground shrink-0 mt-0.5" />
                  <span>DSA code runner, CS fundamentals, or HR</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-success-foreground shrink-0 mt-0.5" />
                  <span>Practice or Proctored mode</span>
                </li>
              </ul>

              <div className="mt-8 pt-4 border-t border-border">
                <Link
                  href="/register"
                  className="min-h-[44px] w-full flex items-center justify-center py-2.5 px-4 rounded-xl font-semibold text-sm bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white transition-all shadow-sm"
                >
                  Start free interview
                </Link>
              </div>
            </div>

            {/* Starter Pack */}
            <div className="flex flex-col p-6 sm:p-8 rounded-2xl bg-card border-2 border-indigo-600 dark:border-indigo-500 shadow-lg relative">
              <div className="text-xs font-bold text-accent-text uppercase tracking-wider">
                {starterPack.name}
              </div>
              <div className="mt-4 flex items-baseline gap-1.5">
                <span className="text-4xl font-extrabold text-foreground">₹{starterPack.price}</span>
                <span className="text-sm text-muted-foreground">one-time</span>
              </div>
              <p className="text-sm text-secondary mt-2">{starterPack.description}</p>

              <ul className="mt-6 space-y-3 text-sm text-secondary flex-1">
                {starterPack.features.map((feat) => (
                  <li key={feat} className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-success-foreground shrink-0 mt-0.5" />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>

              <div className="mt-8 pt-4 border-t border-border">
                {paymentsEnabled ? (
                  <Link
                    href="/pricing?pack=starter"
                    className="min-h-[44px] w-full flex items-center justify-center py-2.5 px-4 rounded-xl font-semibold text-sm bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white transition-all shadow-sm"
                  >
                    Buy {starterPack.credits} interviews — ₹{starterPack.price}
                  </Link>
                ) : (
                  <span className="min-h-[44px] w-full flex items-center justify-center py-2.5 px-4 rounded-xl font-semibold text-sm bg-muted text-muted-foreground border border-border">
                    Coming soon
                  </span>
                )}
              </div>
            </div>

            {/* Placement Pro Pack */}
            <div className="flex flex-col p-6 sm:p-8 rounded-2xl bg-card border border-border shadow-sm">
              <div className="text-xs font-bold text-accent-text uppercase tracking-wider">
                {proPack.name}
              </div>
              <div className="mt-4 flex items-baseline gap-1.5">
                <span className="text-4xl font-extrabold text-foreground">₹{proPack.price}</span>
                <span className="text-sm text-muted-foreground">one-time</span>
              </div>
              <p className="text-sm text-secondary mt-2">{proPack.description}</p>

              <ul className="mt-6 space-y-3 text-sm text-secondary flex-1">
                {proPack.features.map((feat) => (
                  <li key={feat} className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-success-foreground shrink-0 mt-0.5" />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>

              <div className="mt-8 pt-4 border-t border-border">
                {paymentsEnabled ? (
                  <Link
                    href="/pricing?pack=pro"
                    className="min-h-[44px] w-full flex items-center justify-center py-2.5 px-4 rounded-xl font-semibold text-sm bg-foreground text-background hover:opacity-90 transition-opacity"
                  >
                    Buy {proPack.credits} interviews — ₹{proPack.price}
                  </Link>
                ) : (
                  <span className="min-h-[44px] w-full flex items-center justify-center py-2.5 px-4 rounded-xl font-semibold text-sm bg-muted text-muted-foreground border border-border">
                    Coming soon
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Optional real social proof (omitted cleanly when empty) */}
      <SocialProofSection />

      {/* 9. FAQ ACCORDION */}
      <section
        id="faq"
        className="py-16 sm:py-24 bg-surface border-b border-border scroll-mt-20"
      >
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-12 space-y-3">
            <span className="inline-block px-3 py-1 rounded-full text-xs font-semibold uppercase tracking-wider bg-accent-soft text-accent-soft-foreground">
              FAQ
            </span>
            <h2 className="text-2xl sm:text-4xl font-bold tracking-tight text-foreground">
              Frequently asked questions
            </h2>
            <p className="text-sm sm:text-base text-secondary">
              Clear answers about free credits, camera privacy, resume safety, and Hinglish support.
            </p>
          </div>

          <FaqAccordion />
        </div>
      </section>

      {/* 10. FINAL CALL-TO-ACTION BAND */}
      <section className="py-16 sm:py-24 bg-background">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-6">
          <h2 className="text-2xl sm:text-4xl font-bold tracking-tight text-foreground">
            Ready to practice for your campus placement?
          </h2>
          <p className="text-secondary max-w-xl mx-auto text-base sm:text-lg leading-relaxed">
            Take your first AI mock interview in English or Hinglish and get an instant breakdown of what to sharpen next.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-1">
            <Link
              href="/register"
              className="min-h-[48px] w-full sm:w-auto px-8 py-3.5 rounded-xl font-bold text-base bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white transition-all inline-flex items-center justify-center gap-2 shadow-lg shadow-indigo-500/20"
            >
              <span>Start your free mock interview</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </Link>
          </div>

          <p className="text-xs sm:text-sm text-muted-foreground">
            1 free interview. No card needed.
          </p>
        </div>
      </section>

      {/* Sticky Mobile CTA after hero */}
      <StickyMobileCTA />
    </div>
  );
}
