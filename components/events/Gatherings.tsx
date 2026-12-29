import { pillars } from "./tagline";
import { Buddy } from "./Buddy";
import { Spotlight } from "./Spotlight";
import { MeetingPoint } from "./MeetingPoint";
import { publicEventNow } from "@/lib/public-events/catalog-server";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import {
  activities,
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
    answer: "We’ll confirm the route and distance before the run.",
  },
  training: {
    heading: "Bring a task. Try it with AI.",
    intro:
      "What takes you an hour every week? Bring your own laptop and try solving it alongside other builders in Bishan, or join a guided workshop in Paya Lebar.",
    who: "Join up to nine others in Bishan from 7 to 9 pm. Bring your own laptop, work on your own project and swap ideas when you get stuck. Each session is independent. Exact venue TBC.",
    plan: "Want hands-on help? Training in Paya Lebar costs S$20 and is limited to 10 people. Check in at 7 pm and practise on your laptop from 7:30 to 9:30 pm.",
    bring:
      "Try turning rough notes into a follow-up email, then check names, dates and missing details. Bring a sample you can share without exposing private information.",
    question: "Do I need to take both sessions?",
    answer:
      "No. Come to any free AI Build Table or book paid AI Training for guided practice. The next date shows which format is running.",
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
    <main className="g-page g-home">
      <div className="spot-wrap">
        <Spotlight events={next} />
      </div>
      <section id="gatherings">
        <header>
          <h2>Pick your kind of day.</h2>
          <Link className="g-more" href="/events">
            All dates <ArrowUpRight size={18} />
          </Link>
        </header>
        <div className="chapter-stack">
          {activities.map((k, i) => {
            const s = gatherings[k];
            return (
              <Link
                key={k}
                className="chapter"
                data-pose={k}
                href={"/events/" + s.slug}
                style={{ top: 104 + i * 64 }}
              >
                <div>
                  <strong>
                    {pillars[k]} {s.day} ·{" "}
                    {next.find((event) => event.key === k)?.timeLabel ??
                      s.timeLabel}
                  </strong>
                  <h3>{s.label}</h3>
                  <p>
                    {k === "running"
                      ? "A run around Bishan and an open invitation to supper. Come solo and meet someone to run with next week."
                      : k === "training"
                        ? "Bring your laptop to a free AI Build Table in Bishan or join S$20 hands-on AI Training in Paya Lebar."
                        : "An unhurried morning under the trees. Bring a book and breakfast. Read quietly, then swap recommendations."}
                  </p>
                  <span className="g-more">
                    Explore {s.label} <ArrowUpRight size={19} />
                  </span>
                </div>
                <Scene activity={k} />
              </Link>
            );
          })}
        </div>
      </section>
      <section className="host-note">
        <div>
          <Buddy pose="books" />
          <h2>Why I host these.</h2>
        </div>
        <div>
          <p>I want to make 100 new friends in Singapore.</p>
          <p>
            I could ask a stranger to meet for coffee. But I’d rather ask what
            they’re reading, where they run, or what they’ve managed to get a
            bot to do.
          </p>
          <p>
            So I’ve put all three on my calendar. Come along, even if you don’t
            know anyone yet.
          </p>
          <strong>Edmund</strong>
          <Link className="g-more" href="/about">
            More about me <ArrowUpRight size={18} />
          </Link>
        </div>
      </section>
    </main>
  );
}
export function Series({ activity }: { activity: Activity }) {
  const s = gatherings[activity],
    c = copy[activity],
    e = nextCommunitySessions(publicEventNow()).find((e) => e.key === activity);
  return (
    <main className="g-page g-series" data-pose={activity}>
      <section className="g-feature">
        <div>
          <div className="g-series-name">
            {pillars[activity]}{" "}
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
                {e.meetingPoint && (
                  <div className="mt-3">
                    <MeetingPoint session={e} />
                  </div>
                )}
              </div>
              <Join event={e} />
            </>
          ) : (
            <p>New dates coming soon.</p>
          )}
        </div>
        <div className="series-art">
          <Scene activity={activity} />
          <Buddy pose={activity} />
        </div>
      </section>
      <div className="g-grid">
        {[
          [
            activity === "training" ? "Free AI Build Table" : "Who it’s for",
            c.who,
          ],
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
        {activities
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
