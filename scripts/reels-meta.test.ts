import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import { reelMode } from "../lib/reels/model";

// Isolate the Next server-only module from both real credentials and the network.
const script = new vm.Script(
  ts.transpile(
    readFileSync(new URL("../lib/reels/meta.ts", import.meta.url), "utf8"),
    { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  ),
);
function fixture() {
  const env: Record<string, string> = {
    META_ELZ_MING_IG_USER_ID: "99",
    META_ELZ_MING_USER_TOKEN: "mock-ming",
    META_WHATELZ_AI_IG_USER_ID: "100",
    META_WHATELZ_AI_USER_TOKEN: "mock-en",
    META_KINGSTONSHUO_IG_USER_ID: "200",
    META_KINGSTONSHUO_USER_TOKEN: "mock-zh",
  };
  const exports = {} as typeof import("../lib/reels/meta");
  const calls: { url: string; init: RequestInit }[] = [];
  const replies: unknown[] = [];
  const fetch: typeof globalThis.fetch = async (input, init = {}) => {
    calls.push({ url: String(input), init });
    const value = replies.shift();
    if (value instanceof Error) throw value;
    return value instanceof Response ? value : Response.json(value);
  };
  script.runInNewContext({
    module: { exports },
    exports,
    process: { env },
    URL,
    URLSearchParams,
    AbortSignal,
    fetch,
    require: (name: string) =>
      name === "zod" ? { z } : name === "./model" ? { reelMode } : {},
  });
  return { ...exports, env, calls, replies };
}

const params = {
  videoUrl: "https://example.com/reel.mp4?signature=signed&a=b",
  caption: "滴水石穿不是水的力量，而是重复的力量\n#reps",
  audioId: "1618033988749894848",
  volume: 35,
};
const profile = { id: "100", username: "WHATELZ.AI", followers_count: 201 };
const music = {
  audio_id: params.audioId,
  audio_type: "music",
  title: "Title",
  display_artist: "Artist",
  duration_in_ms: 20_000,
  download_url: "https://example.com/private",
};
const base = "https://graph.facebook.com/v27.0/";

test("Facebook Login binds trending music and a MANUAL trial to @whatelz.ai", async () => {
  const { metaClient, calls, replies, chooseTrack } = fixture();
  const client = metaClient("whatelz.ai");
  replies.push(
    profile,
    { data: [{ quota_usage: 6, config: { quota_total: 7 } }] },
    {
      audio: [
        { ...music, audio_type: "original_sound" },
        { ...music, audio_id: 123 },
        music,
      ],
    },
    { id: "301" },
    { status_code: "IN_PROGRESS" },
    { id: "301", status_code: "FINISHED" },
    { id: "500" },
  );
  await client.verify();
  await client.checkQuota();
  const tracks = await client.trending();
  assert.equal(tracks.length, 1);
  assert.deepEqual(
    { ...chooseTrack(tracks, []) },
    {
      id: params.audioId,
      artist: "Artist",
      title: "Title",
      durationMs: 20_000,
    },
  );
  const container = await client.create(params);
  assert.equal(container, "301");
  assert.equal(await client.status(container), "IN_PROGRESS");
  assert.equal(await client.status(container), "FINISHED");
  assert.equal(await client.publish(container), "500");
  assert.deepEqual(
    calls.map(({ url }) => url),
    [
      "100?fields=id,username,followers_count",
      "100/content_publishing_limit?fields=quota_usage,config",
      "ig_audio?audio_type=music&user_id=100",
      "100/media",
      "301?fields=status_code",
      "301?fields=status_code",
      "100/media_publish",
    ].map((route) => base + route),
  );
  for (const { init } of calls) {
    assert.equal(
      new Headers(init.headers).get("authorization"),
      "Bearer mock-en",
    );
    assert.equal(init.redirect, "error");
    assert.equal(init.cache, "no-store");
    assert.ok(init.signal instanceof AbortSignal);
    assert.equal(init.method, init.body ? "POST" : "GET");
  }
  assert.deepEqual(Object.fromEntries(calls[3].init.body as URLSearchParams), {
    media_type: "REELS",
    video_url: params.videoUrl,
    caption: params.caption,
    audio_configuration: JSON.stringify({
      audio_id: params.audioId,
      audio_volume: 35,
    }),
    trial_params: JSON.stringify({ graduation_strategy: "MANUAL" }),
  });
  assert.equal(String(calls[6].init.body), "creation_id=301");
});

test("@elz.ming sends trial parameters with its own Facebook credentials", async () => {
  const { metaClient, calls, replies } = fixture();
  const client = metaClient("elz.ming");
  replies.push(
    { id: "99", username: "elz.ming", followers_count: 200 },
    { id: "301" },
  );
  await client.verify();
  await client.create(params);
  const { init, url } = calls[1];
  assert.equal(url, base + "99/media");
  assert.equal(
    new Headers(init.headers).get("authorization"),
    "Bearer mock-ming",
  );
  const fields = init.body as URLSearchParams;
  assert.equal(fields.has("share_to_feed"), false);
  assert.deepEqual(JSON.parse(fields.get("trial_params")!), {
    graduation_strategy: "MANUAL",
  });
});

test("@kingstonshuo uses its own credentials and a regular Reel", async () => {
  const { metaClient, calls, replies } = fixture();
  const client = metaClient("kingstonshuo");
  replies.push(
    { id: "200", username: "kingstonshuo", followers_count: 199 },
    { id: "91" },
  );
  await client.verify();
  await client.create(params);
  const { init, url } = calls[1];
  assert.equal(url, base + "200/media");
  assert.equal(
    new Headers(init.headers).get("authorization"),
    "Bearer mock-zh",
  );
  const fields = init.body as URLSearchParams;
  assert.equal(fields.has("trial_params"), false);
  assert.equal(fields.get("share_to_feed"), "true");
  assert.equal(
    JSON.parse(fields.get("audio_configuration")!).audio_id,
    params.audioId,
  );
});

test("missing credentials and mismatched account IDs or handles prevent all writes", async () => {
  const { metaClient, configured, calls, replies, env } = fixture();
  assert.equal(configured("kingstonshuo"), true);
  delete env.META_KINGSTONSHUO_USER_TOKEN;
  assert.equal(configured("kingstonshuo"), false);
  assert.throws(() => metaClient("kingstonshuo"), /Facebook/);
  assert.equal(configured("whatelz.ai"), true);
  const client = metaClient("whatelz.ai");
  await assert.rejects(client.create(params), /Verify/);
  replies.push(
    profile,
    { ...profile, id: "200" },
    { ...profile, username: "elzinsg" },
  );
  await client.verify();
  for (let i = 0; i < 2; i++) {
    await assert.rejects(client.verify(), /mismatch/);
    await assert.rejects(client.publish("123"), /Verify/);
  }
  assert.equal(calls.length, 3);
  assert.ok(calls.every((c) => c.init.method === "GET"));
});

test("rotation skips short tracks, then prefers unseen and least recent", () => {
  const { chooseTrack } = fixture();
  const a = { id: "1", artist: "A", title: "Title", durationMs: 20_000 };
  const b = { ...a, id: "2" };
  const c = { ...a, id: "3", durationMs: 19_999 };
  assert.equal(chooseTrack([c, a, b], []), a);
  assert.equal(chooseTrack([a, b], ["1"]), b);
  assert.equal(chooseTrack([a, b], ["1", "2", "1"]), b);
  assert.throws(() => chooseTrack([c], []), /No eligible/);
  assert.throws(() => chooseTrack([], []), /No eligible/);
});

test("honors dynamic account quotas and rejects malformed or unauthorized media requests", async () => {
  const { metaClient, calls, replies } = fixture();
  const client = metaClient("whatelz.ai");
  replies.push(
    profile,
    { data: [{ quota_usage: 8, config: { quota_total: 8 } }] },
    { data: [] },
    { status_code: "READY" },
    { status_code: "FINISHED", id: "2" },
  );
  await client.verify();
  await assert.rejects(client.checkQuota(), /quota exhausted/);
  await assert.rejects(client.checkQuota(), /Unexpected/);
  await assert.rejects(client.status("1"), /Unexpected/);
  await assert.rejects(client.status("1"), /Unexpected/);
  await assert.rejects(client.status("../me"), /Invalid/);
  await assert.rejects(client.publish("abc"), /Invalid/);
  for (const bad of [
    { volume: 0 },
    { volume: 101 },
    { audioId: "" },
    { videoUrl: "http://example.com" },
  ]) {
    await assert.rejects(client.create({ ...params, ...bad }), /Invalid/);
  }
  assert.equal(calls.length, 5);
});

test("errors hide signed URLs and tokens and never replay a lost publish", async () => {
  const { metaClient, MetaError, replies, calls } = fixture();
  const client = metaClient("whatelz.ai");
  replies.push(
    profile,
    Response.json(
      { error: { code: 190, message: "mock-en" } },
      { status: 401 },
    ),
    new Response("mock-en", { status: 200 }),
    new Error(params.videoUrl),
  );
  await client.verify();
  await assert.rejects(
    client.trending(),
    (e) =>
      e instanceof MetaError &&
      /HTTP 401, code 190/.test(e.message) &&
      !e.message.includes("mock-en"),
  );
  await assert.rejects(
    client.status("300"),
    (e) =>
      e instanceof MetaError && e.message === "Unexpected response from Meta.",
  );
  await assert.rejects(
    client.publish("300"),
    (e) =>
      e instanceof MetaError &&
      e.message === "Meta request failed or timed out.",
  );
  assert.equal(calls.length, 4);
});

test("every account switches to manual trial at 200 and rechecks before posting", async () => {
  const { metaClient, calls, replies } = fixture();
  for (const account of ["whatelz.ai", "kingstonshuo", "elz.ming"] as const) {
    const client = metaClient(account, undefined, {
      user: "777",
      token: "new-fb-token",
    });
    for (const followers_count of [0, 199, 200, 201]) {
      replies.push(
        { id: "777", username: account, followers_count },
        { id: "313" },
      );
      assert.equal(await client.verify(), followers_count);
      await client.create(params);
      const { url, init } = calls.at(-1)!;
      assert.equal(url, base + "777/media");
      assert.equal(
        new Headers(init.headers).get("authorization"),
        "Bearer new-fb-token",
      );
      const body = init.body as URLSearchParams;
      assert.equal(
        body.get("trial_params"),
        followers_count >= 200
          ? JSON.stringify({ graduation_strategy: "MANUAL" })
          : null,
      );
      assert.equal(
        body.get("share_to_feed"),
        followers_count >= 200 ? null : "true",
      );
    }
  }
  assert.throws(
    () => metaClient("whatelz.ai", undefined, { user: "", token: "" }),
    /Facebook/,
  );
});

test("a missing or invalid follower count blocks posting and clears the prior count", async () => {
  const { metaClient, replies, calls } = fixture();
  const client = metaClient("whatelz.ai");
  for (const followers_count of [
    undefined,
    null,
    -1,
    1.5,
    Number.MAX_SAFE_INTEGER + 1,
    "199",
  ]) {
    replies.push(profile, { ...profile, followers_count });
    await client.verify();
    await assert.rejects(client.verify(), /Unexpected/);
    await assert.rejects(client.create(params), /Verify/);
    await assert.rejects(client.publish("1"), /Verify/);
  }
  assert.ok(calls.every((c) => c.init.method === "GET"));
});

test("a refused trial never retries as a regular Reel", async () => {
  const { metaClient, replies, calls } = fixture();
  const client = metaClient("whatelz.ai");
  replies.push(
    profile,
    Response.json({ error: { code: 100 } }, { status: 400 }),
  );
  await client.verify();
  await assert.rejects(client.create(params), /code 100/);
  assert.equal(calls.length, 2);
  assert.ok((calls[1].init.body as URLSearchParams).has("trial_params"));
});

test("Studio original audio requests never add an Instagram track", async () => {
  const { metaClient, calls, replies } = fixture();
  const client = metaClient("elz.ming");
  replies.push(
    { id: "99", username: "elz.ming", followers_count: 200 },
    { id: "302" },
  );
  await client.verify();
  await client.create({ ...params, audioId: "original" });
  const fields = calls[1].init.body as URLSearchParams;
  assert.equal(fields.has("audio_configuration"), false);
  assert.equal(fields.has("trial_params"), true);
});
