"use client";
import type { CommunitySession } from "@/lib/public-events/community";
type Session = EventBrowseItem | CommunitySession;
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { CalendarDays, List, ChevronLeft, ChevronRight } from "lucide-react";
import {
  calendarShortLabel,
  monthCells,
  monthTitle,
  shiftMonth,
  type EventBrowseItem,
} from "@/lib/public-events/calendar";
import { priceLabel } from "@/lib/public-events/catalog";
import { MeetingPoint } from "./MeetingPoint";
export default function EventBrowser({
  events: all,
  initialMonth,
  initialView,
  today,
}: {
  events: Session[];
  initialMonth: string;
  initialView: "list" | "calendar";
  today: string;
}) {
  const [view, setView] = useState(initialView),
    [month, setMonth] = useState(initialMonth);
  const activities = all
    .filter((e) => e.format === "community")
    .sort((a, b) => a.key.localeCompare(b.key));
  const [filter, setFilter] = useState("all");
  const events = all.filter(
    (e) =>
      filter === "all" ||
      (e.format === "community" ? e.key === filter : filter === "workshops"),
  );
  const upcoming = events.filter((e) => !e.past);
  const months = [...new Set(upcoming.map((e) => e.date.slice(0, 7)))];
  const shown = events.filter((e) => e.date.startsWith(month));
  function change(nextView: "list" | "calendar", nextMonth = month) {
    setView(nextView);
    setMonth(nextMonth);
    const url = new URL(window.location.href);
    url.searchParams.set("view", nextView);
    if (nextView === "calendar") url.searchParams.set("month", nextMonth);
    else url.searchParams.delete("month");
    window.history.replaceState(
      null,
      "",
      url.pathname + url.search + "#event-browser",
    );
  }
  return (
    <section
      id="event-browser"
      className="event-browser"
      aria-labelledby="browse-title"
    >
      <div className="event-browser-heading">
        <h2 id="browse-title">Schedule</h2>
        <div className="event-view-switch" aria-label="Event view">
          <button
            type="button"
            aria-pressed={view === "list"}
            onClick={() => change("list")}
          >
            <List size={18} />
            List
          </button>
          <button
            type="button"
            aria-pressed={view === "calendar"}
            onClick={() =>
              change("calendar", shown.length ? month : (months[0] ?? month))
            }
          >
            <CalendarDays size={18} />
            Calendar
          </button>
        </div>
      </div>
      <div
        className="activity-options"
        role="group"
        aria-label="Filter sessions"
      >
        {[
          { key: "all", label: "All events" },
          ...activities,
          { key: "workshops", label: "Other events" },
        ].map(({ key, label }) => (
          <button
            key={key}
            aria-pressed={filter === key}
            onClick={() => {
              setFilter(key);
              if (view === "calendar" && key !== "all") {
                const matching = all.filter((e) =>
                  e.format === "community"
                    ? e.key === key
                    : key === "workshops",
                );
                const first = matching.find((e) => !e.past) ?? matching.at(-1);
                if (first && !matching.some((e) => e.date.startsWith(month)))
                  change("calendar", first.date.slice(0, 7));
              }
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {view === "list" ? (
        <div className="event-agenda-list">
          {months.length ? (
            months.map((m) => (
              <section key={m}>
                <h3>{monthTitle(m)}</h3>
                {upcoming
                  .filter((e) => e.date.startsWith(m))
                  .map((e) => (
                    <EventRow key={e.id} event={e} />
                  ))}
              </section>
            ))
          ) : (
            <p>No upcoming sessions match this selection.</p>
          )}
          <div id="previous-sessions">
            <h3>Previous sessions</h3>
            {events
              .filter((e) => e.past)
              .reverse()
              .map((e) => (
                <EventRow key={e.id} event={e} />
              ))}
          </div>
        </div>
      ) : (
        <div className="event-calendar">
          <div className="event-month-nav">
            <button
              type="button"
              aria-label="Previous month"
              disabled={month <= "2000-01"}
              onClick={() => change("calendar", shiftMonth(month, -1))}
            >
              <ChevronLeft size={22} />
            </button>
            <h3 aria-live="polite">{monthTitle(month)}</h3>
            <button
              type="button"
              aria-label="Next month"
              disabled={month >= "2100-12"}
              onClick={() => change("calendar", shiftMonth(month, 1))}
            >
              <ChevronRight size={22} />
            </button>
          </div>
          <div
            className="event-month-grid"
            role="table"
            aria-label={monthTitle(month)}
          >
            <div role="row" className="event-calendar-weekdays">
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
                <span role="columnheader" key={d}>
                  {d}
                </span>
              ))}
            </div>
            {Array.from({ length: monthCells(month).length / 7 }, (_, week) => (
              <div role="row" className="event-calendar-week" key={week}>
                {monthCells(month)
                  .slice(week * 7, week * 7 + 7)
                  .map((date, index) => (
                    <div
                      role="cell"
                      className={`event-calendar-day${date === today ? " event-calendar-today" : ""}${!date ? " event-calendar-blank" : ""}`}
                      key={date || `blank-${index}`}
                    >
                      {date && (
                        <>
                          <time
                            dateTime={date}
                            aria-label={date}
                            aria-current={date === today ? "date" : undefined}
                          >
                            {Number(date.slice(-2))}
                          </time>
                          {shown
                            .filter((e) => e.date === date)
                            .map((e) => (
                              <a
                                href={e.path}
                                key={e.id}
                                aria-label={`${e.cancelled ? "Cancelled · " : ""}${e.title} — ${e.dateLabel}${e.format === "community" ? " · " + e.price : ""}`}
                                data-activity={
                                  e.format === "community" ? e.key : undefined
                                }
                                className={`event-calendar-session${e.format === "intensive" ? " event-calendar-intensive" : ""}`}
                              >
                                <span className="event-calendar-full">
                                  {e.cancelled && "Cancelled · "}
                                  {e.title}
                                </span>
                                <span
                                  className="event-calendar-short"
                                  aria-hidden="true"
                                >
                                  {e.cancelled
                                    ? "×"
                                    : e.format === "community"
                                      ? e.short
                                      : calendarShortLabel(e)}
                                </span>
                                <small>
                                  {e.format === "community"
                                    ? e.timeLabel + " · " + e.price
                                    : e.format === "intensive"
                                      ? "Intensive"
                                      : e.format === "sharing"
                                        ? "Sharing"
                                        : "Weekly"}
                                </small>
                              </a>
                            ))}
                        </>
                      )}
                    </div>
                  ))}
              </div>
            ))}
          </div>
          <p className="event-calendar-legend">
            Run = Night Run · BK = Picnic Reading · AI = Build Table or Training
            · MM = Money Mindset · AMI = AI Money Intensive
            {shown.some((e) => e.cancelled) && " · × = Cancelled"}
          </p>
          <div className="event-month-agenda" aria-live="polite">
            <h4>In {monthTitle(month)}</h4>
            {shown.length ? (
              shown.map((e) => <EventRow key={e.id} event={e} />)
            ) : (
              <p>No events scheduled this month.</p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
function EventRow({ event: e }: { event: Session }) {
  if (e.format === "community")
    return (
      <article id={e.id} className="local-session" data-activity={e.key}>
        <time dateTime={e.date} aria-label={e.dateLabel}>
          <span>{e.dateLabel.split(",")[0].slice(0, 3)}</span>
          <strong>{Number(e.date.slice(-2))}</strong>
          {new Date(e.date).toLocaleDateString("en-GB", {
            month: "short",
            year: "numeric",
            timeZone: "UTC",
          })}
        </time>
        <div>
          <h4>
            <Link href={"/events/" + e.slug}>{e.title}</Link>{" "}
            <span className="session-price">{e.price}</span>
          </h4>
          <strong>
            {e.timeLabel} · {e.venue}
          </strong>
          {e.meetingPoint && (
            <div className="mt-2">
              <MeetingPoint session={e} />
            </div>
          )}
          <p>{e.note}</p>
        </div>
        {e.past ? (
          <span>Session ended</span>
        ) : (
          <Link href={e.path}>Sign up · {e.price} →</Link>
        )}
      </article>
    );
  return (
    <Link href={e.path} className="event-agenda-row">
      {e.poster && (
        <Image
          src={e.poster}
          width={e.posterWidth}
          height={e.posterHeight}
          alt=""
          sizes="80px"
        />
      )}
      <div>
        <p>
          {e.dateLabel} ·{" "}
          {e.format === "intensive"
            ? "Intensive"
            : e.format === "sharing"
              ? "Sharing"
              : "Weekly session"}
        </p>
        <h4>{e.title}</h4>
        <p>
          {e.timeLabel ||
            (e.past ? "Time not recorded" : "Time to be announced")}
          <br />
          {e.venue || "Venue to be announced"}
        </p>
        <span>
          {e.cancelled
            ? "Cancelled"
            : e.past
              ? e.attended !== null && e.attended > 0
                ? `${e.attended} attended`
                : "Session ended"
              : e.priceMinor !== null
                ? priceLabel(e.priceMinor)
                : "Ticket details to be announced"}
        </span>
      </div>
      <span className="event-row-arrow" aria-hidden="true">
        ↗
      </span>
    </Link>
  );
}
