import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const owner = randomUUID(),
  other = randomUUID();
const en = "whatelz.ai",
  zh = "kingstonshuo";
const path = (user = owner, account = en) =>
  user + "/exports/" + account + "/" + randomUUID() + ".mp4";
const start = Math.ceil(Date.now() / 60000) * 60000 + 86400000;
const time = (minutes: number) =>
  new Date(start + minutes * 60000).toISOString();

test("Reel queue migration", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create table public.users(id uuid primary key);
    insert into public.users values ('${owner}'),('${other}');`);
  await db.exec(
    readFileSync(
      "supabase/migrations/20261217022032_reel_schedule.sql",
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20261217022620_reel_connections.sql",
      "utf8",
    ),
  );
  async function draft(
    min: number,
    account = en,
    user = owner,
    file = path(user, account),
  ) {
    const { rows } = await db.query<{ id: string }>(
      `insert into reel_jobs(owner_id,account,path,filename,caption,volume,scheduled_at)
      values($1,$2,$3,'clip.mp4','',35,$4) returning id`,
      [user, account, file, time(min)],
    );
    return rows[0].id;
  }
  const decide = (action: string, ids: string[], account = en, user = owner) =>
    db.query("select decide_reel_jobs($1,$2,$3,$4)", [
      user,
      account,
      ids,
      action,
    ]);
  async function states(...ids: string[]) {
    const { rows } = await db.query<{ state: string }>(
      `select state from reel_jobs where id=any($1::uuid[]) order by array_position($1::uuid[],id)`,
      [ids],
    );
    return rows.map((r) => r.state);
  }

  await t.test("owner-only grants and RLS", async () => {
    assert.equal(
      (
        await db.query<{ relrowsecurity: boolean }>(
          "select relrowsecurity from pg_class where oid='reel_jobs'::regclass",
        )
      ).rows[0].relrowsecurity,
      true,
    );
    for (const role of ["anon", "authenticated"]) {
      await db.exec("set role " + role);
      await assert.rejects(db.query("select * from reel_jobs"), {
        code: "42501",
      });
      await assert.rejects(db.query("select * from reel_connections"), {
        code: "42501",
      });
      await assert.rejects(draft(0), { code: "42501" });
      await assert.rejects(decide("approve", [randomUUID()]), {
        code: "42501",
      });
      await db.exec("reset role");
    }
    await db.exec("set role service_role");
    await assert.rejects(db.exec("delete from reel_jobs where false"), {
      code: "42501",
    });
  });
  await t.test(
    "account, object path and whole-minute constraints",
    async () => {
      await assert.rejects(draft(0, "elzinsg"), { code: "23514" });
      await assert.rejects(draft(0.5), { code: "23514" });
      for (const bad of [
        path(other),
        path(owner, zh),
        path().replace("exports", "../raw"),
        path() + ".mp4",
        path().replace("whatelz.ai", "whatelzxai"),
      ]) {
        await assert.rejects(draft(0, en, owner, bad), { code: "23514" });
      }
      const file = path();
      await draft(0, en, owner, file);
      await assert.rejects(draft(0, en, owner, file), { code: "23505" });
    },
  );

  await t.test(
    "atomic hourly spacing within and across approvals",
    async () => {
      const a = await draft(0),
        b = await draft(59),
        c = await draft(60),
        d = await draft(120);
      await assert.rejects(decide("approve", [a, b]), { code: "23P01" });
      assert.deepEqual(await states(a, b), ["draft", "draft"]);
      await decide("approve", [a, c]);
      await assert.rejects(decide("approve", [b, d]), { code: "23P01" });
      assert.deepEqual(await states(a, b, c, d), [
        "scheduled",
        "draft",
        "scheduled",
        "draft",
      ]);
      await decide("cancel", [a, c]);
      await decide("approve", [b]);
      assert.deepEqual(await states(a, b, c), [
        "cancelled",
        "scheduled",
        "cancelled",
      ]);
    },
  );

  await t.test("separate slots per owner and account", async () => {
    const a = await draft(300),
      b = await draft(300, zh),
      c = await draft(300, en, other);
    for (const id of [b, c]) {
      await assert.rejects(decide("approve", [a, id]), /stale selection/);
      assert.deepEqual(await states(a, id), ["draft", "draft"]);
    }
    await decide("approve", [a]);
    await decide("approve", [b], zh);
    await decide("approve", [c], en, other);
    for (const id of [b, c])
      await assert.rejects(decide("cancel", [a, id]), /stale selection/);
    assert.deepEqual(await states(a, b, c), [
      "scheduled",
      "scheduled",
      "scheduled",
    ]);
  });

  await t.test("stale and duplicate selections roll back", async () => {
    const past = await draft(-2000),
      a = await draft(500),
      b = await draft(600);
    await assert.rejects(decide("approve", []), /invalid selection/);
    await assert.rejects(
      decide("approve", Array(169).fill(a)),
      /invalid selection/,
    );
    await assert.rejects(decide("publish", [a]), /invalid action/);
    await assert.rejects(decide("approve", [a, past]), /stale selection/);
    await assert.rejects(decide("approve", [a, a]), /stale selection/);
    await decide("cancel", [b]);
    for (const action of ["approve", "cancel"])
      await assert.rejects(decide(action, [a, b]), /stale selection/);
    assert.deepEqual(await states(past, a, b), ["draft", "draft", "cancelled"]);
  });

  await t.test("cancellation stops before publishing", async () => {
    const a = await draft(720),
      b = await draft(780);
    const change = (state: string) =>
      db.query("update reel_jobs set state=$1 where id=$2", [state, a]);
    await assert.rejects(change("scheduled"), { code: "23514" });
    await decide("approve", [a, b]);
    await assert.rejects(change("processing"), { code: "23514" });
    await db.query(
      "update reel_jobs set state='processing', audio_id='100',container_id=id::text where id=any($1::uuid[])",
      [[a, b]],
    );
    await decide("cancel", [b]);
    await change("publishing");
    await assert.rejects(decide("cancel", [a]), /stale selection/);
    await assert.rejects(change("published"), { code: "23514" });
    await db.query(
      "update reel_jobs set state='published', media_id='301' where id=$1",
      [a],
    );
    await assert.rejects(decide("cancel", [a]), /stale selection/);
    assert.deepEqual(await states(a, b), ["published", "cancelled"]);
  });

  await t.test(
    "stored audience follows actual count and credentials stay owner-only",
    async () => {
      const id = await draft(400);
      for (const count of [null, 0, 199, 200, 201]) {
        const { rows } = await db.query<{ mode: string | null }>(
          "update reel_jobs set followers=$1 where id=$2 returning mode",
          [count, id],
        );
        assert.equal(
          rows[0].mode,
          count === null ? null : count >= 200 ? "trial" : "regular",
        );
      }
      await assert.rejects(
        db.query("update reel_jobs set followers=-1 where id=$1", [id]),
        { code: "23514" },
      );
      const connection = (account: string) =>
        db.query(
          "insert into reel_connections(owner_id,account) values ($1,$2)",
          [owner, account],
        );
      await connection(zh);
      await assert.rejects(connection(zh), { code: "23505" });
      await assert.rejects(connection("elzinsg"), { code: "23514" });
      await assert.rejects(
        db.query(
          "update reel_connections set expires_at=now() where owner_id=$1",
          [owner],
        ),
        { code: "23514" },
      );
      await assert.rejects(
        db.query("delete from reel_connections where false"),
        { code: "42501" },
      );
      const { rows } = await db.query<{ relrowsecurity: boolean }>(
        "select relrowsecurity from pg_class where oid='reel_connections'::regclass",
      );
      assert.equal(rows[0].relrowsecurity, true);
    },
  );
  await t.test("168 hourly approvals per account", async () => {
    for (const account of [en, zh, "elz.ming"]) {
      const { rows } = await db.query<{ id: string }>(
        `insert into reel_jobs(owner_id,account,path,filename,caption,volume,scheduled_at)
      select $1, $2, $3 || gen_random_uuid()::text || '.mp4', 'clip.mp4', '', 35, $4::timestamptz + i*interval '1 hour'
      from generate_series(0,167) i returning id`,
        [owner, account, owner + "/exports/" + account + "/", time(1440)],
      );
      const ids = rows.map((r) => r.id);
      await decide("approve", ids, account);
      assert.deepEqual(await states(...ids), Array(168).fill("scheduled"));
    }
  });
});
