import { weosAccess } from "@/lib/weos-role-server";
import { canUseBusinessTools, roleLabels } from "@/lib/weos-roles";
import { myCommunityRoles } from "@/lib/communities/server";
import { MemberPass } from "@/components/fcos/MemberPass";
import { memberTranslator } from "@/lib/fcos/language-server";
import { isOwnerUser } from "@/lib/admin-policy";
import { LanguageSwitch } from "./LanguageSwitch";
import { Suspense } from "react";
import { ReleaseArchive } from "@/components/releases/ReleaseArchive";
import { AppHeader } from "@/components/fcos/AppHeader";
import { redirect } from "next/navigation";
import Image from "next/image";
import Link from "@/components/fcos/MemberLink";
import {
  LogOut,
  Sparkles,
  ArrowUpRight,
  ShieldCheck,
  UsersRound,
} from "lucide-react";
import { ensureUserRow } from "@/lib/users";
import { MemberNav } from "@/components/culture/MemberNav";
import { SignOutButton } from "@/components/auth/AuthControls";
import { InstallAppButton } from "@/components/fcos/AppInstallation";
import { DisconnectMcp } from "./DisconnectMcp";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Profile · weOS",
  robots: { index: false, follow: false },
};
const card =
  "rounded-[2rem] bg-white p-6 shadow-[0_8px_35px_rgba(0,0,0,0.035)] sm:p-8";
export default async function Profile({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; before?: string }>;
}) {
  const user = await ensureUserRow();
  if (!user) redirect("/sign-in");
  const { tab, before } = await searchParams;
  const { language, t } = await memberTranslator();
  const releasesTab = tab === "releases";
  const communityRoles = !releasesTab ? await myCommunityRoles() : [];
  const roleAccess = await weosAccess();
  const business = canUseBusinessTools(roleAccess.role);
  const firstName = user.name?.split(" ")[0] || "friend";
  return (
    <main className="fcos-tab-page fcos-profile-page mx-auto min-h-dvh max-w-5xl space-y-6 bg-weos-paper px-5 pb-8 pt-6 text-zinc-950 sm:px-8">
      <AppHeader
        title={releasesTab ? "Release notes" : "Profile"}
        end={
          <SignOutButton>
            <button
              aria-label={t("Sign out")}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-red-50 text-red-600"
            >
              <LogOut size={20} aria-hidden="true" />
            </button>
          </SignOutButton>
        }
      />
      <MemberNav current="/profile" compact persistent />
      {!releasesTab && <LanguageSwitch />}
      {!releasesTab && (
        <section className="flex items-center gap-4 py-3 sm:gap-6">
          <div className="grid h-24 w-24 shrink-0 place-items-center overflow-hidden rounded-full border-4 border-yellow-100 bg-yellow-50 text-3xl font-semibold text-weos-ink sm:h-28 sm:w-28">
            {user.image_url ? (
              <Image
                src={user.image_url}
                alt=""
                width={112}
                height={112}
                unoptimized
                className="h-full w-full object-cover"
              />
            ) : (
              firstName.slice(0, 1).toUpperCase()
            )}
          </div>
          <div className="min-w-0">
            <h2 className="text-[1.7rem] font-bold leading-tight tracking-tight sm:text-4xl">
              {t("Welcome back,")}
              <br />
              {firstName}.
            </h2>
            <p className="mt-2 text-sm leading-6 text-zinc-500">
              {"weOS role:"}{" "}
              <strong className="font-semibold uppercase text-zinc-600">
                {roleLabels[roleAccess.role]}
              </strong>
            </p>
            <span className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-yellow-50 px-3 py-1 text-[11px] font-semibold text-weos-ink">
              <Sparkles size={13} aria-hidden="true" />
              {t("Prepare · connect · grow")}
            </span>
          </div>
        </section>
      )}
      {releasesTab && (
        <Link
          href="/profile"
          className="inline-flex min-h-11 items-center text-sm text-zinc-500"
        >
          ← {t("Back to Profile")}
        </Link>
      )}
      {releasesTab ? (
        <Suspense
          fallback={
            <p role="status" className="py-5 text-sm text-zinc-500">
              {t("Loading release notes…")}
            </p>
          }
        >
          <ReleaseArchive before={before} />
        </Suspense>
      ) : (
        <div className="space-y-5">
          <MemberPass
            name={user.name || t("Your account")}
            email={user.email}
            persona={roleLabels[roleAccess.role]}
            title={t("Member Pass")}
          />
          {business && communityRoles.length > 0 && (
            <section className={`${card} space-y-3`}>
              <h2 className="text-base font-semibold">Community roles</h2>
              {communityRoles.map((role) => (
                <Link
                  key={role.communityId}
                  href={`/communities?community=${role.communityId}`}
                  className="flex min-h-11 items-center justify-between gap-3 text-sm"
                >
                  <span>{role.community}</span>
                  <strong className="font-medium">{role.label}</strong>
                </Link>
              ))}
            </section>
          )}
          <section className={`${card} space-y-5`}>
            {business && (
              <Link
                href="/team"
                className="flex items-center justify-between text-sm font-semibold"
              >
                <span className="flex items-center gap-3">
                  <UsersRound
                    size={20}
                    className="text-weos-ink"
                    aria-hidden="true"
                  />
                  {t("View my team")}
                </span>
                <ArrowUpRight size={17} aria-hidden="true" />
              </Link>
            )}
            <div className="border-t border-zinc-100 pt-5">
              <InstallAppButton language={language} />
            </div>
            <DisconnectMcp />
            {isOwnerUser(user) && (
              <Link
                href="/profile/connections"
                className="flex min-h-11 items-center justify-between border-t border-zinc-100 pt-5 text-sm font-semibold"
              >
                <span>Social connections</span>
                <ArrowUpRight size={17} aria-hidden="true" />
              </Link>
            )}
            <p className="flex items-start gap-2 text-xs leading-5 text-zinc-400">
              <ShieldCheck
                size={17}
                className="mt-0.5 shrink-0"
                aria-hidden="true"
              />
              {t(
                "Baobei profiles and saved HQH/HHH are visible to your team unless hidden. Signing in does not automatically link a team profile.",
              )}
            </p>
          </section>
          <Link
            href="/profile?tab=releases"
            className="flex min-h-11 items-center justify-between px-2 text-sm text-zinc-500 hover:text-zinc-800"
          >
            <span>{t("Release notes")}</span>
            <span aria-hidden="true">→</span>
          </Link>
        </div>
      )}
    </main>
  );
}
