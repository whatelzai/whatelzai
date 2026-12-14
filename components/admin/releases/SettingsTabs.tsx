"use client";
import Link from "../AdminLink";
import { useAdminPreferences } from "../AdminPreferences";
import { adminUrl } from "@/lib/admin-url";
export function SettingsTabs({
  active,
}: {
  active: "preferences" | "releases" | "access";
}) {
  const { t } = useAdminPreferences();
  return (
    <nav className="admin-settings-tabs" aria-label={t("Settings sections")}>
      <Link
        href={adminUrl("/admin/profile")}
        aria-current={active === "preferences" ? "page" : undefined}
      >
        {t("Preferences")}
      </Link>
      <Link
        href={adminUrl("/admin/profile/ai-access")}
        aria-current={active === "access" ? "page" : undefined}
      >
        {t("AI access")}
      </Link>
      <Link
        href={adminUrl("/admin/profile?tab=releases")}
        aria-current={active === "releases" ? "page" : undefined}
      >
        {t("Release notes")}
      </Link>
    </nav>
  );
}
