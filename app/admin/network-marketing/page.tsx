import {
  WorkspaceFocus,
  WorkspaceFocusLoading,
} from "@/components/admin/WorkspaceFocus";
import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminArea } from "@/components/admin/AdminArea";
export const metadata: Metadata = { title: "NM Business — Admin" };
const links = [
  {
    href: "/admin/network-marketing/goals",
    label: "Quarterly goals",
    description: "See your projected team and the size of each direct branch.",
  },
  {
    href: "/admin/users",
    label: "People",
    description: "Activation, account assignment and AI credits.",
  },
  {
    href: "/admin/network-marketing/app/leads",
    label: "Leads",
    description: "Open your private prospect profiles and next follow-ups.",
  },
  {
    href: "/admin/network-marketing/app/culture",
    label: "Culture",
    description:
      "Explore 超凡 sayings and future 顺育 and Founder’s Club teachings.",
  },
  {
    href: "/admin/calendar-access",
    label: "Founder’s Club access",
    description:
      "Confirm club personas and manage who can see each calendar activity.",
  },
  {
    href: "/admin/network-marketing/app/calendar",
    label: "Founder’s Club calendar",
    description: "See imported community events and plan the next invitation.",
  },
  {
    href: "/admin/network-marketing/app/catalogue",
    label: "Product catalogue",
    description:
      "Browse Malaysia and Singapore price references and source-backed PV/BV explanations.",
  },
  {
    href: "/admin/team",
    label: "Team management",
    description:
      "Explore relationships and update member details, current levels and goals.",
  },
  {
    href: "/admin/network-marketing/app",
    label: "Member workspace",
    description:
      "Open the community app. Each member sees the team information their account is permitted to access.",
  },
];
export default function NetworkMarketingPage() {
  return (
    <AdminArea
      title="NM Business"
      description="Community, content and follow-ups."
      intro={
        <>
          <Suspense fallback={<WorkspaceFocusLoading />}>
            <WorkspaceFocus lane="network-marketing" />
          </Suspense>
          <details className="my-4 border-y py-3">
            <summary className="cursor-pointer font-semibold">
              Weekly rhythm
            </summary>
            <dl className="mt-3 grid grid-cols-[3rem_1fr] gap-y-3 text-sm">
              <dt>Mon</dt>
              <dd>Soon Ye · online evening class</dd>
              <dt>Tue</dt>
              <dd>Night Run · Bishan Park</dd>
              <dt>Wed</dt>
              <dd>Dream Workshop · in person</dd>
              <dt>Thu</dt>
              <dd>AI Build Table or Training · evening</dd>
              <dt>Fri</dt>
              <dd>Founder’s Club · online home gathering</dd>
              <dt>Sat</dt>
              <dd>Picnic Reading · Bishan Park, morning</dd>
            </dl>
          </details>
        </>
      }
      links={[
        {
          href: "/admin/ai-business",
          label: "Events & resources",
          description:
            "Night Run, AI sessions, Picnic Reading and registrations.",
        },
        {
          href: "/admin/marketing",
          label: "Marketing",
          description: "Threads and Instagram · three accounts.",
        },
        ...links.filter((link) => link.label === "Leads"),
      ]}
      groups={[
        {
          label: "Activities & products",
          links: [
            {
              href: "/admin/network-marketing/reports",
              label: "Reports",
              description:
                "Community and marketing updates from your assistants.",
            },
            ...links.filter((link) =>
              ["Founder’s Club calendar", "Product catalogue"].includes(
                link.label,
              ),
            ),
          ],
        },
        {
          label: "Member administration",
          links: links.filter((link) =>
            ["People", "Member workspace"].includes(link.label),
          ),
        },
      ]}
      secondary={links.filter((link) =>
        [
          "Team management",
          "Quarterly goals",
          "Culture",
          "Founder’s Club access",
        ].includes(link.label),
      )}
    />
  );
}
