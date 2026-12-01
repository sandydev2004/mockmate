"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Users,
  Video,
  ShieldAlert,
  CreditCard,
  Cpu,
  Code2,
  FileCheck2,
  Download,
  LogOut,
  Sparkles,
  ChevronRight,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  X,
  CheckCircle2,
  ArrowLeft,
} from "lucide-react";
import { ThemeToggle } from "@/components/ThemeToggle";
import { AdminToastProvider } from "@/components/admin/AdminToast";
import { AdminBadge, AdminTooltip } from "@/components/admin/AdminUi";

interface AdminShellProps {
  children: React.ReactNode;
  adminUser?: {
    email?: string;
    role?: string;
    full_name?: string;
  };
}

interface NavGroup {
  group: string;
  items: Array<{ href: string; label: string; icon: React.ComponentType<{ className?: string }> }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    group: "Overview",
    items: [{ href: "/admin", label: "Overview", icon: LayoutDashboard }],
  },
  {
    group: "People",
    items: [{ href: "/admin/users", label: "Users & Credits", icon: Users }],
  },
  {
    group: "Operations",
    items: [
      { href: "/admin/interviews", label: "Interviews", icon: Video },
      { href: "/admin/integrity", label: "Review Queue", icon: ShieldAlert },
      { href: "/admin/payments", label: "Payments", icon: CreditCard },
    ],
  },
  {
    group: "System",
    items: [
      { href: "/admin/ai-settings", label: "AI & Platform", icon: Cpu },
      { href: "/admin/problems", label: "DSA Problems", icon: Code2 },
      { href: "/admin/audit", label: "Audit Trail", icon: FileCheck2 },
      { href: "/admin/system-check", label: "System Check", icon: CheckCircle2 },
    ],
  },
];

function getPageTitle(path: string | null): string {
  if (!path || path === "/admin") return "Overview";
  if (path.startsWith("/admin/users")) return "Users & Credits";
  if (path.startsWith("/admin/interviews")) return "Interviews";
  if (path.startsWith("/admin/integrity")) return "Review Queue";
  if (path.startsWith("/admin/payments")) return "Payments";
  if (path.startsWith("/admin/ai-settings")) return "AI & Platform";
  if (path.startsWith("/admin/problems")) return "DSA Problems";
  if (path.startsWith("/admin/audit")) return "Audit Trail";
  if (path.startsWith("/admin/system-check")) return "System Diagnostics";
  if (path.startsWith("/admin/mfa")) return "2-Step MFA";
  return "Admin Console";
}

