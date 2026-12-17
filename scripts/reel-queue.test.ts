import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import * as policy from "../lib/event-admin/media-policy";
import * as model from "../lib/reels/model";

const owner = randomUUID(),
  account = "whatelz.ai",
  origin = "https://admin.whatelz.ai";
const approval = { action: "approve", account, ids: [randomUUID()] };
const upload = { action: "upload", account, size: model.maxBytes };

// Exercise the route, schemas and queue with isolated credentials and no network.
function fixture() {
  const env: Record<string, string> = {
    WHATELZ_OWNER_USER_ID: owner,
    VERCEL_ENV: "production",
  };
  const context = {
    user: owner as string,
    followers: 199 as number | undefined,
    quota: 1,
    duration: 20000,
    uploaded: false,
  };
  const decisions: unknown[] = [],
    drafts: unknown[] = [];
  const deps: Record<string, unknown> = {
    "node:crypto": { randomUUID },
    zod: { z },
    "./model": model,
    "@/lib/reels/model": model,
    "@/lib/event-admin/media-policy": policy,
    "@/lib/daily/server": { dailyOwner: async () => context.user },
    "@/lib/supabase-server": {
      supabaseAdmin: {
        rpc(name: string, params: unknown) {
          decisions.push({ name, params });
          return {};
        },
        from: () => ({
          insert: (rows: unknown[]) => {
            drafts.push(...rows);
            return {};
          },
        }),
      },
    },
    "@/lib/reel-bank": {
      privateBucket: () => ({
        createSignedUploadUrl: () => ({ data: { signedUrl: "upload-url" } }),
        createSignedUrls: (paths: string[]) => ({
          data: context.uploaded
            ? paths.map((path) => ({ path, signedUrl: "private-url" }))
            : [],
        }),
      }),
    },
  };
  function load<T>(file: string): T {
    const exports = {};
    const js = ts.transpile(
      readFileSync(new URL("../" + file + ".ts", import.meta.url), "utf8"),
      {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    );
    vm.runInNewContext(js, {
      exports,
      module: { exports },
      process: { env },
      URL,
      Response,
      AbortSignal,
      require: (name: string) => deps[name] ?? {},
    });
    return exports as T;
  }
  const meta = load<typeof import("../lib/reels/meta")>("lib/reels/meta");
  deps["./meta"] = meta;
  deps["./connections"] = {
    clientFor: (_owner: string, username: model.ReelAccount) =>
      meta.metaClient(
        username,
        async (input) => {
          const url = String(input);
          if (url.includes("content_publishing_limit"))
            return Response.json({
              data: [
                { quota_usage: 1, config: { quota_total: context.quota } },
              ],
            });
          if (url.includes("ig_audio"))
            return Response.json({
              audio: [
                {
                  audio_type: "music",
                  audio_id: "5",
                  title: "Song",
                  display_artist: "Artist",
                  duration_in_ms: context.duration,
                },
              ],
            });
          return Response.json({
            id: "1",
            username,
            followers_count: context.followers,
          });
        },
        { user: "1", token: "fake" },
      ),
  };
  deps["@/lib/reels/queue"] = load("lib/reels/queue");
  const { POST } = load<typeof import("../app/api/reel-bank/schedule/route")>(
    "app/api/reel-bank/schedule/route",
  );
  const post = (data: unknown, source = origin, host = origin) =>
    POST(
      new Request(host + "/api/reel-bank/schedule", {
        method: "POST",
        headers: { origin: source, "content-type": "application/json" },
        body: JSON.stringify(data),
      }),
    );
  return { post, env, context, decisions, drafts };
}

test("each account check reads its current count and returns the automatic mode", async () => {
  const { post, context } = fixture();
  for (const account of model.accounts) {
    for (const [followers, mode] of [
      [0, "regular"],
      [199, "regular"],
      [200, "trial"],
      [201, "trial"],
    ] as const) {
      context.followers = followers;
      const response = await post({ account, action: "check" });
      assert.match(response.headers.get("cache-control") ?? "", /no-store/);
      assert.deepEqual(await response.json(), {
        followers,
        mode,
        tracks: [
          { id: "5", title: "Song", artist: "Artist", durationMs: 20000 },
        ],
      });
    }
  }
  context.followers = undefined;
  assert.equal((await post({ account, action: "check" })).status, 409);
});

test("the audience remains visible without a usable track, but approval is blocked", async () => {
  const { post, env, context, decisions } = fixture();
  env.REEL_PUBLISH_ENABLED = "true";
  context.quota = 20;
  context.duration = 1000;
  context.followers = 200;
  assert.deepEqual(await (await post({ account, action: "check" })).json(), {
    followers: 200,
    mode: "trial",
    tracks: [],
  });
  assert.equal((await post(approval)).status, 409);
  assert.equal(decisions.length, 0);
});

test("the owner cannot override routing, target the following account or approve from another origin", async () => {
  const { post, context, decisions } = fixture();
  const other = "https://example.org";
  assert.equal((await post(approval, other)).status, 403);
  assert.equal((await post(approval, other, other)).status, 403);
  for (const patch of [
    { account: "elzinsg" },
    { mode: "regular" },
    { followers: 1000 },
    { ids: [] },
    { ids: Array(169).fill(randomUUID()) },
  ])
    assert.equal((await post({ ...approval, ...patch })).status, 400);
  context.user = "";
  assert.equal((await post(approval)).status, 403);
  context.user = randomUUID();
  assert.equal((await post(upload)).status, 409);
  assert.equal(decisions.length, 0);
});

test("approvals require explicit production enablement, a live count and quota", async () => {
  const { post, context, env, decisions } = fixture();
  assert.equal((await post(approval)).status, 409);
  env.REEL_PUBLISH_ENABLED = "true";
  env.VERCEL_ENV = "preview";
  assert.equal((await post(approval)).status, 409);
  env.VERCEL_ENV = "production";
  assert.equal((await post(approval)).status, 409);
  context.quota = 10;
  context.followers = undefined;
  assert.equal((await post(approval)).status, 409);
  assert.equal(decisions.length, 0);
  context.followers = 200;
  assert.equal((await post(approval)).status, 200);
  assert.deepEqual(structuredClone(decisions), [
    {
      name: "decide_reel_jobs",
      params: {
        p_owner: owner,
        p_account: account,
        p_action: "approve",
        p_ids: approval.ids,
      },
    },
  ]);
});

test("only uploaded exports for this account can become hourly drafts, with the caption intact", async () => {
  const { post, context, drafts } = fixture();
  assert.equal(
    (await post({ ...upload, size: model.maxBytes + 1 })).status,
    400,
  );
  const { path } = await (await post(upload)).json();
  assert.ok(model.exportPath(owner, account, path));
  const at = (minutes: number) =>
    new Date((Math.ceil(Date.now() / 60000) + minutes) * 60000).toISOString();
  const item = {
    filename: "1.mp4",
    path,
    caption: "想是问题，做是答案",
    volume: 35,
    scheduledAt: at(60),
  };
  const draft = (items: unknown[]) => post({ account, action: "draft", items });
  assert.equal((await draft([item])).status, 409);
  context.uploaded = true;
  for (const bad of [
    path.replace(account, "kingstonshuo"),
    path.replace(owner, randomUUID()),
    path + "/../x.mp4",
  ])
    assert.equal((await draft([{ ...item, path: bad }])).status, 409);
  assert.equal((await draft([{ ...item, state: "scheduled" }])).status, 400);
  assert.equal(
    (await draft([item, { ...item, scheduledAt: at(90) }])).status,
    409,
  );
  assert.equal(drafts.length, 0);
  assert.equal((await draft([item])).status, 200);
  const { scheduledAt, ...fields } = item;
  assert.deepEqual(structuredClone(drafts), [
    { ...fields, scheduled_at: scheduledAt, account, owner_id: owner },
  ]);
});
