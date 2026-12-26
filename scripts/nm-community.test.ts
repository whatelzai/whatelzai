import assert from "node:assert/strict";
import test from "node:test";
import { sessionOverview, scheduleGaps } from "../lib/nm-community";
import { communitySessions } from "../lib/public-events/community";
import type { CatalogEvent } from "../lib/public-events/catalog";

const sessions = communitySessions(0);
const first = sessions[0];
const live = {
  registrationUrl: first.path,
  updatedAt: "2026-12-26T10:30:00Z",
  capacity: 10,
} as CatalogEvent;
const ticket = { is_test: false, checked_in_at: "2027-01-05T11:00:00Z" };

test("each paid and free session names the area and leaves the exact meeting point TBC", () => {
  for (const session of sessions) {
    const item = sessionOverview(session, live, [], 0);
    assert.equal(item.meeting_point, null);
    assert.equal(item.meeting_point_status, "TBC");
    assert.equal(item.currency, "SGD");
    assert.equal(item.price_amount, session.kind === "training" ? 20 : 0);
    assert.match(
      new URL(session.calendar).searchParams.get("details")!,
      /Meeting point TBC/,
    );
    assert.equal(item.updated_at, live.updatedAt);
    assert.equal(item.spots_left, 10);
    assert.equal(item.url, "https://whatelz.ai" + session.path);
  }
});

test("a hold reduces seats, a test booking does not inflate attendance and a full event has no invitation URL", () => {
  const tickets = [
    ticket,
    { ...ticket, is_test: true },
    { ...ticket, checked_in_at: null },
  ];
  const actual = sessionOverview(first, { ...live, capacity: 5 }, tickets, 1);
  assert.equal(actual.spots_left, 1);
  assert.equal(actual.confirmed, 2);
  assert.equal(actual.attended, 1);
  assert.equal(actual.status, "registration enabled");
  for (const held of [7, 9]) {
    const full = sessionOverview(first, live, tickets, held);
    assert.equal(full.status, "full");
    assert.equal(full.spots_left, 0);
    assert.equal(full.url, null);
  }
});

test("unverified, incomplete, cancelled and closed sessions suppress invites", () => {
  for (const item of [
    sessionOverview(first, undefined, [], 0),
    sessionOverview(first, live, null, 0),
    sessionOverview(first, live, [], null),
    sessionOverview(first, { ...live, capacity: null }, [], 0),
    sessionOverview(first, { ...live, cancelled: true }, [], 0),
    sessionOverview(first, { ...live, registrationUrl: null }, [], 0),
    sessionOverview({ ...first, past: true }, live, [], 0),
  ]) {
    assert.equal(item.url, null);
    assert.equal(item.spots_left, null);
    assert.notEqual(item.status, "registration enabled");
  }
});

test("gaps are empty dates inside the published range, never extra events", () => {
  const gaps = scheduleGaps(sessions);
  assert.deepEqual(
    gaps.map((g) => g.date),
    [
      "2027-01-16",
      "2027-01-21",
      "2027-01-23",
      "2027-02-06",
      "2027-02-09",
      "2027-02-11",
      "2027-02-13",
    ],
  );
  assert.ok(gaps.every((g) => g.status === "No session scheduled"));
  assert.deepEqual(scheduleGaps([]), []);
  assert.deepEqual(scheduleGaps(sessions.slice(0, 3)), []);
});
