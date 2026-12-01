import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { isAdminRole } from "@/lib/admin-permissions";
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

/**
 * Invoked after a password update/reset so any admin trusted devices and sessions
 * for this user are immediately invalidated (requires fresh TOTP on next admin login).
 */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await bumpUserSecurityVersion(user.id);

  if (isAdminRole(user.role)) {
    await Promise.all([
      revokeAllTrustedDevicesForUser(user.id, "password_changed", {
        id: user.id,
        email: user.email,
        req,
      }),
      revokeAllAdminSessionsForUser(user.id, "password_changed", {
        id: user.id,
        email: user.email,
        req,
      }),
    ]);
  }

  const res = NextResponse.json({ success: true });
  res.cookies.set(TRUSTED_DEVICE_COOKIE_NAME, "", { path: "/admin", maxAge: 0 });
  res.cookies.set(ADMIN_SESSION_COOKIE_NAME, "", { path: "/admin", maxAge: 0 });
  res.cookies.set("admin_step_up", "", { path: "/", maxAge: 0 });
  return res;
}
