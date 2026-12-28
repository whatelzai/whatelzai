import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import * as model from "../lib/reels/model";
import type { Format } from "../lib/studio/model";

// Run production adapters with fake HTTP and no access to ambient credentials.
type Worker = typeof import("../lib/studio/worker");
type Work = Parameters<Worker["advancePost"]>[0];
type Move = NonNullable<Parameters<Worker["advancePost"]>[2]>;
const due = Date.parse("2027-01-05T12:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString();
const owner = "owner",
  account = "whatelz.ai";
const profile = { id: "51", username: "WHATELZ.AI", followers_count: 10 };
const quota = { data: [{ quota_usage: 4, config: { quota_total: 20 } }] };

function fixture(format: Format = "photo") {
  const env: Record<string, string> = {
    WHATELZ_OWNER_USER_ID: owner,
    VERCEL_ENV: "production",
    REEL_PUBLISH_ENABLED: "true",
    META_WHATELZ_AI_THREADS_TOKEN: "for-brand",
    WHATELZ_THREADS_PUBLISH_TOKEN: "for-personal",
  };
  const calls: { url: string; init: RequestInit }[] = [];
  const replies: unknown[] = [];
  const fetch: typeof globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const reply = replies.shift();
    if (reply instanceof Error) throw reply;
    return Response.json(reply);
  };
  function load<T>(name: string, deps: Record<string, unknown>): T {
    const exports = {};
    const source = readFileSync(
      new URL("../" + name + ".ts", import.meta.url),
      "utf8",
    );
    vm.runInNewContext(
      ts.transpile(source, {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
      }),
      {
        exports,
        module: { exports },
        URL,
        URLSearchParams,
        AbortSignal,
        fetch,
        Response,
        process: { env },
        require: (key: string) => (key === "zod" ? { z } : (deps[key] ?? {})),
      },
    );
    return exports as T;
  }
  const meta = load<typeof import("../lib/reels/meta")>("lib/reels/meta", {
    "./model": model,
  });
  const shared = {
    "@/lib/reels/queue": {
      live: () =>
        env.REEL_PUBLISH_ENABLED === "true" && env.VERCEL_ENV === "production",
    },
    "@/lib/reels/meta": meta,
  };
  const delivery = load<typeof import("../lib/studio/delivery")>(
    "lib/studio/delivery",
    {
      ...shared,
      "@/lib/reels/model": model,
      "@/lib/reels/connections": {
        connectionStatus: async () => ({ configured: true }),
        clientFor: async () =>
          meta.metaClient(account, fetch, {
            user: profile.id,
            token: "for-instagram",
          }),
      },
    },
  );
  const worker = load<Worker>("lib/studio/worker", {
    ...shared,
    "./delivery": delivery,
    "./assets": {
      mediaForDelivery: async (_: string, ids: string[]) =>
        ids.map((id) => ({
          mime: id.endsWith(".mp4") ? "video/mp4" : "image/jpeg",
          url: "https://example.org/" + id,
        })),
    },
  });
  const row: Work & { media_id?: string; message?: string } = {
    id: "id",
    owner_id: owner,
    revision: "reviewed-revision",
    account,
    format,
    caption: format === "story" ? "" : "一起学习",
    asset_ids:
      format === "threads"
        ? []
        : format === "carousel"
          ? ["two", "one"]
          : ["one"],
    state: "scheduled",
    scheduled_at: iso(due),
    approved_at: iso(due - 1200000),
    updated_at: iso(due - 1200000),
    container_id: null,
  };
  let now = due;
  const move: Move = async (post, patch) => {
    if (
      post.state !== row.state ||
      post.updated_at !== row.updated_at ||
      post.container_id !== row.container_id
    )
      return null;
    Object.assign(row, patch, { updated_at: iso(now) });
    return { ...row };
  };
  return {
    row,
    calls,
    replies,
    delivery,
    env,
    load,
    params: (index: number) =>
      Object.fromEntries(calls[index].init.body as URLSearchParams),
    tick: (ms = due, handler = move) =>
      worker.advancePost({ ...row }, (now = ms), handler),
    move,
  };
}

test("carousel keeps slide order and caption, polls before publishing, claims once across concurrent ticks", async () => {
  const { row, replies, calls, params, tick } = fixture("carousel");
  replies.push(profile, quota, { id: "21" }, { id: "11" }, { id: "12" });
  assert.equal(await tick(due - 121000), "waiting");
  assert.deepEqual(
    (await Promise.all([tick(due - 120000), tick(due - 120000)])).sort(),
    ["busy", "processing"],
  );
  assert.deepEqual(params(2), {
    is_carousel_item: "true",
    image_url: "https://example.org/two",
  });
  assert.deepEqual(params(3), {
    is_carousel_item: "true",
    image_url: "https://example.org/one",
  });
  assert.deepEqual(params(4), {
    media_type: "CAROUSEL",
    caption: row.caption,
    children: '["21","11"]',
  });
  assert.equal(await tick(due - 1), "waiting");
  replies.push(profile, quota, { status_code: "IN_PROGRESS" });
  assert.equal(await tick(), "waiting");
  replies.push(
    profile,
    profile,
    quota,
    quota,
    { status_code: "FINISHED" },
    { status_code: "FINISHED" },
    { id: "90" },
  );
  assert.deepEqual((await Promise.all([tick(), tick()])).sort(), [
    "busy",
    "published",
  ]);
  assert.equal(row.media_id, "90");
  assert.equal(await tick(), "ignored");
  assert.equal(calls.filter((c) => c.url.endsWith("/media_publish")).length, 1);
  assert.deepEqual(params(-1 + calls.length), { creation_id: "12" });
});

