import { loadUsage } from "@/lib/admin-usage-server";
import { UsageDashboard } from "./UsageDashboard";
import { notFound } from "next/navigation";
import { SettingsTabs } from "@/components/admin/releases/SettingsTabs";
import { accessOwner, loadSessions } from "@/lib/auth/ai-access-server";
import { AccessDashboard } from "./AccessDashboard";

export const metadata = {
  title: "AI access — WhatELZ Admin",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function AiAccessPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const owner = await accessOwner();
  if (!owner) notFound();
  const usage = (await searchParams).tab === "usage";
  const snapshot = await loadSessions(owner);
  const reports =
    usage && snapshot ? await loadUsage(owner, snapshot.sessions) : null;
  return (
    <div className="admin-profile-page">
      <SettingsTabs active="access" />
      {usage ? (
        <UsageDashboard reports={reports} />
      ) : (
        <AccessDashboard snapshot={snapshot} />
      )}
    </div>
  );
}
