import EventQuotes from "@/components/events/EventQuotes";
import CatalogPage from "@/components/events/CatalogPage";
import { publicEventMetadata } from "@/lib/public-events/page";
import { Series, seriesKey } from "@/components/events/Gatherings";
import { Buddy } from "@/components/events/Buddy";
import { communityById, gatherings } from "@/lib/public-events/community";
import {
  loadPublicEvents,
  publicEventNow,
} from "@/lib/public-events/catalog-server";
import { registrationCookie } from "@/lib/public-events/map";
import { platformRegistrationEnabled } from "@/lib/platform-event-registration";
import { cookies } from "next/headers";
import Link from "next/link";
import RegistrationForm from "../register/RegistrationForm";
import "../../offers.css";
import "../event-experience.css";
import "../catalog.css";
export const dynamic = "force-dynamic";
type Props = { params: Promise<{ date: string }> };
export async function generateMetadata({ params }: Props) {
  const { date } = await params;
  const k = seriesKey(date);
  if (k) {
    const series = gatherings[k];
    const title = series.day + " " + series.label + " in Singapore";
    const description = {
      running:
        "Join a free run at Bishan–Ang Mo Kio Park and stay for supper. Come solo or with a friend.",
      training:
        "Free AI Build Table in Bishan, 7–9 pm, or S$20 hands-on AI Training in Paya Lebar. Bring your own laptop.",
      books:
        "Bring your own book and breakfast to Bishan–Ang Mo Kio Park. Read together on Saturday mornings for free.",
    }[k];
    const url = "https://whatelz.ai/events/" + date;
    const images = [
      "https://whatelz.ai/api/og?" +
        new URLSearchParams({
          title: series.day + " " + series.label,
          subtitle:
            k === "training"
              ? "Free AI Build Table in Bishan · S$20 training in Paya Lebar"
              : series.venue + " · " + series.timeLabel + " · Free",
        }),
    ];
    return {
      title,
      description,
      alternates: { canonical: url },
      openGraph: { title, description, url, images, type: "website" as const },
      twitter: {
        card: "summary_large_image" as const,
        title,
        description,
        images,
      },
    };
  }
  const session = communityById(date, publicEventNow());
  if (session)
    return {
      title: session.title + " · " + session.dateLabel,
      robots: { index: false },
      referrer: "no-referrer" as const,
    };
  return publicEventMetadata(date);
}
export default async function Page({ params }: Props) {
  const { date } = await params;
  const activity = seriesKey(date);
  if (activity) return <Series activity={activity} />;
  const now = publicEventNow();
  const e = communityById(date, now);
  if (!e) return <CatalogPage alias={date} path={`/events/${date}`} />;
  const hasSignup = Boolean(
    (await cookies()).get(registrationCookie(e))?.value,
  );
  const closed = Date.parse(e.startsAt) <= now;
  const enabled =
    platformRegistrationEnabled() &&
    (await loadPublicEvents()).some(
      (row) => row.id === e.id && row.registrationUrl === e.path,
    );
  return (
    <main className="field-wrap event-signup-v2">
      <Link className="event-back-link" href={"/events/" + e.slug}>
        ← {e.label}
      </Link>
      <div className="event-signup-grid">
        <aside className="event-signup-summary">
          <Buddy pose={e.key} />
          <div className="event-signup-summary-copy">
            <h2>{e.title}</h2>
            <p>
              {e.id} · {e.price} · {e.capacity} places total
            </p>
            <p>
              <strong>{e.dateLabel}</strong>
              <br />
              {e.timeLabel} SGT
              <br />
              {e.venue}
            </p>
            <p>{e.note}</p>
            {e.kind !== "sharing" && (
              <p>
                {e.key === "training" ? "Exact room" : "Exact meeting point"} to
                be announced.
              </p>
            )}
            <a href={e.calendar} target="_blank" rel="noopener noreferrer">
              Add to Google Calendar ↗
            </a>
          </div>
        </aside>
        <section className="event-signup-panel">
          <header>
            <h1>{closed ? "Registration closed" : "Join us"}</h1>
            <p>
              {closed
                ? "See the series page for the next date."
                : e.amount
                  ? "You’ll complete payment on Stripe. We’ll email your ticket once payment is confirmed."
                  : "Register for free and we’ll email your ticket."}
            </p>
          </header>
          {hasSignup || (!closed && enabled) ? (
            <RegistrationForm
              key={e.id}
              eventId={e.id}
              price={e.price}
              checkExisting={hasSignup}
            />
          ) : !closed ? (
            <p>
              Registration is currently unavailable.{" "}
              <Link href="/contact">Contact Edmund</Link>
            </p>
          ) : null}
        </section>
      </div>
      {Date.parse(e.endsAt) <= now && <EventQuotes id={e.id} />}
    </main>
  );
}