test("photo and image/video Stories use the right fields without accidental caption or feed fallback", async () => {
  for (const [format, id] of [
    ["photo", "photo"],
    ["story", "image"],
    ["story", "video.mp4"],
  ] as const) {
    const { row, replies, tick, params } = fixture(format);
    row.asset_ids = [id];
    replies.push(profile, quota, { id: "77" });
    assert.equal(await tick(), "processing");
    assert.deepEqual(params(2), {
      [id.endsWith(".mp4") ? "video_url" : "image_url"]:
        "https://example.org/" + id,
      ...(format === "story"
        ? { media_type: "STORIES" }
        : { caption: row.caption }),
    });
  }
  const { row, replies, tick, calls } = fixture("story");
  row.caption = "Unexpected";
  replies.push(profile, quota);
  assert.equal(await tick(), "failed");
  assert.equal(calls.length, 2);
});

test("Threads verifies the account on both phases, keeps text exact and waits for processing", async () => {
  const { row, replies, tick, calls, params } = fixture("threads");
  replies.push(
    profile,
    { id: "22" },
    profile,
    { id: "22", status: "FINISHED" },
    { id: "99" },
  );
  assert.equal(await tick(), "processing");
  assert.deepEqual(params(1), { media_type: "TEXT", text: row.caption });
  assert.equal(await tick(due + 29999), "waiting");
  assert.equal(await tick(due + 60000), "published");
  assert.equal(row.media_id, "99");
  assert.deepEqual(
    calls.map((c) => c.url),
    [
      "me?fields=id,username",
      "51/threads",
      "me?fields=id,username",
      "22?fields=status",
      "51/threads_publish",
    ].map((s) => "https://graph.threads.com/v1.0/" + s),
  );
  for (const { init } of calls) {
    assert.equal(init.redirect, "error");
    assert.equal(
      new Headers(init.headers).get("authorization"),
      "Bearer for-brand",
    );
  }
});

test("status is read-only and each Threads publisher is isolated; disabled or mismatched accounts cannot post", async () => {
  const { env, delivery, calls, replies, tick } = fixture("threads");
  assert.equal(await delivery.deliveryStatus(owner, account, "photo"), null);
  assert.equal(
    await delivery.deliveryStatus(owner, "elz.ming", "threads"),
    null,
  );
  assert.match(
    (await delivery.deliveryStatus(owner, "kingstonshuo", "threads"))!,
    /Configure/,
  );
  assert.match(
    (await delivery.deliveryStatus("another", account, "photo"))!,
    /owner/,
  );
  env.REEL_PUBLISH_ENABLED = "false";
  assert.match(
    (await delivery.verifyDelivery(owner, account, "threads"))!,
    /disabled/,
  );
  env.REEL_PUBLISH_ENABLED = "true";
  env.VERCEL_ENV = "preview";
  assert.match(
    (await delivery.verifyDelivery(owner, account, "photo"))!,
    /disabled/,
  );
  env.VERCEL_ENV = "production";
  assert.equal(calls.length, 0);
  replies.push({ ...profile, username: "elz.ming" });
  assert.equal(await tick(), "failed");
  assert.ok(calls.every((c) => c.init.method === "GET"));
});

test("unapproved, expired, stale, and cancelled rows cannot publish", async () => {
  const { row, calls, tick, replies, move } = fixture();
  row.approved_at = "";
  assert.equal(await tick(), "ignored");
  row.approved_at = iso(due - 3600000);
  row.state = "draft";
  assert.equal(await tick(), "ignored");
  row.state = "scheduled";
  assert.equal(await tick(due + 601000), "failed");
  row.state = "publishing";
  assert.equal(await tick(due + 602000), "busy");
  assert.equal(await tick(due + 902000), "review");
  assert.equal(calls.length, 0);
  row.state = "processing";
  row.container_id = "71";
  replies.push(profile, quota, { status_code: "FINISHED" });
  assert.equal(
    await tick(due, async (post, patch) => {
      row.state = "cancelled";
      return move(post, patch);
    }),
    "busy",
  );
  assert.ok(calls.every((c) => c.init.method === "GET"));
});

test("unknown publish result and lost database acknowledgement are never retried", async () => {
  for (const lost of ["reply", "save"]) {
    const { row, calls, tick, replies, move } = fixture();
    row.state = "processing";
    row.container_id = "34";
    replies.push(
      profile,
      quota,
      { status_code: "FINISHED" },
      lost === "reply" ? Error("secret URL") : { id: "20" },
    );
    assert.equal(
      await tick(due, async (post, patch) => {
        if (patch.state === "published") throw Error("secret URL");
        return move(post, patch);
      }),
      "review",
    );
    assert.doesNotMatch(row.message!, /secret/);
    assert.equal(await tick(due + 60000), "ignored");
    assert.equal(
      calls.filter((c) => c.url.endsWith("/media_publish")).length,
      1,
    );
  }
});

test("production cron invokes both queues, isolates failing jobs and redacts thrown errors", async () => {
  const { load } = fixture();
  let calls = 0;
  const route = load<typeof import("../app/api/cron/reels/route")>(
    "app/api/cron/reels/route",
    {
      "@/lib/admin-push/cron-auth": { validPushCronBearer: () => true },
      "@/lib/reels/worker": {
        runSchedule: async () => {
          calls++;
          return [];
        },
      },
      "@/lib/studio/worker": {
        runStudioSchedule: async () => {
          calls++;
          throw Error("secret");
        },
      },
    },
  );
  const result = await route.GET(new Request("https://example.org"));
  assert.equal(calls, 2);
  assert.equal(result.status, 503);
  assert.doesNotMatch(await result.text(), /secret/);
});
