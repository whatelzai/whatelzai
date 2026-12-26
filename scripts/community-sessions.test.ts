import assert from "node:assert/strict";
import {
  communitySessions,
  nextCommunitySessions,
} from "../lib/public-events/community";
const sessions = communitySessions(Date.parse("2026-12-17T00:00:00+08:00"));
assert.equal(new Set(sessions.map((e) => e.date)).size, 17);
assert.deepEqual(
  ["running", "training", "books"].map(
    (key) =>
      sessions.filter((e) => e.key === key && e.date.startsWith("2027")).length,
  ),
  [7, 6, 4],
);
for (const e of sessions) {
  assert.equal(
    new Date(e.date).getUTCDay(),
    { running: 2, training: 4, books: 6 }[e.key],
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
  communitySessions(Date.parse("2027-01-07T21:00:00+08:00")).filter(
    (e) => e.past,
  ).length,
  2,
);
const next = (time: string) =>
  nextCommunitySessions(Date.parse(time + "+08:00"));
assert.deepEqual(
  next("2026-12-17T00:00").map((e) => [e.date, e.price]),
  [
    ["2027-01-05", "Free"],
    ["2027-01-07", "Free"],
    ["2027-01-09", "Free"],
  ],
);
for (const session of sessions) {
  const end = new Date(
    session.date +
      "T" +
      { running: "21:00", training: "21:30", books: "10:00", sharing: "21:00" }[
        session.kind
      ] +
      ":00+08:00",
  ).getTime();
  assert.equal(
    nextCommunitySessions(end - 1).find((e) => e.key === session.key)?.id,
    session.id,
  );
  const following = nextCommunitySessions(end);
  assert.equal(new Set(following.map((e) => e.key)).size, following.length);
  assert.equal(
    following.find((e) => e.key === session.key)?.id,
    sessions.find((e) => e.key === session.key && e.date > session.date)?.id,
  );
  assert.ok(
    new URL(session.calendar).searchParams
      .get("details")
      ?.startsWith(session.price),
  );
}
assert.deepEqual(next("2027-03-30T21:00"), []);
