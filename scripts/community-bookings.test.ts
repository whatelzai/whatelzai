import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import {
  communitySessions,
  communityById,
  nextCommunitySessions,
} from "../lib/public-events/community";
import {
  platformCheckoutParams,
  platformSessionMatches,
} from "../lib/event-registration-policy";
const sql = (prefix: string) =>
  readFileSync(
    "supabase/migrations/" +
      readdirSync("supabase/migrations").find((n) => n.startsWith(prefix))!,
    "utf8",
  );
test("one number per occurrence, free Build Table and paid training share the Thursday slot", () => {
  const events = communitySessions(0);
  assert.equal(events.length, 17);
  assert.deepEqual(
    events.map((e) => e.date.slice(5)),
    [
      "01-05",
      "01-07",
      "01-09",
      "01-12",
      "01-14",
      "01-19",
      "01-26",
      "01-28",
      "01-30",
      "02-02",
      "02-04",
      "02-16",
      "02-18",
      "02-20",
      "02-23",
      "02-25",
      "02-27",
    ],
  );
  events.forEach((e, i) => {
    assert.equal(e.id, "EVT-" + String(i + 1).padStart(3, "0"));
    assert.equal(communityById(e.id, 0)?.date, e.date);
    if (e.kind === "sharing") {
      assert.equal(e.title, "AI Build Table");
      assert.equal(e.capacity, 10);
      assert.equal(e.venue, "Bishan");
      assert.match(e.note, /own laptop/);
      assert.match(
        new URL(e.calendar).searchParams.get("dates")!,
        /T190000.*T210000$/,
      );
    }
    assert.equal(e.amount, [8, 16].includes(i + 1) ? 2000 : 0);
  });
  assert.deepEqual(
    events.filter((e) => e.kind === "sharing").map((e) => e.id),
    ["EVT-002", "EVT-005", "EVT-011", "EVT-013"],
  );
  assert.equal(communityById("EVT-018", 0), undefined);
  assert.deepEqual(
    nextCommunitySessions(Date.parse("2027-01-15")).map((e) => e.id),
    ["EVT-006", "EVT-008", "EVT-009"],
  );
});
test("numbered training checkout requires full SGD payment", () => {
  const config = {
    eventId: "EVT-008",
    eventKey: "EVT-008",
    communityTitle: "AI Training",
    priceId: null,
    amount: 2000,
  };
  const attempt = {
    id: "8b531f30-6599-4b9b-9247-2b68f68c2ff9",
    email: "visitor@example.test",
    created_at: new Date().toISOString(),
    event_key: config.eventKey,
  };
  const checkout = platformCheckoutParams(
    attempt,
    "https://whatelz.ai",
    config,
  );
  assert.equal(checkout.line_items?.[0].price_data?.unit_amount, 2000);
  assert.equal(
    checkout.success_url,
    "https://whatelz.ai/events/EVT-008?payment=returned",
  );
  assert.throws(() =>
    platformCheckoutParams(attempt, "https://whatelz.ai", {
      ...config,
      amount: 0,
    }),
  );
  const session = {
    client_reference_id: attempt.id,
    metadata: { whatelz_event_id: config.eventId },
    amount_total: 2000,
    amount_subtotal: 2000,
    mode: "payment",
    status: "complete",
    payment_status: "paid",
    currency: "sgd",
  };
  assert.ok(platformSessionMatches(session, config));
  assert.ok(!platformSessionMatches({ ...session, amount_total: 0 }, config));
  assert.ok(
    !platformSessionMatches({ ...session, payment_status: "unpaid" }, config),
  );
});
test("seeded offers use existing reservation and ticket RPCs", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      "create role anon;create role authenticated;create role service_role;create table users(id uuid primary key);create table events(id uuid primary key default gen_random_uuid(),name text,type text,date date,location text,published boolean,metadata jsonb);",
    );
    for (const prefix of [
      "20261109112144",
      "20261110054914",
      "20261114071547",
      "20261224000100",
      "20261227000100",
    ])
      await db.exec(sql(prefix));
    const offers = await db.query(
      "select event_key,amount,capacity from event_signup_offers where enabled order by event_key",
    );
    assert.deepEqual(
      offers.rows,
      communitySessions(0).map((e) => ({
        event_key: e.id,
        amount: e.amount,
        capacity: e.capacity,
      })),
    );
    // Move the deadline in the isolated test DB so the test works after the programme ends.
    await db.exec(
      "update event_signup_offers set closes_at=now()+interval '1 day'",
    );
    for (const [id, limit] of [
      ["EVT-001", 10],
      ["EVT-005", 10],
      ["EVT-003", 10],
      ["EVT-016", 10],
    ] as const) {
      for (let i = 0; i < limit; i++) {
        await db.query(
          "select * from reserve_event_signup_for_event($1,$2,'Guest',$3,'12345678',null)",
          [id, id + "-" + i, i + "@example.test"],
        );
      }
      await assert.rejects(
        db.query(
          "select * from reserve_event_signup_for_event($1,$2,'Guest','extra@example.test','12345678',null)",
          [id, id + "-extra"],
        ),
        /EVENT_FULL/,
      );
    }
    const reserve = async (id: string, token: string) =>
      (
        await db.query<{ id: string; amount: number }>(
          "select * from reserve_event_signup_for_event($1,$2,'Guest','guest@example.test','12345678',null)",
          [id, token],
        )
      ).rows[0];
    const free = await reserve("EVT-002", "first");
    assert.equal(free.amount, 0);
    await db.query("select confirm_event_signup($1,null,null)", [free.id]);
    await assert.rejects(reserve("EVT-002", "other"), /ALREADY_REGISTERED/);
    const paid = await reserve("EVT-008", "second");
    assert.equal(paid.amount, 2000);
    await assert.rejects(
      db.query("select confirm_event_signup($1,null,null)", [paid.id]),
      /SESSION_MISMATCH/,
    );
    await db.query(
      "update event_signup_attempts set stripe_session_id='cs_test',state='checkout' where id=$1",
      [paid.id],
    );
    await db.query("select confirm_event_signup($1,'cs_test','pi_test')", [
      paid.id,
    ]);
    assert.equal(
      (
        await db.query(
          "select * from event_registrations where status='confirmed'",
        )
      ).rows.length,
      2,
    );
  } finally {
    await db.close();
  }
});
