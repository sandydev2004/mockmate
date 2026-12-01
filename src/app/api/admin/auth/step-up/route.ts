import { NextRequest, NextResponse } from "next/server";
import { clearFailures, recordFailure, withAdminApi } from "@/lib/admin-auth";
import { createStepUpToken } from "@/lib/step-up";
import { createClient } from "@/lib/supabase/server";
import { logAdminAction } from "@/lib/audit";
import { z } from "zod";

export const dynamic = "force-dynamic";

const stepUpSchema = z.object({
  code: z
    .string()
    .transform((v) => v.replace(/\D/g, "").trim())
    .refine((v) => /^\d{6}$/.test(v), "A fresh 6-digit authenticator (TOTP) code is required."),
});

export const POST = withAdminApi(
  async (adminUser, req: NextRequest) => {
    const body = await req.json().catch(() => null);
    const validated = stepUpSchema.safeParse(body);

    if (!validated.success) {
      return NextResponse.json(
        {
          error: validated.error.issues[0]?.message || "Fresh 6-digit TOTP code required",
        },
        { status: 400 }
      );
    }

    const code = validated.data.code;
    const ip =
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      req.headers.get("x-real-ip") ||
      "127.0.0.1";

    const isTestMode =
      process.env.NODE_ENV !== "production" && Boolean(req.headers.get("x-test-auth-role"));

    if (!isTestMode) {
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

      if (!supabaseUrl || !anonKey || supabaseUrl.includes("mockmate-demo")) {
        return NextResponse.json(
          { error: "Supabase MFA is not configured in this environment." },
          { status: 503 }
        );
      }

      const supabase = await createClient();
      const { data: factorsData, error: factorsErr } = await supabase.auth.mfa.listFactors();

      if (factorsErr) {
        return NextResponse.json(
          { error: factorsErr.message || "Unable to inspect authenticator factors." },
          { status: 500 }
        );
      }

      const verifiedFactor = factorsData?.totp?.find((f) => f.status === "verified");
      if (!verifiedFactor) {
        return NextResponse.json(
          {
            error: "No verified Google Authenticator (TOTP) factor found. Please enroll at /admin/mfa.",
            code: "MFA_NOT_ENROLLED",
          },
          { status: 403 }
        );
      }

      const { error: verifyErr } = await supabase.auth.mfa.challengeAndVerify({
        factorId: verifiedFactor.id,
        code,
      });

      if (verifyErr) {
        recordFailure(ip);
        await logAdminAction({
          adminId: adminUser.id,
          adminEmail: adminUser.email,
          action: "admin.step_up.failed",
          targetType: "admin_session",
          targetId: adminUser.id,
          details: { reason: "invalid_totp_code" },
          req,
        });
        return NextResponse.json(
          { error: verifyErr.message || "Invalid 6-digit authenticator code. Please try again." },
          { status: 401 }
        );
      }
    }

    clearFailures(ip);
    const token = createStepUpToken(adminUser.id);

    await logAdminAction({
      adminId: adminUser.id,
      adminEmail: adminUser.email,
      action: "admin.step_up.verified",
      targetType: "admin_session",
      targetId: adminUser.id,
      details: { validitySeconds: 300 },
      req,
    });

    const res = NextResponse.json({
      success: true,
      stepUpToken: token,
      expiresInSeconds: 300,
      message: "Fresh TOTP re-authentication verified. Valid for 5 minutes.",
    });

    res.cookies.set("admin_step_up", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      maxAge: 300,
      path: "/",
    });

    return res;
  },
  { allowTrustedDevice: true }
);
