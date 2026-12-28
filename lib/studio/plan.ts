import { type Post, labels } from "./model";
export function calendarFile(posts: Post[], now = new Date()) {
  const timestamp = (d: Date) =>
    d.toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const escape = (s: string) =>
    s
      .replaceAll("\\", "\\\\")
      .replace(/[;,]/g, (c) => "\\" + c)
      .replace(/\r\n|\r|\n/g, "\\n");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//WhatELZ//Studio//EN",
    "CALSCALE:GREGORIAN",
  ];
  for (const p of posts) {
    if (!p.scheduled_at || !["draft", "scheduled"].includes(p.state)) continue;
    const title = [
      p.state === "draft" ? "Review" : "Scheduled",
      labels[p.format],
      "@" + p.account,
      p.campaign,
    ].join(" · ");
    lines.push(
      "BEGIN:VEVENT",
      "UID:" + p.id + "@admin.whatelz.ai",
      "DTSTAMP:" + timestamp(now),
      "DTSTART:" + timestamp(new Date(p.scheduled_at)),
      "DURATION:PT10M",
      "SUMMARY:" + escape(title),
      "STATUS:" + (p.state === "draft" ? "TENTATIVE" : "CONFIRMED"),
      "TRANSP:TRANSPARENT",
      "URL:https://admin.whatelz.ai/marketing?post=" + p.id,
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return (
    lines
      .map((line) => {
        let n = 0,
          result = "";
        for (const ch of line) {
          const width = new TextEncoder().encode(ch).length;
          if (n + width > 75) {
            result += "\r\n ";
            n = 1;
          }
          result += ch;
          n += width;
        }
        return result;
      })
      .join("\r\n") + "\r\n"
  );
}
