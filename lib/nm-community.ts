import type { CatalogEvent } from "./public-events/catalog";
import type { CommunitySession } from "./public-events/community";

type Ticket = { is_test: boolean; checked_in_at: string | null };

// Match the reservation function. Test tickets still consume capacity, but
// never contribute to reported attendance or registrations.
export function sessionOverview(
  session: CommunitySession,
  live: CatalogEvent | undefined,
  tickets: Ticket[] | null,
  holds: number | null,
) {
  const actual = tickets?.filter((t) => t.is_test === false);
  const capacity = live?.capacity ?? session.capacity;
  const available =
    tickets !== null && holds !== null
      ? Math.max(0, capacity - tickets.length - holds)
      : null;
  function status() {
    if (!live) return "unverified";
    if (live.cancelled) return "cancelled";
    if (session.past) return "past";
    if (!live.registrationUrl) return "closed";
    if (available === null || live.capacity === null) return "unverified";
    return available === 0 ? "full" : "registration enabled";
  }
  const state = status();
  const open = state === "registration enabled";
  return {
    id: session.id,
    title: session.title,
    startsAt: session.startsAt,
    endsAt: session.endsAt,
    updated_at: live?.updatedAt ?? null,
    venue: session.venue,
    meeting_point: session.meetingPoint,
    meeting_point_status: session.meetingPoint ? "confirmed" : "TBC",
    capacity,
    price: session.price,
    price_amount: session.amount / 100,
    currency: "SGD",
    status: state,
    spots_left: open || state === "full" ? available : null,
    url: open ? "https://whatelz.ai" + session.path : null,
    confirmed: actual?.length ?? null,
    attended: actual?.filter((t) => t.checked_in_at).length ?? null,
  };
}

// Only describe gaps inside the published run. Never extrapolate another
// session from a weekday, or infer why a day is empty.
export function scheduleGaps(sessions: CommunitySession[]) {
  const dates = new Set(sessions.map((s) => s.date));
  const gaps: { date: string; status: string }[] = [];
  if (!sessions.length) return gaps;
  const last = Date.parse(sessions[sessions.length - 1].date);
  for (let day = Date.parse(sessions[0].date); day < last; day += 86400000) {
    const instant = new Date(day);
    const date = instant.toISOString().slice(0, 10);
    if ([2, 4, 6].includes(instant.getUTCDay()) && !dates.has(date))
      gaps.push({ date, status: "No session scheduled" });
  }
  return gaps;
}
