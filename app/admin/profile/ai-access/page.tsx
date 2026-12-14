import { notFound } from "next/navigation";
import { SettingsTabs } from "@/components/admin/releases/SettingsTabs";
import { accessOwner, loadSessions } from "@/lib/auth/ai-access-server";
import { AccessDashboard } from "./AccessDashboard";

export const metadata = {
  title: "AI access — WhatELZ Admin",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function AiAccessPage() {
  const owner = await accessOwner();
  if (!owner) notFound();
  const snapshot = await loadSessions(owner);
  return (
    <div className="admin-profile-page">
      <SettingsTabs active="access" />
      <AccessDashboard snapshot={snapshot} />
    </div>
  );
}
