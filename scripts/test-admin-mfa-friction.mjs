import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import {
  ADMIN_CONFIG,
  evaluateAdminMfaRequirement,
  getAdminSessionLimits,
  getTrustedDeviceDays,
} from "../src/lib/admin-config.ts";
import {
  computeDeviceFingerprint,
  generateRandomDeviceToken,
  hashSecretToken,
  signAdminToken,
  summarizeUserAgent,
  verifySignedAdminToken,
} from "../src/lib/admin-crypto.ts";

function parseSetCookies(res) {
  const getSetCookie = res.headers.getSetCookie?.bind(res.headers);
  const rawList = getSetCookie ? getSetCookie() : [];
  const parsed = {};
  for (const line of rawList) {
    const firstPart = line.split(";")[0] || "";
    const eqIdx = firstPart.indexOf("=");
    if (eqIdx > 0) {
      const name = firstPart.slice(0, eqIdx).trim();
      const val = firstPart.slice(eqIdx + 1).trim();
      parsed[name] = { value: val, raw: line };
    }
  }
  return parsed;
}

async function waitForServer(baseUrl, timeoutMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/api/auth/session`);
      if (res.status === 200) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

function killProc(proc) {
  if (!proc || proc.killed) return;
  try {
    if (process.platform === "win32" && proc.pid) {
      spawn("taskkill", ["/F", "/T", "/PID", String(proc.pid)], { stdio: "ignore" }).unref();
    } else {
      proc.kill("SIGTERM");
    }
  } catch {}
}

async function runTests() {
  console.log("=== MOCKMATE ADMIN MFA FRICTION & SECURITY VERIFICATION ===\n");

  // -------------------------------------------------------------------------
  // 1. Unit checks: Env clamping, Session limits, Dev-only Bypass, Crypto/UA
  // -------------------------------------------------------------------------
  console.log("[1] Verifying config limits, trusted device days, session timeouts, & dev-only bypass");

  // Trusted device days clamping: default 14, max 30
  assert.strictEqual(getTrustedDeviceDays(undefined), 14);
  assert.strictEqual(getTrustedDeviceDays("invalid"), 14);
  assert.strictEqual(getTrustedDeviceDays("0"), 14);
  assert.strictEqual(getTrustedDeviceDays("7"), 7);
  assert.strictEqual(getTrustedDeviceDays("30"), 30);
  assert.strictEqual(getTrustedDeviceDays("99"), 30);

  // Admin session defaults: 2 hours idle, 12 hours max
  assert.strictEqual(ADMIN_CONFIG.SESSION_IDLE_TIMEOUT_MS, 2 * 60 * 60 * 1000);
  assert.strictEqual(ADMIN_CONFIG.SESSION_MAX_LIFETIME_MS, 12 * 60 * 60 * 1000);
  const limits = getAdminSessionLimits();
  assert.strictEqual(limits.idleTimeoutMs, 2 * 60 * 60 * 1000);
  assert.strictEqual(limits.maxLifetimeMs, 12 * 60 * 60 * 1000);

  // Dev-only bypass: honoured ONLY in development, ignored in production
  const devBypass = evaluateAdminMfaRequirement("development", "false", { suppressWarningLog: true });
  assert.strictEqual(devBypass.requireMfa, false);
  assert.strictEqual(devBypass.bypassActiveInDev, true);
  assert.strictEqual(devBypass.ignoredInNonDev, false);

  const prodBypass = evaluateAdminMfaRequirement("production", "false", { suppressWarningLog: true });
  assert.strictEqual(prodBypass.requireMfa, true, "Production MUST ignore ADMIN_REQUIRE_MFA=false");
  assert.strictEqual(prodBypass.bypassActiveInDev, false);
  assert.strictEqual(prodBypass.ignoredInNonDev, true);
  assert.strictEqual(prodBypass.envBypassFlagSet, true);

  const testBypass = evaluateAdminMfaRequirement("test", "false", { suppressWarningLog: true });
  assert.strictEqual(testBypass.requireMfa, true, "Non-dev environments MUST ignore ADMIN_REQUIRE_MFA=false");

  // Crypto hashing & UA binding
  const tok = generateRandomDeviceToken();
  assert(tok.length >= 32);
  assert.notStrictEqual(hashSecretToken(tok), tok);
  assert.strictEqual(
    summarizeUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0 Safari/537.36"),
    "Chrome on Windows"
  );
  assert.notStrictEqual(
    computeDeviceFingerprint("Chrome on Windows"),
    computeDeviceFingerprint("Safari on macOS")
  );
  const signed = signAdminToken({ uid: "u1", role: "admin", exp: Date.now() + 60000 });
  assert.strictEqual(verifySignedAdminToken(signed)?.uid, "u1");
  assert.strictEqual(verifySignedAdminToken(`${signed}tampered`), null);
  console.log("✓ Trusted device bounds, 2h/12h session defaults, dev-only bypass, and token crypto verified.");

  // -------------------------------------------------------------------------
  // 2. Migration, RLS, UI & Recovery Docs static assertions
  // -------------------------------------------------------------------------
  console.log("\n[2] Verifying SQL migration (RLS, server-only writes, auto-revocation) & README recovery docs");

  const migSql = fs.readFileSync(
    path.join(process.cwd(), "supabase/migrations/20240110000000_admin_trusted_devices.sql"),
    "utf-8"
  );
  for (const col of [
    "user_id",
    "token_hash",
    "user_agent_summary",
    "created_at",
    "expires_at",
    "last_used_at",
    "revoked_at",
  ]) {
    assert(migSql.includes(col), `Migration missing column ${col}`);
  }
  assert(
    migSql.includes("enable row level security"),
    "admin_trusted_devices and admin_sessions must enable RLS"
  );
  assert(
    !migSql.includes("create policy \"Admins can insert") &&
      !migSql.includes("for insert") &&
      !migSql.includes("for update") &&
      !migSql.includes("for delete"),
    "Trusted device tables must enforce server-only writes (no INSERT/UPDATE/DELETE RLS policies)"
  );
  assert(
    migSql.includes("invalidate_admin_security_on_profile_change") &&
      migSql.includes("invalidate_admin_security_on_password_change"),
    "Migration must auto-revoke on role/password changes"
  );

  const mfaUi = fs.readFileSync(
    path.join(process.cwd(), "src/components/admin/AdminMfaEnrollment.tsx"),
    "utf-8"
  );
  assert(
    mfaUi.includes("Remember this device for {trustedDeviceDays} days") &&
      mfaUi.includes("useState(false)"),
    "MFA screen must include remember device checkbox defaulting OFF"
  );
  assert(mfaUi.includes("Session expired, verify again"), "MFA screen must render friendly expired title");

  const secPage = fs.readFileSync(
    path.join(process.cwd(), "src/app/admin/security/page.tsx"),
    "utf-8"
  );
  assert(secPage.includes("ADMIN_REQUIRE_MFA=false"), "Security page must surface red banner when bypass env flag set");
  assert(secPage.includes("Revoke All"), "Security page must support Revoke and Revoke All");

  const readme = fs.readFileSync(path.join(process.cwd(), "README.md"), "utf-8");
  assert(
    readme.includes("Remove MFA factors") && readme.includes("UPDATE public.profiles"),
    "README must document Supabase MFA factor removal recovery and first-admin SQL"
  );
  console.log("✓ Migration RLS/triggers, MFA UI checkbox (default off), Security UI & README docs verified.");

  // -------------------------------------------------------------------------
  // 3. Live Next.js Dev Server Checks: Trusted Device, Sensitive Actions, Session Expiry & Revocation
  // -------------------------------------------------------------------------
  console.log("\n[3] Booting local Next dev server for full HTTP flow tests...");
  const devPort = "3101";
  const devBase = `http://localhost:${devPort}`;
  const devProc = spawn(
    process.execPath,
    [path.join(process.cwd(), "node_modules/next/dist/bin/next"), "dev", "--webpack", "-p", devPort],
    {
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        NODE_ENV: "development",
        NEXT_DIST_DIR: ".next-test-friction",
        ADMIN_REQUIRE_MFA: "",
        NEXT_PUBLIC_SUPABASE_URL: "https://mockmate-demo.supabase.co",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "mockmate-demo-anon-key",
        SUPABASE_SERVICE_ROLE_KEY: "mockmate-demo-service-role-key-0123456789",
      },
    }
  );
  let devLogs = "";
  devProc.stdout.on("data", (d) => { devLogs += d.toString(); });
  devProc.stderr.on("data", (d) => { devLogs += d.toString(); });

  try {
    const ready = await waitForServer(devBase, 45000);
    if (!ready) {
      throw new Error(`Next dev server failed to start:\n${devLogs}`);
    }

    const uaChromeWin = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0";
    const uaSafariMac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Safari/605.1.15";

    const adminAal2Headers = {
      "User-Agent": uaChromeWin,
      "x-test-auth-id": "trusted-admin-user-1",
      "x-test-auth-email": "trusted-admin@mockmate.internal",
      "x-test-auth-role": "super_admin",
      "x-test-auth-mfa-enrolled": "true",
      "x-test-auth-aal": "aal2",
    };

    const adminAal1BaseHeaders = {
      "User-Agent": uaChromeWin,
      "x-test-auth-id": "trusted-admin-user-1",
      "x-test-auth-email": "trusted-admin@mockmate.internal",
      "x-test-auth-role": "super_admin",
      "x-test-auth-mfa-enrolled": "true",
      "x-test-auth-aal": "aal1",
    };

    // 3a: AAL1 without trusted-device cookie is blocked (403 MFA_REQUIRED)
    const unverifiedRes = await fetch(`${devBase}/api/admin/overview`, { headers: adminAal1BaseHeaders });
    assert.strictEqual(unverifiedRes.status, 403, "AAL1 without trusted device must return 403");

    // 3b: Cannot register trusted device using only AAL1 (must be real AAL2)
    const tdAal1Reject = await fetch(`${devBase}/api/admin/auth/trusted-devices`, {
      method: "POST",
      headers: adminAal1BaseHeaders,
    });
    assert.strictEqual(tdAal1Reject.status, 403, "Registering trusted device without real AAL2 must fail with 403");

    // 3c: With AAL2, registering trusted device issues HttpOnly SameSite=Strict Path=/admin cookie
    const tdCreateRes = await fetch(`${devBase}/api/admin/auth/trusted-devices`, {
      method: "POST",
      headers: adminAal2Headers,
    });
    assert.strictEqual(tdCreateRes.status, 200, "AAL2 trusted-device creation must succeed");
    const tdCookies = parseSetCookies(tdCreateRes);
    const tdCookie = tdCookies.admin_trusted_device;
    assert(tdCookie && tdCookie.value.length > 20, "Must set admin_trusted_device cookie");
    assert(tdCookie.raw.toLowerCase().includes("httponly"), "Cookie must be HttpOnly");
    assert(tdCookie.raw.toLowerCase().includes("samesite=strict"), "Cookie must be SameSite=Strict");
    assert(tdCookie.raw.toLowerCase().includes("path=/admin"), "Cookie must be scoped to /admin");
    const tdBody = await tdCreateRes.json();
    const deviceId = tdBody.device.id;

    // 3d: AAL1 + valid trusted device cookie (same user + same browser) skips TOTP on normal admin page & API
    const overviewTdRes = await fetch(`${devBase}/api/admin/overview`, {
      headers: {
        ...adminAal1BaseHeaders,
        Cookie: `admin_trusted_device=${tdCookie.value}`,
      },
    });
    assert.strictEqual(overviewTdRes.status, 200, "AAL1 + trusted device cookie must allow normal admin API");

    const pageTdRes = await fetch(`${devBase}/admin`, {
      headers: {
        ...adminAal1BaseHeaders,
        Cookie: `admin_trusted_device=${tdCookie.value}`,
      },
      redirect: "manual",
    });
    assert.strictEqual(pageTdRes.status, 200, "AAL1 + trusted device cookie must render /admin without /admin/mfa redirect");

    // 3e: Different browser/device with SAME user & cookie is REJECTED
    const wrongBrowserRes = await fetch(`${devBase}/api/admin/overview`, {
      headers: {
        ...adminAal1BaseHeaders,
        "User-Agent": uaSafariMac,
        Cookie: `admin_trusted_device=${tdCookie.value}`,
      },
    });
    assert.strictEqual(wrongBrowserRes.status, 403, "Different browser/device MUST NOT skip TOTP");

    // 3f: Different user with SAME cookie & browser is REJECTED
    const wrongUserRes = await fetch(`${devBase}/api/admin/overview`, {
      headers: {
        ...adminAal1BaseHeaders,
        "x-test-auth-id": "other-super-admin-999",
        "x-test-auth-email": "other-admin@mockmate.internal",
        Cookie: `admin_trusted_device=${tdCookie.value}`,
      },
    });
    assert.strictEqual(wrongUserRes.status, 403, "Different user MUST NOT use someone else's trusted device");

    // 3g: Role change invalidates trusted device immediately
    const roleChangedRes = await fetch(`${devBase}/api/admin/overview`, {
      headers: {
        ...adminAal1BaseHeaders,
        "x-test-auth-role": "admin", // Role changed from super_admin -> admin
        Cookie: `admin_trusted_device=${tdCookie.value}`,
      },
    });
    assert.strictEqual(roleChangedRes.status, 403, "Trusted device MUST be rejected after role change");

    // Re-mint trusted device since role mismatch auto-revoked the first one
    const tdCreate2Res = await fetch(`${devBase}/api/admin/auth/trusted-devices`, {
      method: "POST",
      headers: adminAal2Headers,
    });
    assert.strictEqual(tdCreate2Res.status, 200);
    const tdCookie2 = parseSetCookies(tdCreate2Res).admin_trusted_device;
    const tdBody2 = await tdCreate2Res.json();

    // 3h: Sensitive actions REJECT AAL1 + trusted device without fresh 5-min TOTP step-up!
    const sensitiveHeadersWithTrustedDeviceOnly = {
      ...adminAal1BaseHeaders,
      "Content-Type": "application/json",
      Cookie: `admin_trusted_device=${tdCookie2.value}`,
    };

    const sensDelete = await fetch(`${devBase}/api/admin/users/cand-1`, {
      method: "DELETE",
      headers: sensitiveHeadersWithTrustedDeviceOnly,
      body: JSON.stringify({ confirm: "CONFIRM_DELETE" }),
    });
    assert.strictEqual(sensDelete.status, 401, "Delete user must reject trusted device without fresh TOTP");

    const sensRoles = await fetch(`${devBase}/api/admin/roles`, {
      method: "PATCH",
      headers: sensitiveHeadersWithTrustedDeviceOnly,
      body: JSON.stringify({
        targetUserId: "cand-1",
        newRole: "support",
        reason: "Testing sensitive rejection",
        confirm: "CONFIRM_ROLE_CHANGE",
      }),
    });
    assert.strictEqual(sensRoles.status, 401, "Role change must reject trusted device without fresh TOTP");

    const sensExport = await fetch(`${devBase}/api/admin/export?type=users`, {
      headers: sensitiveHeadersWithTrustedDeviceOnly,
    });
    assert.strictEqual(sensExport.status, 401, "Export must reject trusted device without fresh TOTP");

    const sensSetting = await fetch(`${devBase}/api/admin/ai-settings`, {
      method: "POST",
      headers: sensitiveHeadersWithTrustedDeviceOnly,
      body: JSON.stringify({ key: "max_strikes", value: 4 }),
    });
    assert.strictEqual(sensSetting.status, 401, "Settings change must reject trusted device without fresh TOTP");

    const sensKillSwitch = await fetch(`${devBase}/api/admin/ai-settings`, {
      method: "POST",
      headers: sensitiveHeadersWithTrustedDeviceOnly,
      body: JSON.stringify({ key: "llm_kill_switch", value: true }),
    });
    assert.strictEqual(sensKillSwitch.status, 401, "Kill-switch change must reject trusted device without fresh TOTP");

    const sensBulkCredits = await fetch(`${devBase}/api/admin/users/cand-1`, {
      method: "PATCH",
      headers: sensitiveHeadersWithTrustedDeviceOnly,
      body: JSON.stringify({
        action: "adjust_credits",
        amount: 25,
        reason: "Testing bulk credit rejection without step-up",
      }),
    });
    assert.strictEqual(sensBulkCredits.status, 401, "Bulk credit change must reject trusted device without fresh TOTP");

    // 3i: Session expiry (idle > 2h or max > 12h) redirects to friendly screen & blocks API
    const expiredIdleSessionToken = signAdminToken({
      sid: "sess-expired-idle-1",
      uid: "trusted-admin-user-1",
      role: "super_admin",
      secVer: 1,
      authMethod: "trusted_device",
      startedAt: Date.now() - 3 * 60 * 60 * 1000,
      lastActivityAt: Date.now() - 2.5 * 60 * 60 * 1000, // > 2h idle
      maxExpiresAt: Date.now() + 9 * 60 * 60 * 1000,
    });
    const idleApiRes = await fetch(`${devBase}/api/admin/overview`, {
      headers: {
        ...adminAal1BaseHeaders,
        Cookie: `admin_trusted_device=${tdCookie2.value}; admin_session=${expiredIdleSessionToken}`,
      },
    });
    assert.strictEqual(idleApiRes.status, 401, "Idle-expired session must return 401 ADMIN_SESSION_EXPIRED");
    const idleApiJson = await idleApiRes.json();
    assert.strictEqual(idleApiJson.code, "ADMIN_SESSION_EXPIRED");

    const idlePageRes = await fetch(`${devBase}/admin`, {
      headers: {
        ...adminAal1BaseHeaders,
        Cookie: `admin_trusted_device=${tdCookie2.value}; admin_session=${expiredIdleSessionToken}`,
      },
      redirect: "manual",
    });
    assert.strictEqual(idlePageRes.status, 307);
    assert(
      (idlePageRes.headers.get("location") || "").includes("reason=session_expired"),
      "Idle-expired session on /admin must redirect to /admin/mfa?reason=session_expired"
    );

    const expiredScreenRes = await fetch(`${devBase}/admin/mfa?reason=session_expired&expired_type=idle`, {
      headers: adminAal2Headers, // Even with Supabase AAL2, session_expired shows the prompt instead of looping!
      redirect: "manual",
    });
    assert.strictEqual(expiredScreenRes.status, 200, "Expired session prompt must render 200 without redirect loop");
    const expiredScreenHtml = await expiredScreenRes.text();
    assert(
      expiredScreenHtml.includes("Session expired, verify again"),
      "Expired MFA page must render friendly 'Session expired, verify again' text"
    );

    // 3j: Manual revocation via /api/admin/security immediately invalidates device
    const revokeRes = await fetch(`${devBase}/api/admin/security`, {
      method: "POST",
      headers: { ...sensitiveHeadersWithTrustedDeviceOnly },
      body: JSON.stringify({ action: "revoke_device", deviceId: tdBody2.device.id }),
    });
    assert.strictEqual(revokeRes.status, 200, "Admin can revoke trusted device");

    const afterRevokeRes = await fetch(`${devBase}/api/admin/overview`, {
      headers: {
        ...adminAal1BaseHeaders,
        Cookie: `admin_trusted_device=${tdCookie2.value}`,
      },
    });
    assert.strictEqual(afterRevokeRes.status, 403, "Revoked trusted device must immediately be rejected");

    // 3k: Audit log recorded create/use/revoke WITHOUT secrets
    const auditRes = await fetch(`${devBase}/api/admin/audit?limit=50`, { headers: adminAal2Headers });
    assert.strictEqual(auditRes.status, 200);
    const auditJson = await auditRes.json();
    const actions = (auditJson.logs || []).map((l) => l.action);
    assert(actions.includes("admin.trusted_device.created"), "Audit log must contain admin.trusted_device.created");
    assert(actions.includes("admin.trusted_device.used"), "Audit log must contain admin.trusted_device.used");
    assert(actions.includes("admin.trusted_device.revoked"), "Audit log must contain admin.trusted_device.revoked");
    const serializedAudit = JSON.stringify(auditJson.logs || []);
    assert(!serializedAudit.includes(tdCookie.value) && !serializedAudit.includes(tdCookie2.value), "Audit logs must NEVER contain raw device tokens");

    console.log("✓ Trusted device lifecycle, scoping, rejections, role-change invalidation, expiry, revocation & audit logging verified!");
  } finally {
    killProc(devProc);
  }

  // -------------------------------------------------------------------------
  // 4. Production Server Check: ADMIN_REQUIRE_MFA=false is STRICTLY IGNORED
  // -------------------------------------------------------------------------
  console.log("\n[4] Verifying production build (next start) strictly IGNORES ADMIN_REQUIRE_MFA=false...");
  const prodPort = "3102";
  const prodBase = `http://localhost:${prodPort}`;
  const prodProc = spawn(
    process.execPath,
    [path.join(process.cwd(), "node_modules/next/dist/bin/next"), "start", "-p", prodPort],
    {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, NODE_ENV: "production", ADMIN_REQUIRE_MFA: "false" },
    }
  );
  let prodLogs = "";
  prodProc.stdout.on("data", (d) => { prodLogs += d.toString(); });
  prodProc.stderr.on("data", (d) => { prodLogs += d.toString(); });

  try {
    const ready = await waitForServer(prodBase, 25000);
    if (!ready) {
      throw new Error(`Production server failed to start:\n${prodLogs}`);
    }

    // Even with ADMIN_REQUIRE_MFA=false set, production rejects admin APIs & test headers
    const prodAdminApi = await fetch(`${prodBase}/api/admin/overview`, {
      headers: {
        "x-test-auth-role": "super_admin",
        "x-test-auth-aal": "aal2",
      },
    });
    assert.strictEqual(
      prodAdminApi.status,
      404,
      "Production build must reject non-authenticated/test-header admin access even when ADMIN_REQUIRE_MFA=false"
    );
    assert(
      prodLogs.includes("ADMIN_SECURITY_WARNING"),
      "Production server must log warning when ADMIN_REQUIRE_MFA=false is configured"
    );
    console.log("✓ Confirmed: Production build ignores ADMIN_REQUIRE_MFA=false and logs security warning!");
  } finally {
    killProc(prodProc);
  }

  console.log("\n========================================================");
  console.log("🎉 ALL ADMIN MFA FRICTION & SECURITY TESTS PASSED!");
  console.log("========================================================\n");
}

runTests().catch((err) => {
  console.error("❌ Admin MFA Friction test failed:", err);
  process.exit(1);
});
