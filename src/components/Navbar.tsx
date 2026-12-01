"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ThemeToggle } from "./ThemeToggle";
import { Spinner } from "@/components/loading";
import { isAdminRole } from "@/lib/admin-permissions";
import {
  Sparkles,
  Zap,
  BarChart3,
  FileText,
  PlayCircle,
  Menu,
  X,
  CreditCard,
  User,
  LogOut,
  ShieldCheck,
  HelpCircle,
  Layers,
} from "lucide-react";

export interface NavbarProps {
  initialRole?: string | null;
  initialUser?: {
    full_name?: string | null;
    email?: string | null;
    credits?: number | null;
    role?: string | null;
  } | null;
}

export function Navbar({ initialRole = null, initialUser = null }: NavbarProps = {}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [credits, setCredits] = useState<number | null>(initialUser?.credits ?? null);
  const [userName, setUserName] = useState<string | null>(initialUser?.full_name ?? null);
  const [userEmail, setUserEmail] = useState<string | null>(initialUser?.email ?? null);
  const [userRole, setUserRole] = useState<string | null>(initialRole ?? initialUser?.role ?? null);
  const [loggingOut, setLoggingOut] = useState(false);

  const isLoggedIn = Boolean(userName || userEmail);

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 10);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (pathname?.startsWith("/admin")) return;
    let isMounted = true;
    const fetchSession = async () => {
      try {
        const res = await fetch("/api/auth/session");
        const data = await res.json();
        if (!isMounted) return;
        if (data.user) {
          setCredits(typeof data.user.credits === "number" ? data.user.credits : 0);
          setUserName(data.user.full_name || data.user.email?.split("@")[0] || null);
          setUserEmail(data.user.email);
          setUserRole(data.user.role || "user");
        } else {
          setCredits(null);
          setUserName(null);
          setUserEmail(null);
          setUserRole(null);
        }
      } catch {
        if (!isMounted) return;
        setCredits(null);
        setUserName(null);
        setUserEmail(null);
        setUserRole(null);
      }
    };

    fetchSession();

    const handleAuthChange = () => fetchSession();
    window.addEventListener("auth-state-change", handleAuthChange);

    return () => {
      isMounted = false;
      window.removeEventListener("auth-state-change", handleAuthChange);
    };
  }, [pathname]);

  // Avoid double headers: Never render the candidate navbar on /admin routes (keep after all hooks)
  if (pathname?.startsWith("/admin")) {
    return null;
  }

  const handleLogout = async () => {
    try {
      setLoggingOut(true);
      setCredits(null);
      setUserName(null);
      setUserEmail(null);
      setUserRole(null);
      try {
        localStorage.removeItem("mockmate_user");
        localStorage.removeItem("mockmate_credits");
        localStorage.removeItem("mockmate_profile");
        sessionStorage.clear();
      } catch {}
      window.dispatchEvent(new Event("auth-state-change"));
      await fetch("/api/auth/logout", { method: "POST" });
      router.push("/login");
      router.refresh();
    } catch (err) {
      console.warn("Logout failed:", err);
    } finally {
      setLoggingOut(false);
    }
  };

  const loggedInNavLinks = [
    { href: "/dashboard", label: "Dashboard", icon: BarChart3 },
    { href: "/interview/setup", label: "New Interview", icon: PlayCircle },
    { href: "/resume-tailor", label: "Resume Tailor", icon: FileText },
    { href: "/progress", label: "Progress", icon: BarChart3 },
    { href: "/pricing", label: "Pricing", icon: CreditCard },
  ];

  const loggedOutNavLinks = [
    { href: "/#how-it-works", label: "How it works", icon: HelpCircle },
    { href: "/#features", label: "Features", icon: Layers },
    { href: "/#pricing", label: "Pricing", icon: CreditCard },
    { href: "/#faq", label: "FAQ", icon: HelpCircle },
  ];

  const navLinks = isLoggedIn ? loggedInNavLinks : loggedOutNavLinks;

  const headerChromeClass = scrolled
    ? "bg-card border-b border-border shadow-sm"
    : "bg-background/95 backdrop-blur-md border-b border-border/60";

  return (
    <header className={`sticky top-0 z-50 transition-colors duration-200 ${headerChromeClass}`}>
      <nav aria-label="Primary navigation" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 gap-3">
          {/* Logo */}
          <div className="flex items-center gap-2.5 shrink-0">
            <Link href="/" className="flex items-center gap-2 font-bold text-xl tracking-tight">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-indigo-600 to-violet-600 flex items-center justify-center text-white shadow-md shadow-indigo-500/20">
                <Sparkles className="w-5 h-5" />
              </div>
              <span className="bg-gradient-to-r from-indigo-600 to-violet-600 dark:from-indigo-400 dark:to-violet-400 bg-clip-text text-transparent">
                MockMate
              </span>
            </Link>
          </div>

          {/* Desktop Nav Links */}
          <div className="hidden xl:flex items-center gap-1">
            {navLinks.map((link) => {
              const isActive = pathname === link.href;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={`px-3 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
                    isActive
                      ? "text-accent-text bg-accent-soft"
                      : "text-secondary hover:text-foreground hover:bg-muted"
                  }`}
                >
                  {link.label}
                </Link>
              );
            })}
          </div>

          {/* Right Action Items */}
          <div className="hidden xl:flex items-center gap-2.5 shrink-0">
            {isLoggedIn && (
              <>
                {isAdminRole(userRole) ? (
                  <div
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-accent-soft text-accent-soft-foreground border border-border whitespace-nowrap"
                    title="Admin account: unlimited interview access"
                  >
                    <Zap className="w-3.5 h-3.5 shrink-0" />
                    <span>Admin: unlimited</span>
                  </div>
                ) : credits !== null ? (
                  <Link
                    href="/pricing"
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200 border border-amber-200 dark:border-amber-800 hover:bg-amber-100 dark:hover:bg-amber-900/60 transition-colors whitespace-nowrap"
                  >
                    <Zap className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span>{`${credits} ${credits === 1 ? "Credit" : "Credits"}`}</span>
                  </Link>
                ) : null}
              </>
            )}

            <ThemeToggle />

            {isLoggedIn ? (
              <div className="flex items-center gap-1.5">
                {isAdminRole(userRole) && (
                  <a
                    href="/admin"
                    className="flex items-center gap-1 text-xs font-semibold text-rose-700 dark:text-rose-300 px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/50 transition-colors whitespace-nowrap"
                    title="MockMate Admin Portal"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Admin</span>
                  </a>
                )}
                <Link
                  href="/dashboard"
                  className="flex items-center gap-2 text-xs font-semibold text-foreground px-3 py-1.5 rounded-lg border border-border bg-muted hover:bg-border transition-colors"
                >
                  <User className="w-3.5 h-3.5 text-accent-text" />
                  <span className="max-w-[130px] truncate">{userName || userEmail?.split("@")[0]}</span>
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  disabled={loggingOut}
                  title="Log out"
                  aria-label="Log out"
                  className="p-2 rounded-lg text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors disabled:opacity-50"
                >
                  {loggingOut ? (
                    <Spinner size="sm" className="text-rose-500" />
                  ) : (
                    <LogOut className="w-4 h-4" />
                  )}
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Link
                  href="/login"
                  className="px-3.5 py-2 text-sm font-semibold rounded-lg text-foreground hover:bg-muted transition-colors whitespace-nowrap"
                >
                  Log in
                </Link>
                <Link
                  href="/register"
                  className="px-4 py-2 text-sm font-semibold rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white shadow-sm transition-all whitespace-nowrap"
                >
                  Sign up
                </Link>
              </div>
            )}
          </div>

          {/* Mobile menu controls */}
          <div className="flex xl:hidden items-center gap-2 shrink-0">
            <ThemeToggle />
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="p-2 rounded-lg text-foreground hover:bg-muted min-h-[44px] min-w-[44px] flex items-center justify-center border border-transparent hover:border-border"
              aria-label="Toggle navigation menu"
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>
      </nav>

      {/* Mobile menu dropdown */}
      {mobileMenuOpen && (
        <div className="xl:hidden border-t border-border bg-card px-4 pt-3 pb-5 space-y-1.5 shadow-lg">
          {navLinks.map((link) => {
            const Icon = link.icon;
            const isActive = pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setMobileMenuOpen(false)}
                className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium min-h-[44px] ${
                  isActive
                    ? "text-accent-text bg-accent-soft"
                    : "text-foreground hover:bg-muted"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{link.label}</span>
              </Link>
            );
          })}

          {isLoggedIn && isAdminRole(userRole) && (
            <a
              href="/admin"
              onClick={() => setMobileMenuOpen(false)}
              className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 min-h-[44px]"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Admin Portal</span>
            </a>
          )}

          {isLoggedIn ? (
            <div className="pt-3 mt-2 border-t border-border flex flex-wrap items-center justify-between gap-2">
              {isAdminRole(userRole) ? (
                <div className="flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg bg-accent-soft text-accent-soft-foreground">
                  <Zap className="w-4 h-4" />
                  <span>Admin: unlimited</span>
                </div>
              ) : credits !== null ? (
                <Link
                  href="/pricing"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200"
                >
                  <Zap className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  <span>{`${credits} ${credits === 1 ? "Credit" : "Credits"}`}</span>
                </Link>
              ) : (
                <div />
              )}

              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  handleLogout();
                }}
                disabled={loggingOut}
                className="min-h-[44px] px-3.5 py-2 text-xs font-semibold rounded-xl bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300 inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {loggingOut && <Spinner size="sm" className="text-rose-600 dark:text-rose-300" />}
                <span>Log Out ({userName || userEmail?.split("@")[0]})</span>
              </button>
            </div>
          ) : (
            <div className="pt-3 mt-2 border-t border-border grid grid-cols-2 gap-2.5">
              <Link
                href="/login"
                onClick={() => setMobileMenuOpen(false)}
                className="min-h-[44px] flex items-center justify-center px-4 py-2.5 text-sm font-semibold rounded-xl border border-border text-foreground hover:bg-muted transition-colors"
              >
                Log in
              </Link>
              <Link
                href="/register"
                onClick={() => setMobileMenuOpen(false)}
                className="min-h-[44px] flex items-center justify-center px-4 py-2.5 text-sm font-semibold rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 text-white hover:from-indigo-700 hover:to-violet-700 shadow-sm transition-all"
              >
                Sign up
              </Link>
            </div>
          )}
        </div>
      )}
    </header>
  );
}
