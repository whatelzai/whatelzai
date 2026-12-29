export const gatherings = {
  running: {
    slug: "night-run",
    label: "Night Run",
    day: "Tuesday",
    short: "Run",
    title: "Tuesday Night Run",
    venue: "Bishan–Ang Mo Kio Park",
    timeLabel: "7–9 pm",
    start: "1900",
    end: "2100",
    note: "Join the run, then stay for dinner or supper if you like. Everyone pays for their own meal.",
  },
  training: {
    slug: "ai-sessions",
    label: "AI Sessions",
    day: "Thursday",
    short: "AI",
    title: "Hands-on AI Training",
    venue: "Paya Lebar",
    timeLabel: "7–9:30 pm",
    start: "1900",
    end: "2130",
    note: "Check in from 7 pm. Bring a laptop for the hands-on session from 7:30 to 9:30 pm.",
  },
  books: {
    slug: "picnic-reading",
    label: "Picnic Reading",
    day: "Saturday",
    short: "BK",
    title: "Saturday Picnic Reading",
    venue: "Bishan–Ang Mo Kio Park",
    timeLabel: "8–10 am",
    start: "0800",
    end: "1000",
    note: "Bring a book, something to sit on and your own breakfast.",
  },
} as const;
export type Activity = keyof typeof gatherings;
export type Kind = Activity | "sharing";
export const activities = Object.keys(gatherings) as Activity[];
export function seriesKey(slug: string) {
  return activities.find((key) => gatherings[key].slug === slug);
}
const landmark = "McDonald’s Bishan Park";
const bishanPark = landmark + ", 1378 Ang Mo Kio Ave 1, Singapore 569981";
const nightRun = {
  label: "Outside " + landmark,
  point: "Outside " + bishanPark,
  location: bishanPark,
  map:
    "https://www.google.com/maps/search/?api=1&query=" +
    encodeURIComponent(bishanPark),
};
// Only confirmed dates get directions. Other activities use the same park.
const meetingPoints: Readonly<Partial<Record<string, typeof nightRun>>> = {
  "EVT-001": nightRun,
  "EVT-004": nightRun,
  "EVT-006": nightRun,
  "EVT-007": nightRun,
  "EVT-010": nightRun,
  "EVT-012": nightRun,
  "EVT-015": nightRun,
};

// Append a new number for each date. Never renumber existing links, even after cancellation.
export const schedule: readonly [number, string, Kind][] = [
  [1, "2027-01-05", "running"],
  [2, "2027-01-07", "sharing"],
  [3, "2027-01-09", "books"],
  [4, "2027-01-12", "running"],
  [5, "2027-01-14", "sharing"],
  [6, "2027-01-19", "running"],
  [7, "2027-01-26", "running"],
  [8, "2027-01-28", "training"],
  [9, "2027-01-30", "books"],
  [10, "2027-02-02", "running"],
  [11, "2027-02-04", "sharing"],
  [12, "2027-02-16", "running"],
  [13, "2027-02-18", "sharing"],
  [14, "2027-02-20", "books"],
  [15, "2027-02-23", "running"],
  [16, "2027-02-25", "training"],
  [17, "2027-02-27", "books"],
];
export function occurrence(
  [number, date, kind]: readonly [number, string, Kind],
  now: number,
) {
  const key = kind === "sharing" ? "training" : kind;
  const s =
    kind === "sharing"
      ? {
          ...gatherings.training,
          title: "AI Build Table",
          venue: "Bishan",
          timeLabel: "7–9 pm",
          end: "2100",
          note: "Bring your own laptop and a task to work on with AI. Each session stands alone.",
        }
      : gatherings[key];
  const { title } = s;
  const amount = kind === "training" ? 2000 : 0;
  const price = amount ? "S$" + amount / 100 : "Free";
  const id = "EVT-" + String(number).padStart(3, "0");
  const meeting = meetingPoints[id];
  const meetingPoint = meeting?.point ?? null;
  const note = meeting ? s.note : s.note + " Meeting point TBC.";
  const stamp = (time: string) => date.replaceAll("-", "") + "T" + time + "00";
  const instant = (time: string) =>
    date + "T" + time.slice(0, 2) + ":" + time.slice(2) + ":00+08:00";
  const startsAt = instant(s.start),
    endsAt = instant(s.end);
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: "WhatELZ AI | " + title,
    dates: stamp(s.start) + "/" + stamp(s.end),
    ctz: "Asia/Singapore",
    location: meeting?.location ?? s.venue + ", Singapore",
    details: meeting
      ? [price + " · " + s.venue, meeting.point, meeting.map, note].join("\n")
      : price + " · " + note,
  });
  return {
    ...s,
    key,
    kind,
    id,
    title,
    note,
    meetingPoint,
    meetingPointLabel: meeting?.label ?? null,
    meetingPointUrl: meeting?.map ?? null,
    capacity: 10,
    amount,
    price,
    date,
    startsAt,
    endsAt,
    path: "/events/" + id,
    dateLabel: new Date(startsAt).toLocaleDateString("en-SG", {
      timeZone: "Asia/Singapore",
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
    }),
    past: Date.parse(endsAt) <= now,
    calendar: "https://calendar.google.com/calendar/render?" + params,
    format: "community" as const,
    cancelled: false,
  };
}
export function communitySessions(now: number) {
  return schedule
    .map((row) => occurrence(row, now))
    .sort((a, b) => a.date.localeCompare(b.date));
}
export type CommunitySession = ReturnType<typeof occurrence>;
export function communityById(id: string, now: number) {
  const row = schedule.find(
    ([n]) => id === "EVT-" + String(n).padStart(3, "0"),
  );
  return row && occurrence(row, now);
}
export function nextCommunitySessions(now: number) {
  const seen = new Set<string>();
  return communitySessions(now).filter((e) => {
    if (e.past || e.cancelled || seen.has(e.key)) return false;
    seen.add(e.key);
    return true;
  });
}
