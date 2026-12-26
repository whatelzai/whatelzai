"use client";
import { Heart, Network } from "lucide-react";
import { adminWorkstreams, pillarLabel } from "@/lib/admin-navigation";
import Link from "./AdminLink";
import { adminUrl } from "@/lib/admin-url";
import { useAdminPreferences } from "./AdminPreferences";
const icons = {
  "network-marketing": Network,

  personal: Heart,
};
export function WorkspaceShortcuts() {
  const { t } = useAdminPreferences();
  return (
    <nav
      className="workspace-icon-grid horizon-workspaces"
      aria-label={t("Workspaces")}
    >
      {adminWorkstreams.slice(1).map((item) => {
        const l = { ...item, lane: item.path.slice(7) as keyof typeof icons };
        const Icon = icons[l.lane];
        return (
          <Link
            key={l.lane}
            href={adminUrl(l.path)}
            className="workspace-shortcut"
            data-lane={l.lane}
          >
            <span className="workspace-shortcut-icon">
              <Icon size={26} aria-hidden="true" />
            </span>
            <span className="workspace-shortcut-label">
              {t(pillarLabel(l.label))}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
