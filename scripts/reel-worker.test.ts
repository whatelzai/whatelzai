import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import * as model from "../lib/reels/model";

// Use the real selector, publish gate and bearer check with no ambient env,
// fetch, Supabase or OAuth access.
const env: Record<string, string> = {};
function load<T>(path: string, deps: Record<string, unknown> = {}): T {
  const exports = {};
  const js = ts.transpile(
    readFileSync(new URL("../" + path + ".ts", import.meta.url), "utf8"),
    {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  );
  vm.runInNewContext(js, {
    exports,
    module: { exports },
    process: { env },
    Buffer,
    Response,
    require: (name: string) => deps[name] ?? {},
  });
  return exports as T;
}
const deps = {
  "./model": model,
  "./connections": { clientFor: async () => null },
};
const meta = load<typeof import("../lib/reels/meta")>("lib/reels/meta", {
  ...deps,
  zod: { z },
});
const queueModule = load<typeof import("../lib/reels/queue")>(
  "lib/reels/queue",
  { ...deps, "./meta": meta },
);
const worker = load<typeof import("../lib/reels/worker")>("lib/reels/worker", {
  ...deps,
  "./meta": meta,
  "./queue": queueModule,
});
type Args = Parameters<typeof worker.advance>;
type Work = NonNullable<Awaited<ReturnType<Args[0]["next"]>>>;
type Patch = Parameters<Args[0]["move"]>[2];
type Row = Work & Partial<Omit<Patch, keyof Work>>;
const due = Date.parse("2027-01-01T12:00:00Z");
const fail = async (): Promise<never> => {
  throw Error("private URL");
};
function fixture(state: Row["state"] = "scheduled") {
  const row: Row = {
    id: "job",
    account: "kingstonshuo",
    state,
    volume: 35,
    caption: "原文",
    scheduled_at: new Date(due).toISOString(),
    updated_at: new Date(due).toISOString(),
    followers: state === "scheduled" ? null : 215,
    container_id: state === "scheduled" ? null : "33",
    path: "clip.mp4",
  };
  const calls = {
    created: [] as Parameters<Args[1]["create"]>[0][],
    published: [] as string[],
  };
  const queue: Args[0] = {
    // Both overlapping invocations can read the same snapshot. Only one
    // compare-and-set can take the claim.
    async next() {
      return ["scheduled", "preparing", "processing", "publishing"].includes(
        row.state,
      )
        ? { ...row }
        : null;
    },
    async move(id, from, patch, container) {
      if (
        id !== row.id ||
        from !== row.state ||
        (container !== undefined && container !== row.container_id)
      )
        return false;
      Object.assign(row, patch);
      return true;
    },
    async recent() {
      return ["1"];
    },
    async url(path) {
      return "https://example.org/" + path;
    },
  };
  const client: Args[1] = {
    async verify() {
      return 215;
    },
    async checkQuota() {},
    async trending() {
      return ["1", "2"].map((id) => ({
        id,
        title: "Song " + id,
        artist: "Artist",
        durationMs: 20_000,
      }));
    },
    async create(data) {
      calls.created.push({ ...data });
      return String(32 + calls.created.length);
    },
    async status() {
      return "FINISHED";
    },
    async publish(id) {
      calls.published.push(id);
      return "44";
    },
  };
  return {
    row,
    queue,
    client,
    calls,
    tick: (now = due) => worker.advance(queue, client, now),
  };
}

test("overlapping ticks prepare once with fresh music, then publish once and never early", async () => {
  const { tick, calls, row, client } = fixture();
  assert.deepEqual(
    (await Promise.all([tick(due - 60_000), tick(due - 60_000)])).sort(),
    ["busy", "processing"],
  );
  assert.deepEqual(calls.created, [
    {
      caption: "原文",
      volume: 35,
      videoUrl: "https://example.org/clip.mp4",
      audioId: "2",
    },
  ]);
  assert.equal(row.followers, 215);
  assert.equal(row.audio_id, "2");
  assert.equal(row.title, "Song 2");
  assert.equal(row.artist, "Artist");
  assert.equal(await tick(due - 1), "waiting");
  client.status = async () => "IN_PROGRESS";
  assert.equal(await tick(), "waiting");
  assert.equal(calls.published.length, 0);
  client.status = async () => "FINISHED";
  client.verify = async () => 216;
  assert.deepEqual((await Promise.all([tick(), tick()])).sort(), [
    "busy",
    "published",
  ]);
  assert.equal(row.media_id, "44");
  assert.equal(row.followers, 216);
  assert.equal(await tick(), "idle");
  assert.deepEqual(calls.published, ["33"]);
});

test("crossing 200 followers in either direction discards the old mode and rebuilds", async () => {
  for (const [before, after] of [
    [199, 200],
    [200, 199],
  ]) {
    const { tick, client, row, calls } = fixture();
    client.verify = async () => before;
    assert.equal(await tick(), "processing");
    assert.equal(row.followers, before);
    client.verify = async () => after;
    assert.equal(await tick(), "rescheduled");
    assert.equal(row.state, "scheduled");
    for (const key of [
      "container_id",
      "followers",
      "audio_id",
      "title",
      "artist",
    ] as const)
      assert.equal(row[key], null, key);
    assert.deepEqual(calls.published, []);
    assert.equal(await tick(), "processing");
    assert.equal(row.followers, after);
    assert.equal(await tick(), "published");
    assert.deepEqual(calls.published, ["34"]);
  }
});

test("a stale status response cannot publish a superseded container", async () => {
  const { tick, row, client, calls } = fixture("processing");
  client.status = async () => {
    row.container_id = "34";
    return "FINISHED";
  };
  assert.equal(await tick(), "busy");
  assert.equal(row.state, "processing");
  assert.deepEqual(calls.published, []);
});

test("cancellation during creation or status check wins before publication", async () => {
  for (const state of ["scheduled", "processing"] as const) {
    const { client, row, tick, calls } = fixture(state);
    client.create = async () => {
      row.state = "cancelled";
      return "33";
    };
    client.status = async () => {
      row.state = "cancelled";
      return "FINISHED";
    };
    await tick();
    assert.equal(row.state, "cancelled");
    assert.equal(await tick(), "idle");
    assert.deepEqual(calls.published, []);
  }
});

test("verification, quota, track, history and export failures prevent all writes to Meta", async () => {
  for (const step of [
    "verify",
    "checkQuota",
    "trending",
    "recent",
    "url",
    "empty",
  ] as const) {
    const { client, queue, tick, calls, row } = fixture();
    if (step === "empty") client.trending = async () => [];
    else if (step === "recent" || step === "url") queue[step] = fail;
    else client[step] = fail;
    assert.equal(await tick(), "failed", step);
    assert.equal(row.state, "failed");
    assert.doesNotMatch(row.message ?? "", /private URL/);
    assert.equal(await tick(), "idle");
    assert.deepEqual(calls, { created: [], published: [] });
  }
});

test("status checks are retryable, but terminal containers are never published again", async () => {
  for (const status of ["ERROR", "EXPIRED", "PUBLISHED"] as const) {
    const { client, tick, row, calls } = fixture("processing");
    const verify = client.verify;
    client.verify = fail;
    assert.equal(await tick(), "waiting");
    client.verify = verify;
    client.status = fail;
    assert.equal(await tick(), "waiting");
    client.status = async () => status;
    assert.equal(await tick(), status === "PUBLISHED" ? "review" : "failed");
    assert.equal(row.state, status === "PUBLISHED" ? "review" : "failed");
    assert.deepEqual(calls.published, []);
  }
});

test("an ambiguous publish or lost confirmation requires review without replay", async () => {
  for (const lost of ["reply", "database"]) {
    const { client, queue, row, calls, tick } = fixture("processing");
    const publish = client.publish,
      move = queue.move;
    if (lost === "reply")
      client.publish = async (id) => {
        await publish(id);
        return fail();
      };
    else
      queue.move = async (...args) =>
        args[2].state === "published" ? fail() : move(...args);
    assert.equal(await tick(), "review");
    assert.equal(row.state, "review");
    assert.match(row.message ?? "", /Check Instagram/);
    assert.equal(await tick(), "idle");
    assert.deepEqual(calls.published, ["33"]);
  }
});

test("fresh claims stay busy and interrupted claims fail or require review", async () => {
  for (const state of ["preparing", "publishing"] as const) {
    const { tick, calls, row } = fixture(state);
    assert.equal(await tick(due + 299_999), "busy");
    assert.equal(await tick(due + 300_000), "interrupted");
    assert.equal(row.state, state === "publishing" ? "review" : "failed");
    assert.equal(await tick(due + 360_000), "idle");
    assert.deepEqual(calls, { created: [], published: [] });
  }
});

test("cron dispatch requires a bearer and production GET, and defaults to disabled", async () => {
  let calls = 0;
  const { GET, HEAD } = load<typeof import("../app/api/cron/reels/route")>(
    "app/api/cron/reels/route",
    {
      "@/lib/admin-push/cron-auth": load("lib/admin-push/cron-auth", {
        "node:crypto": crypto,
      }),
      "@/lib/reels/worker": {
        async runSchedule() {
          calls++;
          return worker.runSchedule(due);
        },
      },
    },
  );
  const get = (authorization = "Bearer test") =>
    GET(
      new Request("https://example.org/api/cron/reels", {
        headers: { authorization },
      }),
    );
  assert.equal((await get()).status, 401);
  env.CRON_SECRET = "test";
  assert.equal((await get("Bearer fake")).status, 401);
  env.VERCEL_ENV = "preview";
  assert.equal((await get()).status, 503);
  env.VERCEL_ENV = "production";
  assert.equal((await HEAD()).status, 405);
  assert.equal(calls, 0);
  const result = await get();
  assert.equal(result.status, 200);
  assert.match(result.headers.get("cache-control") ?? "", /no-store/);
  assert.deepEqual(await result.json(), { enabled: false });
  assert.equal(calls, 1);
  env.REEL_PUBLISH_ENABLED = "false";
  assert.deepEqual(await (await get()).json(), { enabled: false });
});

test("Studio renders preserve original audio and need no music lookup", async () => {
  const { row, client, tick, calls } = fixture();
  row.original_audio = true;
  client.trending = fail;
  assert.equal(await tick(), "processing");
  assert.equal(calls.created[0].audioId, "original");
  assert.equal(await tick(), "published");
});