function getInitials(name?: string, email?: string): string {
  const source = (name || email || "AD").trim();
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export function AdminShell({ children, adminUser }: AdminShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      if (localStorage.getItem("mockmate_admin_sidebar_collapsed") === "1") {
        setCollapsed(true);
      }
    } catch {}
  }, []);

  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (drawerOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [drawerOpen]);

  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem("mockmate_admin_sidebar_collapsed", next ? "1" : "0");
    } catch {}
  };

  const handleLogout = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      router.push("/login");
      router.refresh();
    } catch (err) {
      console.warn("Logout failed:", err);
    }
  };

  const pageTitle = getPageTitle(pathname);
  const displayName = adminUser?.full_name || adminUser?.email?.split("@")[0] || "Administrator";
  const displayRole = adminUser?.role || "admin";
  const initials = getInitials(adminUser?.full_name, adminUser?.email);

  const renderSidebarBody = (isMobileDrawer: boolean) => {
    const isRail = !isMobileDrawer && collapsed;

    return (
      <div className="flex flex-col h-full bg-card text-foreground">
        {/* Sidebar Brand Header */}
        <div
          className={`h-16 px-4 border-b border-border flex items-center ${
            isRail ? "justify-center" : "justify-between"
          }`}
        >
          <Link
            href="/admin"
            className="flex items-center gap-2.5 min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded-lg"
          >
            <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-indigo-600 to-violet-600 flex items-center justify-center text-white shadow-sm shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            {!isRail && (
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-sm text-foreground tracking-tight">MockMate</span>
                  <AdminBadge tone="indigo">Admin</AdminBadge>
                </div>
                <p className="text-[11px] text-muted-foreground truncate">Operations Console</p>
              </div>
            )}
          </Link>

          {isMobileDrawer ? (
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="lg:hidden p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted min-h-[44px] min-w-[44px] flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              aria-label="Close admin menu"
            >
              <X className="w-5 h-5" />
            </button>
          ) : (
            !isRail && (
              <AdminTooltip label="Collapse sidebar">
                <button
                  type="button"
                  onClick={toggleCollapsed}
                  className="hidden lg:flex p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  aria-label="Collapse sidebar"
                >
                  <PanelLeftClose className="w-4 h-4" />
                </button>
              </AdminTooltip>
            )
          )}
        </div>

        {isRail && (
          <div className="px-2 pt-3 flex justify-center">
            <AdminTooltip label="Expand sidebar">
              <button
                type="button"
                onClick={toggleCollapsed}
                className="p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                aria-label="Expand sidebar"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            </AdminTooltip>
          </div>
        )}

        {/* Grouped Navigation */}
        <nav className="flex-1 px-3 py-4 space-y-5 overflow-y-auto" aria-label="Admin navigation">
          {NAV_GROUPS.map((section) => (
            <div key={section.group} className="space-y-1">
              {!isRail && (
                <div className="px-3 pb-1 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                  {section.group}
                </div>
              )}
              {section.items.map((item) => {
                const Icon = item.icon;
                const isActive =
                  pathname === item.href ||
                  (item.href !== "/admin" && pathname?.startsWith(item.href));

                const linkEl = (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setDrawerOpen(false)}
                    className={`flex items-center ${
                      isRail ? "justify-center px-2" : "justify-between px-3"
                    } py-2.5 rounded-xl text-sm font-medium transition-colors min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                      isActive
                        ? "bg-accent-soft text-accent-text font-semibold"
                        : "text-secondary hover:bg-muted hover:text-foreground"
                    }`}
                    aria-label={item.label}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive ? "text-accent-text" : "text-muted-foreground"
                        }`}
                      />
                      {!isRail && <span className="truncate">{item.label}</span>}
                    </div>
                    {!isRail && isActive && (
                      <ChevronRight className="w-3.5 h-3.5 text-accent-text shrink-0" />
                    )}
                  </Link>
                );

                return isRail ? (
                  <AdminTooltip key={item.href} label={item.label}>
                    {linkEl}
                  </AdminTooltip>
                ) : (
                  linkEl
                );
              })}
            </div>
          ))}

          {/* Exports */}
          {!isRail && (
            <div className="space-y-1 pt-2 border-t border-border">
              <div className="px-3 pt-2 pb-1 text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                Exports
              </div>
              <a
                href="/api/admin/export?type=users"
                download
                className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-muted-foreground hover:text-foreground hover:bg-muted min-h-[40px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>Users CSV</span>
              </a>
              <a
                href="/api/admin/export?type=interviews"
                download
                className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-muted-foreground hover:text-foreground hover:bg-muted min-h-[40px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>Interviews CSV</span>
              </a>
              <a
                href="/api/admin/export?type=payments"
                download
                className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-muted-foreground hover:text-foreground hover:bg-muted min-h-[40px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>Payments CSV</span>
              </a>
            </div>
          )}
        </nav>

        {/* Bottom User Menu */}
        <div className="p-3 border-t border-border space-y-2.5 bg-surface/60">
          {!isRail && (
            <div className="flex items-center gap-2.5 px-2 py-1.5">
              <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
                {initials}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-foreground truncate">
                    {displayName}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <AdminBadge tone="indigo" className="text-[10px] uppercase">
                    {displayRole}
                  </AdminBadge>
                </div>
              </div>
              <ThemeToggle />
            </div>
          )}

          {isRail && (
            <div className="flex justify-center">
              <ThemeToggle />
            </div>
          )}

          <div className={`grid ${isRail ? "grid-cols-1" : "grid-cols-2"} gap-2`}>
            <Link
              href="/dashboard"
              onClick={() => setDrawerOpen(false)}
              className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl text-xs font-medium text-secondary hover:text-foreground bg-muted hover:bg-border transition-colors min-h-[40px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              title="Back to Candidate App"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              {!isRail && <span>App</span>}
            </Link>

            <button
              type="button"
              onClick={handleLogout}
              className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl text-xs font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/50 border border-rose-200 dark:border-rose-900/60 transition-colors min-h-[40px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
              title="Admin Log Out"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              {!isRail && <span>Log Out</span>}
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <AdminToastProvider>
      <div className="min-h-screen bg-background text-foreground flex w-full">
        {/* Desktop Collapsible Sidebar (>=1024px) */}
        <aside
          className={`hidden lg:flex shrink-0 flex-col border-r border-border transition-all duration-200 sticky top-0 h-screen ${
            collapsed ? "w-[72px]" : "w-64"
          }`}
        >
          {renderSidebarBody(false)}
        </aside>

        {/* Mobile/Tablet Off-Canvas Drawer (<1024px) */}
        {drawerOpen && (
          <div className="lg:hidden fixed inset-0 z-50 flex">
            <div
              className="fixed inset-0 bg-slate-950/60 backdrop-blur-[1px]"
              onClick={() => setDrawerOpen(false)}
              aria-hidden="true"
            />
            <div className="relative w-72 max-w-[85vw] h-full shadow-2xl flex flex-col z-10 border-r border-border">
              {renderSidebarBody(true)}
            </div>
          </div>
        )}

        {/* Right Column: Top Bar + Main Content */}
        <div className="flex-1 flex flex-col min-w-0 w-full">
          {/* Unified Top Bar (Mobile & Desktop) */}
          <header className="sticky top-0 z-30 h-16 bg-card/95 backdrop-blur-md border-b border-border px-4 sm:px-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="lg:hidden p-2 -ml-1 rounded-xl text-foreground hover:bg-muted min-h-[44px] min-w-[44px] flex items-center justify-center shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                aria-label="Open admin navigation drawer"
              >
                <Menu className="w-5 h-5" />
              </button>

              <div className="min-w-0 flex items-center gap-2.5">
                <div className="min-w-0">
                  <div className="hidden sm:flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <span>Admin</span>
                    <span>/</span>
                    <span className="text-foreground font-medium">{pageTitle}</span>
                  </div>
                  <div className="text-sm sm:text-base font-bold text-foreground truncate leading-tight">
                    {pageTitle}
                  </div>
                </div>
                <AdminBadge tone="indigo">Admin</AdminBadge>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <ThemeToggle />
              <Link
                href="/dashboard"
                className="min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-semibold bg-muted hover:bg-border text-foreground transition-colors inline-flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                Candidate App
              </Link>
            </div>
          </header>

          {/* Main Content Pane */}
          <main className="flex-1 min-w-0 w-full p-4 sm:p-6 lg:p-8 bg-surface/50">
            <div className="max-w-7xl mx-auto w-full min-w-0 overflow-x-hidden">
              {children}
            </div>
          </main>
        </div>
      </div>
    </AdminToastProvider>
  );
}
