"use client";
import { pillars, tagline } from "./tagline";
import { Buddy } from "./Buddy";
import Image from "next/image";
import { useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  MapPin,
} from "lucide-react";
import type { CommunitySession } from "@/lib/public-events/community";
const pitches = {
  running:
    "I’m Edmund. Come run with me in Bishan, then stay for supper. It’s easier to chat once we’ve caught our breath.",
  books:
    "Set aside a morning for that book you keep meaning to finish. Bring breakfast and meet other readers.",
  sharing:
    "Bring your own laptop and one task you’d like to try with AI. Build alongside nine others in Bishan. Each session stands alone. Exact venue TBC.",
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
        <h1>{tagline}</h1>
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
      data-pose={e.key}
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
      <div className="spot-copy">
        <div className="spot-tagline">
          {Object.values(pillars).map((word) => (
            <span key={word} data-active={word === pillars[e.key]}>
              {word}{" "}
            </span>
          ))}
        </div>
        <div className="spot-deck" aria-live="polite" aria-atomic="true">
          {events.map((event) => (
            <div
              className="spot-slide"
              key={event.id}
              aria-hidden={e.id !== event.id}
              inert={e.id !== event.id}
            >
              {e.id === event.id ? (
                <h1>{event.title}</h1>
              ) : (
                <div className="spot-placeholder">{event.title}</div>
              )}
              <p>{pitches[event.kind]}</p>
              <div className="g-facts">
                <span>
                  <CalendarDays size={20} />
                  {event.dateLabel} · {event.timeLabel}
                </span>
                <span>
                  <MapPin size={20} />
                  {event.meetingPointUrl ? (
                    <a
                      href={event.meetingPointUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {event.venue}
                      <br />
                      <u>{event.meetingPointLabel}</u> ↗
                    </a>
                  ) : (
                    event.venue + ", Singapore"
                  )}
                </span>
              </div>
              <div className="spot-actions">
                <Link className="g-join" href={event.path}>
                  Sign up · {event.price}
                  <ArrowUpRight aria-hidden size={20} />
                </Link>
                <Link className="g-more" href={"/events/" + event.slug}>
                  What to expect →
                </Link>
              </div>
            </div>
          ))}
        </div>
        <div className="spot-controls">
          {events.length > 1 && (
            <>
              <button
                type="button"
                aria-label="Previous event"
                onClick={() => step(-1)}
              >
                <ArrowLeft size={19} />
              </button>
              <span aria-label={`Event ${index + 1} of ${events.length}`}>
                {events.map((item, i) => (
                  <i key={item.id} data-current={i === index} />
                ))}
              </span>
              <button
                type="button"
                aria-label="Next event"
                onClick={() => step(1)}
              >
                <ArrowRight size={19} />
              </button>
            </>
          )}
        </div>
      </div>
      <div className="spot-art">
        <figure className="past-image">
          <Image
            src="/images/events/workshop-november.webp"
            width={960}
            height={1280}
            sizes="(max-width:800px) 80vw, 465px"
            priority
            alt="Edmund speaking at his November workshop"
          />
          <figcaption>AI workshop · 12 Nov 2026</figcaption>
        </figure>
        <Buddy key={e.key} pose={e.key} />
        <svg
          className="spot-rays"
          aria-hidden="true"
          viewBox="0 0 100 90"
          fill="none"
          stroke="currentColor"
          strokeWidth="7"
          strokeLinecap="round"
        >
          <path d="M12 38 27 5M35 52 80 19M53 77 93 71" />
        </svg>
      </div>
    </section>
  );
}
