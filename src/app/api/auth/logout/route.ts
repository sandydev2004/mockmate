import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ADMIN_SESSION_COOKIE_NAME } from "@/lib/admin-sessions";

export async function POST() {
  try {
    const supabase = await createClient();
    await supabase.auth.signOut();
    const res = NextResponse.json({ success: true, message: "Logged out" });
    // Clear volatile admin session and fresh step-up cookies so re-login begins cleanly
    res.cookies.set(ADMIN_SESSION_COOKIE_NAME, "", { path: "/admin", maxAge: 0 });
    res.cookies.set("admin_step_up", "", { path: "/", maxAge: 0 });
    return res;
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function DELETE() {
  return POST();
}
