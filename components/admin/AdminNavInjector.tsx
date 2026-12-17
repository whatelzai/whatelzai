"use client";

import { useRegisterNav } from "@/lib/shell/nav-registry";

const ADMIN_NAV = [
  { type: "link" as const, href: "/admin", label: "Dashboard" },
  { type: "link" as const, href: "/admin/marketing", label: "Marketing" },
  { type: "link" as const, href: "/admin/media", label: "Media" },
  { type: "link" as const, href: "/admin/presence", label: "Presence" },
  { type: "link" as const, href: "/admin/blog", label: "Blog" },
];

export function AdminNavInjector() {
  useRegisterNav(ADMIN_NAV);
  return null;
}
