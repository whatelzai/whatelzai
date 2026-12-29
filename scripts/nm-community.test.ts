import assert from "node:assert/strict";
import test from "node:test";
import { sessionOverview, scheduleGaps } from "../lib/nm-community";
import { communitySessions } from "../lib/public-events/community";
import { projectEvent, type CatalogEvent } from "../lib/public-events/catalog";
import { eventConfirmationMessage } from "../lib/event-confirmation";

const sessions = communitySessions(0);
const first = sessions[0];
const live = {
  registrationUrl: first.path,
  updatedAt: "2026-12-26T10:30:00Z",
  capacity: 10,
} as CatalogEvent;
const ticket = { is_test: false, checked_in_at: "2027-01-05T11:00:00Z" };

test("only the seven scheduled Night Runs have a confirmed meeting point", () => {
  const runs = [];
  for (const session of sessions) {
    const item = sessionOverview(session, live, [], 0);
    const calendar = new URL(session.calendar).searchParams;
    if (session.kind === "running") {
      runs.push(item.id);
      const location =
        "McDonald’s Bishan Park, 1378 Ang Mo Kio Ave 1, Singapore 569981";
      assert.equal(item.meeting_point, "Outside " + location);
      assert.equal(item.meeting_point_status, "confirmed");
      assert.equal(item.venue, "Bishan–Ang Mo Kio Park");
      const map = new URL(session.meetingPointUrl!);
      assert.equal(map.origin, "https://www.google.com");
      assert.equal(map.searchParams.get("query"), location);
      assert.equal(calendar.get("location"), location);
      assert.ok(calendar.get("details")?.includes(item.meeting_point));
      assert.doesNotMatch(calendar.get("details")!, /TBC/);
    } else {
      assert.equal(item.meeting_point, null);
      assert.equal(item.meeting_point_status, "TBC");
      assert.equal(session.meetingPointUrl, null);
      assert.match(calendar.get("details")!, /Meeting point TBC/);
      assert.doesNotMatch(session.calendar, /McDonald/);
    }
    assert.equal(item.currency, "SGD");
    assert.equal(item.price_amount, session.kind === "training" ? 20 : 0);
    assert.equal(item.updated_at, live.updatedAt);
    assert.equal(item.spots_left, 10);
    assert.equal(item.url, "https://whatelz.ai" + session.path);
  }
  assert.deepEqual(runs, [
    "EVT-001",
    "EVT-004",
    "EVT-006",
    "EVT-007",
    "EVT-010",
    "EVT-012",
    "EVT-015",
  ]);
});

test("tickets and confirmation emails match the signup, only for the same event and date", () => {
  const row = {
    id: "record",
    type: "workshop",
    slug: null,
    name: first.title,
    date: first.date,
    location: first.venue,
    published: true,
    metadata: { event_id: first.id, event_key: first.id },
  };
  const event = projectEvent(row)!;
  assert.equal(event.address, first.meetingPoint);
  assert.equal(event.venueUrl, first.meetingPointUrl);
  const message = eventConfirmationMessage(
    "runner@example.test",
    "runner",
    event,
  );
  assert.ok(message.text.includes(first.meetingPoint!));
  assert.equal(projectEvent({ ...row, date: "2027-01-06" })?.address, null);
  assert.equal(
    projectEvent({ ...row, metadata: { ...row.metadata, event_key: "other" } })
      ?.address,
    null,
  );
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
