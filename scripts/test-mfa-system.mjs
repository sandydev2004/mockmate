import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import {
  extractSecretFromTotpUri,
  formatMfaErrorMessage,
  isMfaDisabledError,
  sortTotpFactorsNewestFirst,
  verifyEnrollmentConsistency,
} from "../src/lib/admin-mfa.ts";

// Reference RFC 6238 TOTP generator to validate URI/secret format parity with Google Authenticator
function base32ToBytes(base32) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = base32.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = "";
  for (const ch of clean) {
    const idx = alphabet.indexOf(ch);
    if (idx === -1) throw new Error(`Invalid Base32 character: ${ch}`);
    bits += idx.toString(2).padStart(5, "0");
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

function generateTotpCode(base32Secret, timestampMs = Date.now()) {
  const key = base32ToBytes(base32Secret);
  const counter = Math.floor(timestampMs / 1000 / 30);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac("sha1", key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const bin =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(bin % 1_000_000).padStart(6, "0");
}

function parseSetCookies(res) {
  const getSetCookie = res.headers.getSetCookie?.bind(res.headers);
  const rawList = getSetCookie ? getSetCookie() : [];
  const parsed = {};
  for (const line of rawList) {
    const firstPart = line.split(";")[0] || "";
    const eqIdx = firstPart.indexOf("=");
    if (eqIdx > 0) {
      parsed[firstPart.slice(0, eqIdx).trim()] = {
        value: firstPart.slice(eqIdx + 1).trim(),
        raw: line,
      };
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

async function runMfaTests() {
  console.log("=== MOCKMATE ADMIN MFA SYSTEM & RECOVERY VERIFICATION ===\n");

  // -------------------------------------------------------------------------
  // 1. Enrollment Consistency, Factor Sorting, URI/Secret Matching & Errors
  // -------------------------------------------------------------------------
  console.log("[1] Testing TOTP enrollment consistency, Google Authenticator URI parity, sorting & errors");

  const sampleSecret = "JBSWY3DPEHPK3PXP";
  const sampleUri = `otpauth://totp/MockMate:admin@mockmate.app?secret=${sampleSecret}&issuer=MockMate`;
  assert.strictEqual(extractSecretFromTotpUri(sampleUri), sampleSecret);
  assert.strictEqual(generateTotpCode(sampleSecret, 59_000).length, 6);

  assert.strictEqual(
    verifyEnrollmentConsistency({
      id: "factor-1",
      totp: { qr_code: "data:image/svg+xml;utf-8,<svg></svg>", secret: sampleSecret, uri: sampleUri },
    }).valid,
    true
  );

  // Mismatched secret between QR URI and manual setup key must fail validation
  assert.strictEqual(
    verifyEnrollmentConsistency({
      id: "factor-1",
      totp: {
        qr_code: "data:image/svg+xml;utf-8,<svg></svg>",
        secret: "OTHERSECRET123456",
        uri: sampleUri,
      },
    }).valid,
    false
  );

  // Existing verified factors must sort newest-first so latest factor isn't eclipsed by stale ones
  const sorted = sortTotpFactorsNewestFirst([
    { id: "old-stale", created_at: "2026-01-01T00:00:00Z" },
    { id: "latest-phone", created_at: "2026-11-30T10:00:00Z" },
    { id: "mid", created_at: "2026-06-01T00:00:00Z" },
  ]);
  assert.strictEqual(sorted[0].id, "latest-phone");

  // Useful error diagnostics instead of blunt "Invalid TOTP"
  assert(
    formatMfaErrorMessage({ message: "MFA challenge expired" }).toLowerCase().includes("challenge expired")
  );
  assert(
    formatMfaErrorMessage({ message: "Invalid TOTP code entered" }, { hasExistingFactor: true }).includes(
      "Automatic time sync"
    )
  );
  assert(
    formatMfaErrorMessage({ code: "mfa_factor_type_not_allowed", message: "MFA factor not allowed" }).includes(
      "not enabled"
    )
  );
  assert.strictEqual(isMfaDisabledError({ code: "mfa_factor_type_not_allowed" }), true);
  console.log("✓ Enrollment secret/URI parity, newest-first sorting & contextual MFA error formatting verified.");

  // -------------------------------------------------------------------------
  // 2. Client Security & Race-Safe Enrollment Code Audit
  // -------------------------------------------------------------------------
  console.log("\n[2] Auditing client MFA component for StrictMode race protection, explicit challenge/verify & zero secret leaks");

  const mfaComp = fs.readFileSync(
    path.join(process.cwd(), "src/components/admin/AdminMfaEnrollment.tsx"),
    "utf-8"
  );
  assert(mfaComp.includes("initInFlightRef") && mfaComp.includes("initSeqRef"), "Must guard against StrictMode double-enroll race");
  assert(mfaComp.includes("supabase.auth.mfa.challenge({ factorId })"), "Must explicitly create challenge");
  assert(
    mfaComp.includes("challengeId: challengeData.id") && mfaComp.includes("supabase.auth.mfa.verify("),
    "Must explicitly pair factorId + challengeId in verify()"
  );
  assert(mfaComp.includes('issuer: "MockMate"'), "Enrollment must pass issuer: MockMate");
  assert(mfaComp.includes("verifyEnrollmentConsistency"), "Must verify QR URI & manual secret consistency");
  assert(!mfaComp.includes("SUPABASE_SERVICE_ROLE_KEY"), "Client component must never reference service_role");
  assert(!mfaComp.includes("createAdminClient"), "Client component must never import admin client");
  assert(
    !mfaComp.includes("for (const factor of allFactors)") &&
      mfaComp.includes("NEVER delete existing factors automatically"),
    "Client enrollment must NEVER auto-delete existing factors on load"
  );
  assert(
    !/console\.\w+\([^)]*(secretKey|verifyCode|recoveryCredential|totp\.secret|qr_code)/.test(mfaComp),
    "Client component must never console-log secretKey, codes, QR, or credentials"
  );
  console.log("✓ Client MFA code verified: race-locked enroll, explicit challenge+verify, zero service_role/secret leakage.");

  // -------------------------------------------------------------------------
  // 3. Live Next Dev Server Flow: Logout/Login, AAL2 Access & Safe MFA Recovery
  // -------------------------------------------------------------------------
  console.log("\n[3] Running live Next.js flow checks (logout, recovery validation, AAL2 enforcement)...");
  const port = "3103";
  const baseUrl = `http://localhost:${port}`;
  const serverProc = spawn(
    process.execPath,
    [path.join(process.cwd(), "node_modules/next/dist/bin/next"), "dev", "--webpack", "-p", port],
    {
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        NODE_ENV: "development",
        NEXT_DIST_DIR: ".next-test-mfa",
        ADMIN_REQUIRE_MFA: "",
        ADMIN_RECOVERY_KEY: "test-server-recovery-key-987654",
        NEXT_PUBLIC_SUPABASE_URL: "https://mockmate-demo.supabase.co",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "mockmate-demo-anon-key",
        SUPABASE_SERVICE_ROLE_KEY: "mockmate-demo-service-role-key-0123456789",
      },
    }
  );
  let srvLogs = "";
  serverProc.stdout.on("data", (d) => { srvLogs += d.toString(); });
  serverProc.stderr.on("data", (d) => { srvLogs += d.toString(); });

  try {
    const ready = await waitForServer(baseUrl, 45000);
    if (!ready) {
      throw new Error(`Next dev server failed to start:\n${srvLogs}`);
    }

    const candidateHeaders = {
      "Content-Type": "application/json",
      "x-test-auth-id": "cand-mfa-test",
      "x-test-auth-email": "candidate@mockmate.internal",
      "x-test-auth-role": "user",
    };

    const adminAal1Headers = {
      "Content-Type": "application/json",
      "x-test-auth-id": "admin-mfa-test-1",
      "x-test-auth-email": "admin-mfa@mockmate.internal",
      "x-test-auth-role": "super_admin",
      "x-test-auth-mfa-enrolled": "true",
      "x-test-auth-aal": "aal1",
    };

    const adminAal2Headers = {
      ...adminAal1Headers,
      "x-test-auth-aal": "aal2",
    };

    // 3a: Logout clears admin_session & admin_step_up cookies cleanly
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, { method: "POST" });
    assert.strictEqual(logoutRes.status, 200);
    const logoutCookies = parseSetCookies(logoutRes);
    assert(logoutCookies.admin_session?.raw.includes("Max-Age=0"), "Logout must expire admin_session cookie");
    assert(logoutCookies.admin_step_up?.raw.includes("Max-Age=0"), "Logout must expire admin_step_up cookie");

    // 3b: AAL1 admin blocked from /admin (redirects to /admin/mfa) & /api/admin/overview (403)
    const adminPageAal1 = await fetch(`${baseUrl}/admin`, {
      headers: adminAal1Headers,
      redirect: "manual",
    });
    assert.strictEqual(adminPageAal1.status, 307);
    assert((adminPageAal1.headers.get("location") || "").includes("/admin/mfa"));

    const apiAal1 = await fetch(`${baseUrl}/api/admin/overview`, { headers: adminAal1Headers });
    assert.strictEqual(apiAal1.status, 403);

    // 3c: AAL2 admin succeeds on both /admin and /api/admin/overview
    const adminPageAal2 = await fetch(`${baseUrl}/admin`, {
      headers: adminAal2Headers,
      redirect: "manual",
    });
    assert.strictEqual(adminPageAal2.status, 200);

    const apiAal2 = await fetch(`${baseUrl}/api/admin/overview`, { headers: adminAal2Headers });
    assert.strictEqual(apiAal2.status, 200);

    // 3d: MFA recovery endpoint strictly guards identity & explicit confirmation
    const unauthRecovery = await fetch(`${baseUrl}/api/admin/auth/mfa-recovery`);
    assert.strictEqual(unauthRecovery.status, 404, "Logged-out recovery must return 404");

    const candRecovery = await fetch(`${baseUrl}/api/admin/auth/mfa-recovery`, {
      headers: candidateHeaders,
    });
    assert.strictEqual(candRecovery.status, 404, "Non-admin recovery must return 404");

    // Reject missing confirmation box
    const noAckRecovery = await fetch(`${baseUrl}/api/admin/auth/mfa-recovery`, {
      method: "POST",
      headers: adminAal1Headers,
      body: JSON.stringify({
        verificationMethod: "password",
        credential: "valid-test-password",
        confirmPhrase: "RESET MFA",
        acknowledgeRemoval: false,
      }),
    });
    assert.strictEqual(noAckRecovery.status, 400, "Must refuse recovery without explicit checkbox");

    // Reject wrong confirmation phrase
    const badConfirmRecovery = await fetch(`${baseUrl}/api/admin/auth/mfa-recovery`, {
      method: "POST",
      headers: adminAal1Headers,
      body: JSON.stringify({
        verificationMethod: "password",
        credential: "valid-test-password",
        confirmPhrase: "wrong",
        acknowledgeRemoval: true,
      }),
    });
    assert.strictEqual(badConfirmRecovery.status, 400, "Must refuse recovery without exact RESET MFA phrase");

    // Reject invalid password
    const wrongPassRecovery = await fetch(`${baseUrl}/api/admin/auth/mfa-recovery`, {
      method: "POST",
      headers: adminAal1Headers,
      body: JSON.stringify({
        verificationMethod: "password",
        credential: "wrong-password",
        confirmPhrase: "RESET MFA",
        acknowledgeRemoval: true,
      }),
    });
    assert.strictEqual(wrongPassRecovery.status, 401, "Must reject wrong account password");

    // Reject invalid recovery key
    const wrongKeyRecovery = await fetch(`${baseUrl}/api/admin/auth/mfa-recovery`, {
      method: "POST",
      headers: adminAal1Headers,
      body: JSON.stringify({
        verificationMethod: "recovery_key",
        credential: "wrong-key",
        confirmPhrase: "RESET MFA",
        acknowledgeRemoval: true,
      }),
    });
    assert.strictEqual(wrongKeyRecovery.status, 401, "Must reject invalid recovery key");

    // Accept valid recovery key + explicit confirmation, NEVER grant AAL2 automatically
    const validRecovery = await fetch(`${baseUrl}/api/admin/auth/mfa-recovery`, {
      method: "POST",
      headers: adminAal1Headers,
      body: JSON.stringify({
        verificationMethod: "recovery_key",
        credential: "test-server-recovery-key-987654",
        confirmPhrase: "RESET MFA",
        acknowledgeRemoval: true,
      }),
    });
    assert.strictEqual(validRecovery.status, 200, "Valid identity + explicit confirm must reset factors");
    const recJson = await validRecovery.json();
    assert.strictEqual(recJson.nextStep, "enroll_required");
    const recCookies = parseSetCookies(validRecovery);
    assert(recCookies.admin_session?.raw.includes("Max-Age=0"), "Recovery must clear admin_session");
    assert(recCookies.admin_trusted_device?.raw.includes("Max-Age=0"), "Recovery must clear trusted device");

    // Audit log check: recovery recorded WITHOUT leaking credential/recovery key
    const auditRes = await fetch(`${baseUrl}/api/admin/audit?limit=30`, { headers: adminAal2Headers });
    assert.strictEqual(auditRes.status, 200);
    const auditText = await auditRes.text();
    assert(auditText.includes("admin.mfa.recovery_reset"), "Audit log must record admin.mfa.recovery_reset");
    assert(!auditText.includes("test-server-recovery-key-987654"), "Audit log must never contain recovery key");
    assert(!auditText.includes("valid-test-password"), "Audit log must never contain password");

    console.log("✓ Live logout cleanup, AAL1/AAL2 gating, identity-verified MFA recovery & audit redaction verified!");
  } finally {
    killProc(serverProc);
  }

  console.log("\n========================================================");
  console.log("🎉 ALL ADMIN MFA ENROLLMENT, VERIFY & RECOVERY TESTS PASSED!");
  console.log("========================================================\n");
}

runMfaTests().catch((err) => {
  console.error("❌ MFA system verification failed:", err);
  process.exit(1);
});
