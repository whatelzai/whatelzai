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
    intro:
      "Run with us at Bishan–Ang Mo Kio Park, then pull up a chair for supper. The conversation often starts on the path.",
    who: "Come if you enjoy running and would like familiar faces to run with after work. You can come alone, and you’re welcome to head home before dinner.",
    plan: "We meet in the park, introduce ourselves and go over the route before setting off. Afterwards, anyone who’s hungry can join for dinner or supper.",
    bring:
      "Wear running shoes and something visible after dark. Bring water and money for your own meal. The run itself is free.",
  },
  training: {
    intro:
      "Bring a question about AI or a task you keep putting off. On Thursdays in Paya Lebar, we work through real examples together.",
    who: "AI Sharing is free and suits curious beginners. Come watch a demo and ask questions. Choose the S$20 training if you want guided practice on your own laptop.",
    plan: "For training, check in from 7 pm. From 7:30 to 9:30 pm, try a task, compare results with the group and refine what you asked the tool to do.",
    bring:
      "Bring a question for sharing or a charged laptop for training. Choose a sample task you can discuss without sharing confidential information.",
  },
  books: {
    intro:
      "Pack a book and breakfast. We’ll meet under the trees at Bishan–Ang Mo Kio Park for a quiet Saturday morning with other readers.",
    who: "Come if you want time to read or someone to swap recommendations with. Start a new novel or pick up where you left off. There’s no assigned book.",
    plan: "We settle in together and read our own books. Over breakfast, share a line that stayed with you or just listen to what others are reading.",
    bring:
      "Bring a book in any language, a mat or towel, water and your own breakfast. An e-reader is welcome too.",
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
      <header className="g-intro">
        <h1>Meet people in Singapore.</h1>
        <p>
          Come on your own. Join us for a run, try AI together or spend a
          morning reading in the park.
        </p>
      </header>
      <div className="g-grid">
        {keys.map((key) => {
          const s = gatherings[key],
            e = next.find((e) => e.key === key),
            path = "/events/" + s.slug;
          return (
            <article key={key}>
              <Link href={path} className="g-cover">
                <Scene activity={key} />
                <h2>
                  {s.label} <ArrowUpRight aria-hidden />
                </h2>
              </Link>
              <p>
                {s.day} · {s.timeLabel} <br />
                {s.venue}
              </p>
              <p>
                {key === "training"
                  ? "Free AI Sharing or S$20 hands-on training. Check the next session below."
                  : key === "books"
                    ? "Read your own book over breakfast, then trade recommendations."
                    : "Meet for an evening run and stay for supper if you like."}
              </p>
              <Link className="g-more" href={path}>
                What to expect →
              </Link>
              {e ? (
                <div className="g-action">
                  <strong>
                    {e.dateLabel} ·{" "}
                    {e.kind === "training"
                      ? "Training"
                      : e.kind === "sharing"
                        ? "Sharing"
                        : s.label}
                  </strong>
                  <Join event={e} />
                </div>
              ) : (
                <p>New dates coming soon.</p>
              )}
            </article>
          );
        })}
      </div>
      <Link className="g-more" href="/events">
        View the events calendar →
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
      <Link className="g-more" href="/events">
        ← All events
      </Link>
      <section className="g-feature">
        <div>
          <h1>{activity === "training" ? "Thursday AI Sessions" : s.title}</h1>
          <p>{c.intro}</p>
          {e ? (
            <>
              <strong>
                {e.dateLabel} · {e.timeLabel} SGT
              </strong>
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
          ["Who it’s for", c.who],
          ["How it works", c.plan],
          ["What to bring", c.bring],
        ].map(([h, p]) => (
          <section key={h}>
            <h2>{h}</h2>
            <p>{p}</p>
          </section>
        ))}
      </div>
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
