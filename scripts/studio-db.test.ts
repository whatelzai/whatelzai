import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const owner = randomUUID(),
  other = randomUUID();
const start = Math.ceil(Date.now() / 60000) * 60000 + 86400000;
const exportPath = (user = owner) =>
  user + "/exports/whatelz.ai/" + randomUUID() + ".mp4";
type Approval = { id: string; revision: string; export_path?: string };
type Snapshot = Approval & {
  state: string;
  approved_at: Date | null;
  shared: boolean;
  reel_job_id: string | null;
  published_at: Date | null;
  media_id: string | null;
  container_id: string | null;
};

test("Content Studio migrations", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create table public.users(id uuid primary key);
    insert into public.users values ('${owner}'),('${other}');
    create schema storage;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);`);
  for (const migration of [
    "20261217022032_reel_schedule",
    "20261217022620_reel_connections",
    "20261228173201_content_studio",
    "20261229015500_studio_drive_library",
  ]) {
    await db.exec(
      readFileSync("supabase/migrations/" + migration + ".sql", "utf8"),
    );
  }

  const approve = (items: Approval[], user = owner) =>
    db.query("select approve_studio($1,$2::jsonb)", [
      user,
      JSON.stringify(items),
    ]);
  const read = async (item: Approval) =>
    (
      await db.query<Snapshot>("select * from studio_posts where id=$1", [
        item.id,
      ])
    ).rows[0];
  async function draft(
    minutes: number,
    format = "photo",
    account = "whatelz.ai",
  ): Promise<Approval> {
    const { rows } = await db.query<Approval>(
      `insert into studio_posts(owner_id,batch_id,sequence,campaign,account,format,source_ids,asset_ids,caption,scheduled_at,shared)
       values($1,gen_random_uuid(),1,'Launch',$2,$3,$4,$5,$6,$7,true) returning id,revision`,
      [
        owner,
        account,
        format,
        [randomUUID()],
        format === "threads" ? [] : [randomUUID()],
        format === "story" ? "" : "One day",
        new Date(start + minutes * 60000).toISOString(),
      ],
    );
    return format === "reel"
      ? { ...rows[0], export_path: exportPath() }
      : rows[0];
  }

  await t.test(
    "private bucket, RLS and grants exclude browser reads and approvals",
    async () => {
      const { rows } = await db.query(
        "select public, file_size_limit::int as bytes from storage.buckets where id='studio-assets'",
      );
      assert.deepEqual(rows, [{ public: false, bytes: 104857600 }]);
      for (const table of ["studio_assets", "studio_posts"]) {
        const check = await db.query<{ relrowsecurity: boolean }>(
          "select relrowsecurity from pg_class where oid=$1::regclass",
          [table],
        );
        assert.equal(check.rows[0].relrowsecurity, true);
      }
      for (const role of ["anon", "authenticated"]) {
        await db.exec("set role " + role);
        await assert.rejects(db.query("select * from studio_assets"), {
          code: "42501",
        });
        await assert.rejects(db.query("select * from studio_posts"), {
          code: "42501",
        });
        await assert.rejects(draft(0), { code: "42501" });
        await assert.rejects(approve([]), { code: "42501" });
        await db.exec("reset role");
      }
      await db.exec("set role service_role");
      await assert.rejects(db.exec("delete from studio_posts where false"), {
        code: "42501",
      });
      await assert.rejects(
        db.exec("update studio_assets set bytes=1 where false"),
        { code: "42501" },
      );
    },
  );

  await t.test(
    "only owner-scoped immutable paths matching the digest and MIME type are accepted",
    async () => {
      const sha = "a".repeat(64);
      const add = (path: string) =>
        db.query(
          `insert into studio_assets(owner_id,path,sha256,filename,mime,bytes,collection,width,height,drive_file_id)
      values($1,$2,$3,'source.jpg','image/jpeg',100,'Launch',1080,1350,'drive-123')`,
          [owner, path, sha],
        );
      const path = owner + "/" + sha + ".jpg";
      for (const invalid of [
        path.replace(owner, other),
        path.replace(".jpg", ".png"),
        path.replace(sha, "b".repeat(64)),
        owner + "/../" + path,
      ]) {
        await assert.rejects(add(invalid), { code: "23514" });
      }
      await add(path);
      await assert.rejects(add(path), { code: "23505" });
      const clip = (id: string | null, bytes: number) =>
        db.query(
          `insert into studio_assets(owner_id,path,sha256,filename,mime,bytes,collection,drive_file_id)
        values($1,$2,$3,'clip.mp4','video/mp4',$4,'Launch',$5)`,
          [
            owner,
            owner + "/" + "b".repeat(64) + ".mp4",
            "b".repeat(64),
            bytes,
            id,
          ],
        );
      await assert.rejects(clip(null, 100), { code: "23514" });
      await assert.rejects(clip("https://example.org/view", 100), {
        code: "23514",
      });
      await assert.rejects(clip("drive-456", 5 * 1024 ** 4 + 1), {
        code: "23514",
      });
      await clip("drive-456", 8 * 1024 ** 3);
      await db.exec(
        "update studio_assets set width=1080,height=1920,duration=15 where drive_file_id='drive-456' and width is null",
      );
      await assert.rejects(
        db.exec("update studio_assets set drive_file_id='swapped'"),
        { code: "42501" },
      );
    },
  );

  await t.test(
    "stale, repeated, foreign and overdue selections cannot partially approve a batch",
    async () => {
      const items = [await draft(1), await draft(2)].sort((a, b) =>
        a.id.localeCompare(b.id),
      );
      const [first, second] = items;
      await db.query(
        "update studio_posts set caption='Edit',revision=gen_random_uuid() where id=$1",
        [second.id],
      );
      await assert.rejects(approve(items), { code: "P0002" });
      await assert.rejects(approve([first, first]), { code: "P0002" });
      await assert.rejects(approve([first], other), { code: "P0002" });
      await assert.rejects(approve([await draft(-2000)]), { code: "P0002" });
      await assert.rejects(approve([]), /invalid batch/);
      await assert.rejects(approve(Array(17).fill(first)), /invalid batch/);
      const unchanged = await read(first);
      assert.equal(unchanged.state, "draft");
      assert.equal(unchanged.approved_at, null);
      assert.equal(unchanged.revision, first.revision);
      await approve([
        first,
        { id: second.id, revision: (await read(second)).revision },
      ]);
      const approved = await read(first);
      assert.equal(approved.state, "scheduled");
      assert.ok(approved.approved_at);
      assert.notEqual(approved.revision, first.revision);
      assert.equal(approved.shared, false);
      await assert.rejects(approve([first]), { code: "P0002" });
    },
  );

  await t.test(
    "one slot per platform and account, conflicting batches roll back linked Reel jobs",
    async () => {
      const reel = await draft(100, "reel");
      await assert.rejects(
        approve([{ ...reel, export_path: exportPath(other) }]),
        { code: "23514" },
      );
      const story = await draft(100, "story");
      await assert.rejects(approve([reel, story]), { code: "23505" });
      assert.equal((await read(reel)).reel_job_id, null);
      assert.equal((await read(story)).state, "draft");
      assert.equal((await db.query("select * from reel_jobs")).rows.length, 0);
      await approve([
        story,
        await draft(100, "threads"),
        await draft(100, "photo", "kingstonshuo"),
      ]);
      await assert.rejects(approve([reel]), { code: "23505" });
      assert.equal((await db.query("select * from reel_jobs")).rows.length, 0);
    },
  );

  await t.test(
    "Reel spacing and publication/cancellation are shared with Reel Bank",
    async () => {
      const first = await draft(300, "reel"),
        near = await draft(359, "reel"),
        hour = await draft(360, "reel");
      await assert.rejects(approve([first, near]), { code: "23P01" });
      assert.equal((await db.query("select * from reel_jobs")).rows.length, 0);
      await approve([first, hour]);
      const initial = await read(first),
        cancel = await read(hour);
      assert.ok(initial.reel_job_id && cancel.reel_job_id);
      const { rows } = await db.query(
        "select original_audio,state,caption from reel_jobs where id=$1",
        [initial.reel_job_id],
      );
      assert.deepEqual(rows, [
        { original_audio: true, state: "scheduled", caption: "One day" },
      ]);
      await db.query("select decide_reel_jobs($1,'whatelz.ai',$2,'cancel')", [
        owner,
        [cancel.reel_job_id],
      ]);
      assert.equal((await read(hour)).state, "cancelled");
      await db.query(
        "update reel_jobs set state='processing',audio_id='original',container_id='123' where id=$1",
        [initial.reel_job_id],
      );
      assert.equal((await read(first)).container_id, "123");
      await db.query(
        "update reel_jobs set state='published',media_id='456' where id=$1",
        [initial.reel_job_id],
      );
      const posted = await read(first);
      assert.equal(posted.state, "published");
      assert.ok(posted.published_at);
      assert.equal(posted.media_id, "456");
      assert.notEqual(posted.revision, initial.revision);
    },
  );
});
