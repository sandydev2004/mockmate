import { getAdminPageContext } from "@/lib/admin-auth";
import { getCurrentUser } from "@/lib/auth";
import { AdminShell } from "@/components/admin/AdminShell";
import { PrivacyBanner } from "@/components/admin/PrivacyBanner";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const headersList = (await headers()) as any;
  const rawPath =
    headersList.get("x-mockmate-path") ||
    headersList.get("x-invoke-path") ||
    headersList.get("next-url") ||
    headersList.get("x-matched-path") ||
    headersList.get("x-forwarded-uri") ||
    headersList.get("x-original-uri") ||
    "";

  const currentPath =
    rawPath.length > 1 && rawPath.endsWith("/") ? rawPath.slice(0, -1) : rawPath;

  const isMfaPage =
    currentPath === "/admin/mfa" ||
    currentPath.startsWith("/admin/mfa/") ||
    currentPath.startsWith("/admin/mfa?");

  // /admin/mfa does not require AAL2 (no loops), only an authenticated session
  if (isMfaPage) {
    const user = await getCurrentUser();
    if (!user) {
      redirect(`/login?redirect=${encodeURIComponent("/admin/mfa")}`);
    }
    return <>{children}</>;
  }

  const adminCtx = await getAdminPageContext(currentPath || "/admin");

  return (
    <AdminShell
      adminUser={{
        email: adminCtx.user.email,
        role: adminCtx.user.role,
        full_name: adminCtx.user.full_name,
      }}
      authContext={{
        authMethod: adminCtx.authMethod,
        contextProof: adminCtx.contextProof,
        mfaBypassInDev: adminCtx.mfaBypassInDev,
        envBypassIgnored: adminCtx.envBypassIgnored,
      }}
    >
      <div className="space-y-6">
        <PrivacyBanner />
        {children}
      </div>
    </AdminShell>
  );
}
