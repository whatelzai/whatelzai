import type { Metadata } from "next";
import Link from "next/link";
import {
  loadPublicEvents,
  publicEventNow,
} from "@/lib/public-events/catalog-server";
import { nextCommunitySessions } from "@/lib/public-events/community";
import { communityCard, shareMetadata } from "@/lib/public-events/share";
import EventBrowser from "@/components/events/EventBrowser";
import { browseItems, validMonth } from "@/lib/public-events/calendar";
import "../offers.css";
import "./event-experience.css";
import "./catalog.css";
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  ...shareMetadata(communityCard, "/events"),
  title: "Singapore events | WhatELZ AI",
  description:
    "Find community runs, hands-on AI training, reading picnics and workshops in Singapore.",
  alternates: { canonical: "https://whatelz.ai/events" },
};
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; month?: string }>;
}) {
  const query = await searchParams;
  const today = new Date(publicEventNow()).toLocaleDateString("en-CA", {
    timeZone: "Asia/Singapore",
  });
  const now = publicEventNow();
  const events = [
    ...browseItems(await loadPublicEvents(), now),
    ...nextCommunitySessions(now),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const next = events.find((e) => !e.past && !e.cancelled);
  return (
    <main className="field-wrap event-hub">
      <header className="schedule-head">
        <div>
          <h1>Singapore events</h1>
          <p>
            Tuesday Night Run, Thursday AI Sessions and Saturday Picnic Reading.
            All times are Singapore time.
          </p>
        </div>
        <Link href="/events?view=list#previous-sessions" className="text-link">
          Previous sessions ↓
        </Link>
      </header>
      <EventBrowser
        key={`${query.view || "list"}:${query.month || "default"}`}
        events={events}
        today={today}
        initialView={query.view === "calendar" ? "calendar" : "list"}
        initialMonth={
          validMonth(query.month)
            ? query.month
            : next?.date.slice(0, 7) || today.slice(0, 7)
        }
      />
      <p className="event-hub-bottom">
        Keep learning with{" "}
        <Link href="/playbook">The Money &amp; AI Playbook</Link>, or{" "}
        <Link href="/about">read Edmund’s story</Link>.
      </p>
    </main>
  );
}
