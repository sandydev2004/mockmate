import { NextRequest, NextResponse } from "next/server";
import { withAdminApi } from "@/lib/admin-auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { logAdminAction } from "@/lib/audit";
import { appStore } from "@/lib/store";
import {
  TRUSTED_DEVICE_COOKIE_NAME,
  bumpUserSecurityVersion,
  revokeAllTrustedDevicesForUser,
} from "@/lib/admin-trusted-device";
import {
  ADMIN_SESSION_COOKIE_NAME,
  revokeAllAdminSessionsForUser,
} from "@/lib/admin-sessions";

export const dynamic = "force-dynamic";

export const POST = withAdminApi(async (adminUser, req: NextRequest) => {
  const now = new Date().toISOString();
  const supabase = createAdminClient();

  try {
    await supabase
      .from("profiles")
      .update({ admin_session_revoked_at: now, updated_at: now })
      .eq("id", adminUser.id);
  } catch {}

  appStore.updateProfile(adminUser.id, { admin_session_revoked_at: now });

  await Promise.all([
    bumpUserSecurityVersion(adminUser.id),
    revokeAllTrustedDevicesForUser(adminUser.id, "signout_all", {
      id: adminUser.id,
      email: adminUser.email,
      req,
    }),
    revokeAllAdminSessionsForUser(adminUser.id, "signout_all", {
      id: adminUser.id,
      email: adminUser.email,
      req,
    }),
  ]);

  await logAdminAction({
    adminId: adminUser.id,
    adminEmail: adminUser.email,
    action: "admin.signed_out_everywhere",
    targetType: "admin_session",
    targetId: adminUser.id,
    details: { revokedAt: now },
    req,
  });

  const res = NextResponse.json({
    success: true,
    message: "All administrative sessions and trusted devices have been terminated. Please re-verify.",
  });

  // Clear local admin session cookies
  res.cookies.delete("admin_step_up");
  res.cookies.set(ADMIN_SESSION_COOKIE_NAME, "", { path: "/admin", maxAge: 0 });
  res.cookies.set(TRUSTED_DEVICE_COOKIE_NAME, "", { path: "/admin", maxAge: 0 });
  res.cookies.delete("sb-access-token");
  res.cookies.delete("sb-refresh-token");

  return res;
});
