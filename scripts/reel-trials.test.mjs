import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { run, generate } from "./reel-trials.mjs";

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "trial-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "queue.json");
  const ledger = () =>
    JSON.parse(readFileSync(join(dir, "elz-ming-ledger.json"), "utf8"));
  const calls = [];
  const env = { IG_USER_ID: "100", IG_ACCESS_TOKEN: "test" };
  const now = new Date("2026-12-17T03:00:00Z");
  const job = {
    id: "001",
    approved: true,
    due: "2026-12-17T09:00:00+08:00",
    videoUrl: "https://assets.example/001.mp4?sig=private",
    caption: "test",
  };
  const set = (...rows) => writeFileSync(file, JSON.stringify(rows));
  set(job);
  const replies = {
    account: "elz.ming",
    followers: 215,
    status: "IN_PROGRESS",
    fail: false,
  };
  const http = async (url, init) => {
    const endpoint = url.split("/v27.0/")[1];
    calls.push({ endpoint, body: init.body ? JSON.parse(init.body) : null });
    if (replies.fail && endpoint.endsWith("media_publish"))
      throw Error("disconnected");
    const payload = {
      "100?fields=id,username": { id: "100", username: replies.account },
      "100?fields=id,username,followers_count": {
        id: "100",
        username: replies.account,
        followers_count: replies.followers,
      },
      "100/media": { id: "101" },
      "101?fields=status_code": { status_code: replies.status },
      "100/media_publish": { id: "102" },
      "102/insights?metric=views,reach,likes,comments,saved,shares": {
        data: [{ name: "views", values: [{ value: 123 }] }],
      },
    }[endpoint];
    assert.ok(payload);
    return Response.json(payload);
  };
  return {
    dir,
    ledger,
    calls,
    replies,
    set,
    job,
    execute: (options = { publish: true, confirm: "elz.ming" }) =>
      run(file, options, env, http, now),
  };
}

test("prepare from render names in order with Singapore start time, offline", async (t) => {
  const { dir, execute, calls } = fixture(t);
  for (const file of [
    "002-typing.mp4",
    "001-leg-press.mp4",
    "001-leg-press.jpg",
  ])
    writeFileSync(join(dir, file), "");
  const rows = generate(dir, "2026-12-17T09:00:00+08:00");
  assert.equal(rows.length, 2);
  assert.equal(rows[1].due, "2026-12-17T02:00:00.000Z");
  assert.ok(rows.every((r) => !r.approved));
  assert.equal((await execute({})).mode, "offline");
  await assert.rejects(execute({ publish: true }), /confirm/);
  assert.equal(calls.length, 0);
});
test("skip unapproved and future rows, reject alternate account and duplicate paths", async (t) => {
  const { set, execute, job, replies, calls } = fixture(t);
  set(
    { ...job, approved: false },
    { ...job, id: "002", due: "2027-01-01T00:00:00Z" },
  );
  assert.equal((await execute()).mode, "idle");
  set(job, { ...job, id: "002", videoUrl: job.videoUrl + "&ref=123" });
  await assert.rejects(execute(), /Duplicate/);
  set(job);
  replies.account = "wrong";
  await assert.rejects(execute(), /mismatch/);
  assert.ok(calls.every((c) => !c.body));
});
test("manual-only trial, poll until ready, one publication and insights snapshot", async (t) => {
  const { execute, replies, ledger, calls, set, job } = fixture(t);
  await execute();
  assert.deepEqual(calls[1].body.trial_params, {
    graduation_strategy: "MANUAL",
  });
  assert.equal(calls[1].body.media_type, "REELS");
  assert.equal((await execute()).mode, "processing");
  replies.status = "FINISHED";
  set({ ...job, caption: "changed" });
  await assert.rejects(execute(), /changed/);
  set(job);
  assert.equal((await execute()).post, "102");
  assert.equal((await execute()).mode, "idle");
  set({ ...job, id: "003", videoUrl: job.videoUrl + "&ref=123" });
  await assert.rejects(execute(), /already/);
  await execute({ insights: true });
  assert.equal(ledger()[0].metrics[0].views, 123);
  assert.ok(!JSON.stringify(ledger()).includes("private"));
  assert.equal(
    calls.filter((c) => c.endpoint === "100/media_publish").length,
    1,
  );
});
test("fail closed on ambiguous publication result", async (t) => {
  const { execute, replies, calls } = fixture(t);
  await execute();
  replies.status = "FINISHED";
  replies.fail = true;
  await assert.rejects(execute(), /disconnected/);
  await assert.rejects(execute(), /Uncertain/);
  assert.equal(
    calls.filter((c) => c.endpoint === "100/media_publish").length,
    1,
  );
});

test("legacy trial approvals respect the live 200 threshold at creation and publication", async (t) => {
  const { execute, replies, calls, ledger } = fixture(t);
  for (const count of [undefined, null, "200", -1, 200.5]) {
    replies.followers = count;
    await assert.rejects(execute(), /Cannot verify follower count/);
  }
  for (const count of [0, 199]) {
    replies.followers = count;
    await assert.rejects(execute(), /WhatELZ Reel Bank/);
  }
  assert.ok(calls.every((c) => !c.body));
  replies.followers = 200;
  assert.equal((await execute()).mode, "processing");
  replies.status = "FINISHED";
  replies.followers = 199;
  await assert.rejects(execute(), /WhatELZ Reel Bank/);
  replies.followers = undefined;
  await assert.rejects(execute(), /Cannot verify follower count/);
  assert.equal(ledger()[0].phase, "processing");
  assert.deepEqual(
    calls.filter((c) => c.body).map((c) => c.endpoint),
    ["100/media"],
  );
  replies.followers = 201;
  assert.equal((await execute()).mode, "published");
});
