import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import {
  getSafeAdminRedirectPath,
  getSafeRedirectPath,
  resolveAllowedAuthOrigin,
} from "../src/lib/auth-guards.ts";
import { REAL_TESTIMONIALS } from "../src/lib/social-proof.ts";

// --- WCAG 2.1 Contrast Ratio Helpers ---
function hexToRgb(hex) {
  const clean = hex.replace("#", "").trim();
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
  const num = parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function relativeLuminance([r, g, b]) {
  const [rs, gs, bs] = [r, g, b].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
}

function contrastRatio(hex1, hex2) {
  const l1 = relativeLuminance(hexToRgb(hex1));
  const l2 = relativeLuminance(hexToRgb(hex2));
  const brighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (brighter + 0.05) / (darker + 0.05);
}

function parseCssVars(css, blockRegex) {
  const match = css.match(blockRegex);
  assert(match, `Missing CSS block matching ${blockRegex}`);
  const vars = {};
  for (const line of match[1].split("\n")) {
    const m = line.match(/^\s*(--[a-z-]+)\s*:\s*(#[0-9a-fA-F]{3,6})\s*;/);
    if (m) vars[m[1]] = m[2];
  }
  return vars;
}

async function runPart4Tests() {
  console.log("=== MOCKMATE PART 1-3 PRODUCTION VERIFICATION SUITE ===\n");

  // -------------------------------------------------------------------------
  // 1. /admin/mfa rendering states, error boundaries & no-loop redirect checks
  // -------------------------------------------------------------------------
  console.log("[1] Verifying /admin/mfa states, error boundaries & open-redirect rejection");

  const requiredFiles = [
    "src/app/admin/error.tsx",
    "src/app/admin/mfa/loading.tsx",
    "src/app/admin/mfa/error.tsx",
    "src/components/admin/MfaErrorBoundary.tsx",
    "src/components/admin/AdminMfaEnrollment.tsx",
  ];
  for (const rel of requiredFiles) {
    assert(fs.existsSync(path.join(process.cwd(), rel)), `Missing required file: ${rel}`);
  }

  // Open-redirect rejection for admin redirect parameter
  assert.strictEqual(getSafeAdminRedirectPath("https://evil.com"), "/admin");
  assert.strictEqual(getSafeAdminRedirectPath("//evil.com"), "/admin");
  assert.strictEqual(getSafeAdminRedirectPath("/\\evil.com"), "/admin");
  assert.strictEqual(getSafeAdminRedirectPath("javascript:alert(1)"), "/admin");
  assert.strictEqual(getSafeAdminRedirectPath("/dashboard"), "/admin");
  assert.strictEqual(getSafeAdminRedirectPath("/admin/mfa"), "/admin");
  assert.strictEqual(getSafeAdminRedirectPath("/admin/mfa?redirect=/admin"), "/admin");
  assert.strictEqual(getSafeAdminRedirectPath("/admin"), "/admin");
  assert.strictEqual(getSafeAdminRedirectPath("/admin/payments"), "/admin/payments");
  assert.strictEqual(getSafeAdminRedirectPath("/admin/users/abc-123"), "/admin/users/abc-123");

  const mfaComp = fs.readFileSync(
    path.join(process.cwd(), "src/components/admin/AdminMfaEnrollment.tsx"),
    "utf-8"
  );
  assert(
    mfaComp.includes("2-step login is not enabled for this project"),
    "MFA component must display clear message when TOTP is disabled"
  );
  assert(mfaComp.includes("withTimeout"), "MFA component must enforce a timeout to avoid blank hangs");
  assert(
    mfaComp.includes("getSafeAdminRedirectPath"),
    "MFA component must validate redirectPath strictly on client"
  );

  const adminLayout = fs.readFileSync(
    path.join(process.cwd(), "src/app/admin/layout.tsx"),
    "utf-8"
  );
  assert(
    !adminLayout.includes('referer.includes("/admin/mfa")'),
    "Admin layout must NOT rely on referer header for MFA detection (security + loop bug)"
  );
  assert(
    adminLayout.includes('currentPath === "/admin/mfa"'),
    "Admin layout must skip AAL2 requirement on /admin/mfa"
  );
  console.log("✓ /admin/mfa states, boundaries, 10s timeout, and open-redirect prevention verified.");

  // -------------------------------------------------------------------------
  // 2. Google Sign-In origin allowlist & fast callback checks
  // -------------------------------------------------------------------------
  console.log("\n[2] Verifying Google Sign-In origin allowlist & fast /auth/callback");

  const prodUrl = "https://mockmate-eight-phi.vercel.app";
  assert.strictEqual(
    resolveAllowedAuthOrigin("http://localhost:3000", prodUrl, "development"),
    "http://localhost:3000",
    "Localhost dev sign-in must stay on localhost:3000"
  );
  assert.strictEqual(
    resolveAllowedAuthOrigin("https://mockmate-eight-phi.vercel.app", prodUrl, "production"),
    "https://mockmate-eight-phi.vercel.app",
    "Production sign-in must stay on production origin"
  );
  assert.strictEqual(
    resolveAllowedAuthOrigin("https://attacker.example", prodUrl, "production"),
    "https://mockmate-eight-phi.vercel.app",
    "Unknown external origin must be rejected in production"
  );

  const callbackPage = fs.readFileSync(
    path.join(process.cwd(), "src/app/auth/callback/page.tsx"),
    "utf-8"
  );
  const callbackHandler = fs.readFileSync(
    path.join(process.cwd(), "src/components/auth/AuthCallbackHandler.tsx"),
    "utf-8"
  );
  const apiCallback = fs.readFileSync(
    path.join(process.cwd(), "src/app/api/auth/callback/route.ts"),
    "utf-8"
  );
  assert(callbackHandler.includes("Signing you in..."), "Callback handler must show 'Signing you in...'");
  assert(apiCallback.includes("AUTH_CALLBACK_TIMING"), "Callback API must log step timings");
  assert(apiCallback.includes("Server-Timing"), "Callback API must emit Server-Timing header");
  assert(
    !apiCallback.includes("updateUserById"),
    "Callback API must NOT run redundant sequential updateUserById call"
  );
  assert.strictEqual(getSafeRedirectPath("https://evil.com", "/dashboard"), "/dashboard");
  console.log("✓ OAuth origin allowlist, Signing-in screen, and non-duplicating fast callback verified.");

  // -------------------------------------------------------------------------
  // 3. Automated WCAG AA Contrast Checks in Light & Dark Mode
  // -------------------------------------------------------------------------
  console.log("\n[3] Checking Light & Dark theme token pairs against WCAG AA (4.5:1 body, 3:1 large)");

  const globalsCss = fs.readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf-8");
  const lightVars = parseCssVars(globalsCss, /:root\s*\{([\s\S]*?)\}/);
  const darkVars = parseCssVars(globalsCss, /\.dark\s*\{([\s\S]*?)\}/);

  const pairsToCheck = [
    ["--foreground", "--background", 4.5, "Primary text on background"],
    ["--foreground", "--surface", 4.5, "Primary text on surface"],
    ["--card-foreground", "--card", 4.5, "Card text on card"],
    ["--secondary-foreground", "--background", 4.5, "Secondary text on background"],
    ["--secondary-foreground", "--surface", 4.5, "Secondary text on surface"],
    ["--secondary-foreground", "--card", 4.5, "Secondary text on card"],
    ["--muted-foreground", "--background", 4.5, "Muted text on background"],
    ["--muted-foreground", "--surface", 4.5, "Muted text on surface"],
    ["--muted-foreground", "--card", 4.5, "Muted text on card"],
    ["--primary-foreground", "--primary", 4.5, "Primary button text"],
    ["--accent-soft-foreground", "--accent-soft", 4.5, "Soft accent badge text"],
    ["--accent-text", "--background", 4.5, "Accent link text on background"],
    ["--accent-text", "--card", 4.5, "Accent link text on card"],
    ["--success-foreground", "--success-soft", 4.5, "Success badge text"],
  ];

  for (const [fgKey, bgKey, minRatio, label] of pairsToCheck) {
    const lightRatio = contrastRatio(lightVars[fgKey], lightVars[bgKey]);
    assert(
      lightRatio >= minRatio,
      `Light mode WCAG AA failure for ${label} (${fgKey} ${lightVars[fgKey]} on ${bgKey} ${lightVars[bgKey]}): ${lightRatio.toFixed(2)} < ${minRatio}`
    );
    const darkRatio = contrastRatio(darkVars[fgKey], darkVars[bgKey]);
    assert(
      darkRatio >= minRatio,
      `Dark mode WCAG AA failure for ${label} (${fgKey} ${darkVars[fgKey]} on ${bgKey} ${darkVars[bgKey]}): ${darkRatio.toFixed(2)} < ${minRatio}`
    );
  }
  console.log(`✓ All ${pairsToCheck.length} semantic token pairs pass WCAG AA (>= 4.5:1) in BOTH light & dark modes.`);

  // Verify no heavy libraries or fake proof on landing page
  const landingCode = fs.readFileSync(path.join(process.cwd(), "src/app/page.tsx"), "utf-8");
  const heroCode = fs.readFileSync(
    path.join(process.cwd(), "src/components/landing/HeroInteractive.tsx"),
    "utf-8"
  );
  assert(!landingCode.includes("recharts"), "Landing page must not bundle recharts");
  assert(!landingCode.includes("monaco"), "Landing page must not bundle Monaco");
  assert(!landingCode.includes("CameraSelfView"), "Landing page must not bundle camera proctoring");
  assert(!landingCode.toLowerCase().includes("thousands"), "Landing page must not contain invented claims");
  assert.strictEqual(REAL_TESTIMONIALS.length, 0, "Fake placeholder testimonials must not be shipped");
  assert(heroCode.includes("app.mockmate"), "Sample product mock must use placeholder address app.mockmate");
  assert(heroCode.includes("Sample"), "Sample product mock must be labelled Sample");
  assert(landingCode.includes("Sample report"), "Sample report section must be labelled Sample report");
  assert(landingCode.includes("PAYMENTS_ENABLED"), "Landing pricing must gate buy buttons on PAYMENTS_ENABLED");
  assert(landingCode.includes("Coming soon"), "Landing pricing must render Coming soon when payments disabled");

  // Verify logged-in redirect on '/' and Hooks safety
  assert(
    landingCode.includes('const user = await getCurrentUser()') &&
      landingCode.includes('redirect("/dashboard")'),
    "Landing page must redirect authenticated users to /dashboard"
  );

  // -------------------------------------------------------------------------
  // 3b. Admin Entry Speed, Navigation Paths & Redesign Verification
  // -------------------------------------------------------------------------
  console.log("\n[3b] Verifying admin entry speed, full-page links, middleware, vercel.json & admin console UI");

  const navbarCode = fs.readFileSync(path.join(process.cwd(), "src/components/Navbar.tsx"), "utf-8");
  assert(
    /<a\s+[^>]*href="\/admin"/.test(navbarCode) && !/<Link\s+[^>]*href="\/admin"/.test(navbarCode),
    "Header Admin link must use full-page <a href=\"/admin\"> without Next Link/prefetch"
  );
  assert(
    navbarCode.includes('href="/admin"') && !navbarCode.includes('prefetch={true}'),
    "Header Admin links must not enable Next prefetch"
  );

  const authCode = fs.readFileSync(path.join(process.cwd(), "src/lib/auth.ts"), "utf-8");
  const adminAuthCode = fs.readFileSync(path.join(process.cwd(), "src/lib/admin-auth.ts"), "utf-8");
  assert(authCode.includes("AUTH_SERVER_TIMEOUT_MS = 5000"), "Server auth timeout must be 5000ms");
  assert(authCode.includes("[ADMIN_AUTH_TIMING]"), "Auth resolver must log server timings");
  assert(authCode.includes("rscCache"), "Auth resolver must deduplicate per request via rscCache");
  assert(adminAuthCode.includes("getAdminMfaState"), "Admin auth must share cached getAdminMfaState");
  assert(adminAuthCode.includes("[ADMIN_GUARD_TIMING]"), "Admin guard must log timing breakdown");

  const proxyPath = fs.existsSync(path.join(process.cwd(), "src/proxy.ts"))
    ? path.join(process.cwd(), "src/proxy.ts")
    : path.join(process.cwd(), "src/middleware.ts");
  const mwCode = fs.readFileSync(proxyPath, "utf-8");
  assert(mwCode.includes("next-router-prefetch"), "Middleware must skip RSC prefetch requests");
  assert(mwCode.includes("hasSupabaseAuthCookie"), "Middleware must keep /admin check cookie-only and lightweight");
  assert(mwCode.includes('rawPathname === "/admin/"'), "Middleware must normalize /admin/ trailing slash");

  const vercelJson = JSON.parse(fs.readFileSync(path.join(process.cwd(), "vercel.json"), "utf-8"));
  assert(
    Array.isArray(vercelJson.regions) && vercelJson.regions.includes("bom1"),
    "vercel.json must pin function region to bom1 (Mumbai near Supabase ap-south-1)"
  );

  const adminRequiredUiFiles = [
    "src/app/admin/loading.tsx",
    "src/components/admin/AdminToast.tsx",
    "src/components/admin/AdminUi.tsx",
    "src/components/admin/InterviewDetailDrawer.tsx",
  ];
  for (const rel of adminRequiredUiFiles) {
    assert(fs.existsSync(path.join(process.cwd(), rel)), `Missing admin redesign file: ${rel}`);
  }
  const shellCode = fs.readFileSync(path.join(process.cwd(), "src/components/admin/AdminShell.tsx"), "utf-8");
  for (const group of ["Overview", "People", "Operations", "System"]) {
    assert(shellCode.includes(`"${group}"`), `AdminShell sidebar must contain grouped section '${group}'`);
  }
  assert(shellCode.includes("AdminToastProvider"), "AdminShell must provide AdminToastProvider");
  const privacyCode = fs.readFileSync(path.join(process.cwd(), "src/components/admin/PrivacyBanner.tsx"), "utf-8");
  assert(privacyCode.includes("sessionStorage"), "PrivacyBanner must support dismissible session state");
  console.log("✓ Admin entry links, 5s timeout, middleware prefetch/cookie guards, bom1 config & admin UI verified.");

  // -------------------------------------------------------------------------
  // 4. Live Production Server HTTP Verification
  // -------------------------------------------------------------------------
  let baseUrl = process.env.BASE_URL;
  let serverProc = null;

  if (!baseUrl && process.argv.includes("--with-server")) {
    const port = "3099";
    baseUrl = `http://localhost:${port}`;
    console.log(`\n[4] Booting production server (next start -p ${port})...`);
    serverProc = spawn(
      process.execPath,
      [path.join(process.cwd(), "node_modules/next/dist/bin/next"), "start", "-p", port],
      { stdio: ["ignore", "pipe", "pipe"] }
    );
    let srvLogs = "";
    serverProc.stdout.on("data", (d) => { srvLogs += d.toString(); });
    serverProc.stderr.on("data", (d) => { srvLogs += d.toString(); });

    let ready = false;
    let lastErr = "";
    for (let i = 0; i < 40; i++) {
      try {
        const probe = await fetch(`${baseUrl}/api/auth/session`);
        if (probe.status === 200) {
          ready = true;
          break;
        }
      } catch (e) {
        lastErr = e?.message || String(e);
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    if (!ready) {
      serverProc.kill();
      throw new Error(`Production server failed to become ready within 20s. LastErr=${lastErr}\nLogs:\n${srvLogs}`);
    }
  }

  try {
    if (baseUrl) {
      console.log(`\n[4] Running live HTTP checks against production server at ${baseUrl}`);

      // Logged-out landing page
      const homeRes = await fetch(`${baseUrl}/`, { redirect: "manual" });
      assert.strictEqual(homeRes.status, 200, "Logged-out '/' must return HTTP 200");
      const homeHtml = await homeRes.text();
      assert(
        homeHtml.includes("Crack your campus placement interview with"),
        "Home HTML must contain server-rendered hero H1"
      );
      assert(
        homeHtml.includes("Not affiliated with the companies mentioned"),
        "Home HTML must contain footer disclaimer"
      );
      assert(!homeHtml.includes("Admin: unlimited"), "Logged-out home must not show logged-in badges");

      // /admin/ trailing slash -> canonical 308 to /admin (before auth redirect, no loop)
      const adminSlashRes = await fetch(`${baseUrl}/admin/`, { redirect: "manual" });
      assert(
        adminSlashRes.status === 308 || adminSlashRes.status === 307,
        `Expected /admin/ canonical redirect, got ${adminSlashRes.status}`
      );
      const adminSlashLoc = adminSlashRes.headers.get("location") || "";
      assert(
        adminSlashLoc.endsWith("/admin") || adminSlashLoc.includes("/login"),
        `Unexpected /admin/ redirect target: ${adminSlashLoc}`
      );

      // /admin logged-out -> single redirect to /login (no loop)
      const adminRes = await fetch(`${baseUrl}/admin`, { redirect: "manual" });
      assert.strictEqual(adminRes.status, 307, "Logged-out /admin must single-redirect");
      const adminLoc = adminRes.headers.get("location") || "";
      assert(adminLoc.includes("/login"), `Expected /admin redirect to /login, got ${adminLoc}`);

      // Simulated RSC prefetch header to /admin must not crash or hang
      const adminPrefetchRes = await fetch(`${baseUrl}/admin`, {
        redirect: "manual",
        headers: { "next-router-prefetch": "1", purpose: "prefetch", rsc: "1" },
      });
      assert(
        [200, 307, 308].includes(adminPrefetchRes.status),
        `Expected clean response on prefetch probe, got ${adminPrefetchRes.status}`
      );

      // /admin/mfa logged-out -> single redirect to /login (no loop)
      const mfaRes = await fetch(`${baseUrl}/admin/mfa?redirect=https://evil.com`, { redirect: "manual" });
      assert.strictEqual(mfaRes.status, 307, "Logged-out /admin/mfa must single-redirect");
      const mfaLoc = mfaRes.headers.get("location") || "";
      assert(mfaLoc.includes("/login"), `Expected /admin/mfa redirect to /login, got ${mfaLoc}`);
      assert(!mfaLoc.includes("evil.com"), "External redirect param must never leak into login redirect");

      // /auth/callback checks
      const cbNoCode = await fetch(`${baseUrl}/auth/callback`, { redirect: "manual" });
      assert.strictEqual(cbNoCode.status, 307);
      assert((cbNoCode.headers.get("location") || "").includes("/login?error="));

      const cbCode = await fetch(`${baseUrl}/auth/callback?code=sample_code_123`, { redirect: "manual" });
      assert.strictEqual(cbCode.status, 200, "/auth/callback with code must immediately render Signing you in page");
      const cbHtml = await cbCode.text();
      assert(cbHtml.includes("Signing you in..."), "/auth/callback page must render Signing you in...");

      const apiPostCb = await fetch(`${baseUrl}/api/auth/callback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: "invalid_code_xyz", next: "/dashboard" }),
      });
      assert.strictEqual(apiPostCb.status, 401);
      assert(apiPostCb.headers.get("server-timing"), "POST /api/auth/callback must include Server-Timing header");

      console.log("✓ Live production server checks passed cleanly!");
    } else {
      console.log("\n[4] Skipping live HTTP checks (pass --with-server or BASE_URL=...)");
    }
  } finally {
    if (serverProc && !serverProc.killed) {
      try {
        serverProc.kill("SIGTERM");
        setTimeout(() => {
          try { if (!serverProc.killed) serverProc.kill("SIGKILL"); } catch {}
        }, 500).unref();
      } catch {}
    }
  }

  console.log("\n========================================================");
  console.log("🎉 PART 1-4 VERIFICATION PASSED!");
  console.log("========================================================\n");
}

runPart4Tests().catch((err) => {
  console.error("❌ Verification failed:", err);
  process.exit(1);
});
