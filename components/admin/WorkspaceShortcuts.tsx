"use client";
import { CalendarDays, Bot, Network, Megaphone } from "lucide-react";
import { adminWorkstreams, pillarLabel } from "@/lib/admin-navigation";
import Link from "./AdminLink";
import { adminUrl } from "@/lib/admin-url";
import { useAdminPreferences } from "./AdminPreferences";
const icons = {
  "ai-business": Bot,
  "network-marketing": Network,
  marketing: Megaphone,
  personal: CalendarDays,
};
export function WorkspaceShortcuts() {
  const { t } = useAdminPreferences();
  return (
    <nav
      className="workspace-icon-grid horizon-workspaces"
      aria-label={t("Workspaces")}
    >
      {adminWorkstreams.slice(1).map((item, i) => {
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
              {String(i + 1).padStart(2, "0")} · {t(pillarLabel(l.label))}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
