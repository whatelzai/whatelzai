import Image from "next/image";
import { Spotlight } from "./Spotlight";
import { publicEventNow } from "@/lib/public-events/catalog-server";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import {
  gatherings,
  nextCommunitySessions,
  type Activity,
  type CommunitySession,
} from "@/lib/public-events/community";
import { Scene } from "./Scenes";
import "./gatherings.css";

const copy = {
  running: {
    heading: "A run that ends over supper.",
    intro:
      "Meet up to nine other runners in Bishan on Tuesday night. Come solo, then swap stories over a late bite.",
    who: "A regular run can be hard to organise with busy friends. Pick a Tuesday, lace up and meet us in the park. You don’t need to bring a running partner.",
    plan: "We’ll introduce ourselves and go over the route before we head out. Afterwards, join us for dinner or supper, or head home straight from the park.",
    bring:
      "Wear something visible after dark and bring water. The run is free. If you stay for food, just pay for your own meal.",
    question: "How far are we running?",
    answer:
      "We’ll confirm the route, distance and exact meeting point before the run. Check the session page for updates.",
  },
  training: {
    heading: "Bring a task. Try it with AI.",
    intro:
      "What takes you an hour every week? Bring an example to Paya Lebar on Thursday. See how AI handles it and learn how to check the result.",
    who: "Curious about AI? Join a free sharing session for a live demo and questions with up to 30 people. You can come with just a question.",
    plan: "Want hands-on help? Training costs S$20 and is limited to 10 people. Check in at 7 pm and practise on your laptop from 7:30 to 9:30 pm.",
    bring:
      "Try turning rough notes into a follow-up email, then check names, dates and missing details. Bring a sample you can share without exposing private information.",
    question: "Do I need to take both sessions?",
    answer:
      "No. Choose free AI Sharing for a demonstration or paid AI Training for guided practice. The next date shows which format is running.",
  },
  books: {
    heading: "Make time for one more chapter.",
    intro:
      "Start Saturday with your book, breakfast and a little company under the trees in Bishan. Read at your own pace with up to nine other readers.",
    who: "Bring the book you’ve barely started or the one you can’t put down. Any language or genre is welcome. There’s no reading list to catch up on.",
    plan: "We’ll settle in on the grass and read quietly. Over breakfast, tell us about a favourite line or listen for the next book to add to your shelf.",
    bring:
      "Pack a book or e-reader, a mat or towel, water and your own breakfast. The picnic is free to join.",
    question: "Will I have to speak to the group?",
    answer:
      "Sharing is optional. Come for the quiet reading time and join the conversation when you feel like it.",
  },
};
export const keys = Object.keys(gatherings) as Activity[];
export function seriesKey(slug: string) {
  return keys.find((k) => gatherings[k].slug === slug);
}
export function Join({ event }: { event: CommunitySession }) {
  return (
    <Link href={event.path} className="g-join">
      Sign up · {event.price} <ArrowUpRight aria-hidden size={20} />
    </Link>
  );
}
export function HomeEvents() {
  const next = nextCommunitySessions(publicEventNow());
  return (
    <main className="g-page">
      <div className="spot-wrap">
        <Spotlight events={next} />
        <figure className="past-image">
          <Image
            src="/images/events/workshop-november.webp"
            width={960}
            height={1280}
            sizes="(max-width:800px) 95vw, 500px"
            priority
            alt="The workshop presenter speaking into a headset"
          />
          <figcaption>
            Money Mindset × AI Skillset · 12 November 2026
          </figcaption>
        </figure>
      </div>
      <section id="gatherings">
        <h2>Three ways to join us</h2>
        <div className="g-grid">
          {keys.map((k) => (
            <article key={k}>
              <Link className="g-cover" href={"/events/" + gatherings[k].slug}>
                <Scene activity={k} />
                <h3>
                  {gatherings[k].label}
                  <ArrowUpRight aria-hidden />
                </h3>
                <p>
                  {gatherings[k].day} · {gatherings[k].venue}
                </p>
              </Link>
            </article>
          ))}
        </div>
      </section>
      <Link className="g-more" href="/events">
        View the calendar →
      </Link>
    </main>
  );
}
export function Series({ activity }: { activity: Activity }) {
  const s = gatherings[activity],
    c = copy[activity],
    e = nextCommunitySessions(publicEventNow()).find((e) => e.key === activity);
  return (
    <main className="g-page">
      <section className="g-feature">
        <div>
          <div className="g-series-name">
            {activity === "training" ? "Thursday AI Sessions" : s.title}
          </div>
          <h1>{c.heading}</h1>
          <p>{c.intro}</p>
          {e ? (
            <>
              <div className="g-facts">
                <strong>
                  {e.dateLabel} · {e.timeLabel} SGT
                </strong>
                <br />
                {e.venue}, Singapore
                <br />
                {activity === "training" ? e.title + " · " : ""}
                {e.capacity} places total
              </div>
              <Join event={e} />
            </>
          ) : (
            <p>New dates coming soon.</p>
          )}
        </div>
        <Scene activity={activity} />
      </section>
      <div className="g-grid">
        {[
          [activity === "training" ? "Free sharing" : "Who it’s for", c.who],
          [activity === "training" ? "S$20 training" : "How it works", c.plan],
          [
            activity === "training" ? "One task to try" : "What to bring",
            c.bring,
          ],
        ].map(([h, p]) => (
          <section key={h}>
            <h2>{h}</h2>
            <p>{p}</p>
          </section>
        ))}
      </div>
      <details className="g-faq">
        <summary>{c.question}</summary>
        <p>{c.answer}</p>
      </details>
      {e && (
        <aside className="g-band">
          <div>
            <h2>{e.title}</h2>
            {e.dateLabel} · {e.venue}
          </div>
          <Join event={e} />
        </aside>
      )}
      <nav aria-label="More gatherings" className="g-links">
        {keys
          .filter((k) => k !== activity)
          .map((k) => (
            <Link
              className="g-more"
              key={k}
              href={"/events/" + gatherings[k].slug}
            >
              {gatherings[k].label} →
            </Link>
          ))}
      </nav>
    </main>
  );
}
