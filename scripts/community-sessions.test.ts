import assert from "node:assert/strict";
import { communitySessions } from "../lib/public-events/community";
const sessions = communitySessions(Date.parse("2026-12-17T00:00:00+08:00"));
assert.equal(new Set(sessions.map((e) => e.date)).size, 34);
assert.deepEqual(
  ["badminton", "training", "books"].map(
    (key) =>
      sessions.filter((e) => e.key === key && e.date.startsWith("2027")).length,
  ),
  [13, 11, 8],
);
for (const e of sessions) {
  assert.equal(
    new Date(e.date).getUTCDay(),
    { badminton: 2, training: 4, books: 6 }[e.key],
  );
  assert.ok(
    ![
      "2027-01-16",
      "2027-01-21",
      "2027-01-23",
      "2027-02-06",
      "2027-03-06",
      "2027-03-13",
    ].includes(e.date),
  );
  const params = new URL(e.calendar).searchParams;
  assert.equal(params.get("ctz"), "Asia/Singapore");
  assert.ok(params.get("dates")?.startsWith(e.date.replaceAll("-", "")));
}
assert.equal(
  communitySessions(Date.parse("2027-01-07T21:30:00+08:00")).filter(
    (e) => e.past,
  ).length,
  5,
);
