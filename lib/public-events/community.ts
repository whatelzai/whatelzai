// Public hosting dates only. Keep personal calendar data out of this module.
const series = [
  {
    key: "badminton",
    label: "Badminton",
    price: "S$15",
    short: "BM",
    title: "Badminton Smash",
    venue: "Singapore Badminton Stadium (tentative)",
    timeLabel: "7–9 pm",
    start: "1900",
    end: "2100",
    note: "Ten players including the host. Court booking pending.",
    dates: [
      "2026-12-22",
      "2026-12-29",
      "2027-01-05",
      "2027-01-12",
      "2027-01-19",
      "2027-01-26",
      "2027-02-02",
      "2027-02-09",
      "2027-02-16",
      "2027-02-23",
      "2027-03-02",
      "2027-03-09",
      "2027-03-16",
      "2027-03-23",
      "2027-03-30",
    ],
  },
  {
    key: "training",
    label: "AI training",
    price: "S$20",
    short: "AI",
    title: "Hands-on AI Training",
    venue: "Paya Lebar",
    timeLabel: "7–9:30 pm",
    start: "1900",
    end: "2130",
    note: "Registration opens at 7 pm. Training runs from 7:30 to 9:30 pm. Room details to follow.",
    dates: [
      "2027-01-07",
      "2027-01-14",
      "2027-01-28",
      "2027-02-04",
      "2027-02-11",
      "2027-02-18",
      "2027-02-25",
      "2027-03-04",
      "2027-03-11",
      "2027-03-18",
      "2027-03-25",
    ],
  },
  {
    key: "books",
    label: "Books",
    price: "Free",
    short: "BK",
    title: "Books & Breakfast",
    venue: "Bishan-Ang Mo Kio Park",
    timeLabel: "8–10 am",
    start: "0800",
    end: "1000",
    note: "Bring a book and breakfast for a morning reading picnic in the park.",
    dates: [
      "2027-01-02",
      "2027-01-09",
      "2027-01-30",
      "2027-02-13",
      "2027-02-20",
      "2027-02-27",
      "2027-03-20",
      "2027-03-27",
    ],
  },
] as const;

export function communitySessions(now: number) {
  return series
    .flatMap(({ dates, start, end, ...s }) =>
      dates.map((date) => {
        const stamp = (time: string) =>
          date.replaceAll("-", "") + "T" + time + "00";
        const id = s.key + "-" + date;
        const params = new URLSearchParams({
          action: "TEMPLATE",
          text: "WhatELZ AI | " + s.title,
          dates: stamp(start) + "/" + stamp(end),
          ctz: "Asia/Singapore",
          location: s.venue + ", Singapore",
          details: s.price + " · " + s.note,
        });
        return {
          ...s,
          id,
          date,
          path: "#" + id,
          dateLabel: new Date(date + "T12:00:00+08:00").toLocaleDateString(
            "en-SG",
            {
              timeZone: "Asia/Singapore",
              weekday: "short",
              day: "numeric",
              month: "short",
              year: "numeric",
            },
          ),
          past:
            Date.parse(
              date + "T" + end.slice(0, 2) + ":" + end.slice(2) + ":00+08:00",
            ) <= now,
          calendar: "https://calendar.google.com/calendar/render?" + params,
          format: "community" as const,
          cancelled: false,
        };
      }),
    )
    .sort((a, b) => a.date.localeCompare(b.date));
}
export type CommunitySession = ReturnType<typeof communitySessions>[number];

export function nextCommunitySessions(now: number) {
  const seen = new Set<string>();
  return communitySessions(now).filter((e) => {
    if (e.past || e.cancelled || seen.has(e.key)) return false;
    seen.add(e.key);
    return true;
  });
}
