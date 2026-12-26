"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, ArrowUpRight } from "lucide-react";
import type { CommunitySession } from "@/lib/public-events/community";
const pitches = {
  running:
    "Meet a few new running buddies in Bishan. Stay for supper if you’re hungry.",
  books:
    "Set aside a morning for that book you keep meaning to finish. Bring breakfast and meet other readers.",
  sharing:
    "Bring one question about AI. See a live demo, ask how it works and meet others trying it out.",
  training:
    "Bring your laptop and a task from work. Spend two hours building something you can use tomorrow.",
};
export function Spotlight({ events }: { events: CommunitySession[] }) {
  const [index, setIndex] = useState(0);
  const origin = useRef<number | null>(null);
  const e = events[index] ?? events[0];
  function step(delta: number) {
    setIndex((i) => (i + events.length + delta) % events.length);
  }
  if (!e)
    return (
      <div>
        <h1>Meet people in Singapore.</h1>
        <p>New dates are on the way.</p>
        <Link className="g-more" href="#gatherings">
          Explore the gatherings ↓
        </Link>
      </div>
    );
  return (
    <section
      aria-label="Upcoming events"
      aria-roledescription="carousel"
      className="spotlight"
      onTouchStart={(ev) => {
        origin.current = ev.touches[0].clientX;
      }}
      onTouchEnd={(ev) => {
        if (origin.current === null) return;
        const dx = ev.changedTouches[0].clientX - origin.current;
        origin.current = null;
        if (Math.abs(dx) > 65) step(dx < 0 ? 1 : -1);
      }}
      onKeyDown={(ev) => {
        if (ev.key === "ArrowLeft" || ev.key === "ArrowRight") {
          ev.preventDefault();
          step(ev.key === "ArrowLeft" ? -1 : 1);
        }
      }}
    >
      <div className="spot-controls">
        <strong>Coming up</strong>
        {events.length > 1 && (
          <>
            <button
              type="button"
              aria-label="Previous event"
              onClick={() => step(-1)}
            >
              <ArrowLeft />
            </button>
            <span>
              {index + 1} / {events.length}
            </span>
            <button
              type="button"
              aria-label="Next event"
              onClick={() => step(1)}
            >
              <ArrowRight />
            </button>
          </>
        )}
      </div>
      <div aria-live="polite" aria-atomic="true">
        <h1>{e.title}</h1>
        <p>{pitches[e.kind]}</p>
        <div className="g-facts">
          <strong>
            {e.dateLabel} · {e.timeLabel}
          </strong>
          <br />
          {e.venue}, Singapore
        </div>
        <div className="spot-actions">
          <Link className="g-join" href={e.path}>
            Sign up · {e.price}
            <ArrowUpRight aria-hidden size={20} />
          </Link>
          <Link className="g-more" href={"/events/" + e.slug}>
            What to expect →
          </Link>
        </div>
      </div>
    </section>
  );
}
