import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import * as reels from "../lib/reels/model";
import * as model from "../lib/studio/model";

const owner = crypto.randomUUID(),
  account = "whatelz.ai",
  id = crypto.randomUUID(),
  postId = crypto.randomUUID();
const path = owner + "/exports/" + account + "/" + postId + ".mp4";
function fixture() {
  const env: Record<string, string> = {
    VERCEL_ENV: "production",
    REEL_PUBLISH_ENABLED: "true",
    WHATELZ_OWNER_USER_ID: owner,
    STUDIO_DRIVE_CLIENT_ID: "client",
    STUDIO_DRIVE_CLIENT_SECRET: "secret",
    STUDIO_DRIVE_REFRESH_TOKEN: "refresh",
    STUDIO_DRIVE_DELIVERY_SECRET: "x".repeat(32),
  };
  const asset: model.Asset = {
    id,
    owner_id: owner,
    drive_file_id: "file",
    mime: "video/mp4",
    sha256: "a".repeat(64),
    bytes: 100,
    width: 1080,
    height: 1920,
    duration: 5,
    created_at: "",
    path: "",
    collection: "",
    filename: "clip.mp4",
    notes: "",
  };
  const job = {
    id: crypto.randomUUID(),
    path,
    original_audio: true,
    account,
    owner_id: owner,
    state: "preparing",
    approved_at: "now",
  };
  const post = {
    id: postId,
    account,
    owner_id: owner,
    format: "reel",
    state: "preparing",
    asset_ids: [id],
    approved_at: "now",
    reel_job_id: job.id,
    revision: crypto.randomUUID(),
    scheduled_at: new Date(Date.now() + 600000).toISOString(),
  };
  const tables: Record<string, object[]> = {
    studio_posts: [post],
    studio_assets: [asset],
    reel_jobs: [job],
  };
  const calls = {
    oauth: 0,
    read: 0,
    legacy: 0,
    changed: false,
    approval: "",
    now: Date.now(),
  };
  const db = {
    from(name: string) {
      let rows = tables[name] as Array<Record<string, unknown>>;
      return {
        select() {
          return this;
        },
        eq(key: string, val: unknown) {
          rows = rows.filter((r) => r[key] === val);
          return this;
        },
        in(key: string, vals: unknown[]) {
          rows = rows.filter((r) => vals.includes(r[key]));
          return this;
        },
        not(key: string) {
          rows = rows.filter((r) => !!r[key]);
          return this;
        },
        single() {
          return {
            data: rows.length === 1 ? rows[0] : null,
            error: rows.length !== 1,
          };
        },
        maybeSingle() {
          return { data: rows[0] ?? null, error: rows.length > 1 };
        },
        then(done: (response: object) => void) {
          done({ data: rows });
        },
      };
    },
    rpc(name: string, args: { p_items: { export_path: string }[] }) {
      assert.equal(name, "approve_studio");
      calls.approval = args.p_items[0].export_path;
      return {};
    },
  };
  const check = async (token: string, file: { sha256: string }) => {
    assert.equal(token, "access");
    assert.equal(file.sha256, asset.sha256);
    if (calls.changed) throw Error("changed");
  };
  const mocks: Record<string, unknown> = {
    "node:crypto": crypto,
    zod: { z },
    "@/lib/supabase-server": { supabaseAdmin: db },
    "@/lib/reel-bank": {
      privateBucket: () => {
        calls.legacy++;
        return { createSignedUrl: () => ({ data: { signedUrl: "legacy" } }) };
      },
    },
    "./drive": {
      verifyDriveMedia: check,
      readDriveMedia: async (
        token: string,
        file: { sha256: string },
        range: string,
      ) => {
        await check(token, file);
        calls.read++;
        return new Response(range, { status: 206 });
      },
    },
    "./delivery": { verifyDelivery: async () => null },
    "./assets": {
      loadAssets: async (_owner: string, ids: string[]) =>
        ids.length ? [asset] : [],
    },
  };
  function load<T>(file: string) {
    const exports = {};
    vm.runInNewContext(
      ts.transpile(
        readFileSync(new URL("../" + file + ".ts", import.meta.url), "utf8"),
        { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      ),
      {
        exports,
        require: (name: string) => mocks[name] ?? {},
        process: { env },
        Date: class extends Date {
          static now() {
            return calls.now;
          }
        },
        URL,
        URLSearchParams,
        Response,
        Headers,
        AbortSignal,
        Buffer,
        fetch: async (url: string, opts: RequestInit) => {
          assert.equal(url, "https://oauth2.googleapis.com/token");
          assert.equal(opts.redirect, "error");
          calls.oauth++;
          return Response.json({ access_token: "access" });
        },
      },
    );
    return exports as T;
  }
  const service = load<typeof import("../lib/studio/drive-delivery")>(
    "lib/studio/drive-delivery",
  );
  mocks["@/lib/studio/drive-delivery"] = mocks["./drive-delivery"] = service;
  mocks["./model"] = reels;
  const queue = load<typeof import("../lib/reels/queue")>("lib/reels/queue");
  mocks["./model"] = model;
  const server =
    load<typeof import("../lib/studio/server")>("lib/studio/server");
  const route = load<typeof import("../app/api/studio/delivery/[id]/route")>(
    "app/api/studio/delivery/[id]/route",
  );
  const get = (url: string) =>
    route.GET(new Request(url, { headers: { range: "bytes=0-2" } }), {
      params: Promise.resolve({ id }),
    });
  return { calls, env, asset, service, post, job, queue, tables, get, server };
}

test("A text-only Threads draft can be scheduled without a Drive grant", async () => {
  const { env, post, server, calls } = fixture();
  env.STUDIO_DRIVE_REFRESH_TOKEN = "";
  post.format = "threads";
  post.asset_ids = [];
  post.state = "draft";
  await server.studioCommand(owner, {
    action: "approve",
    items: [{ id: postId, revision: post.revision }],
    rights: true,
  });
  assert.equal(calls.oauth, 0);
  assert.equal(calls.approval, null);
});

test("Studio approval checks Drive without storing a second copy", async () => {
  const { calls, post, server, env } = fixture();
  post.state = "draft";
  const approve = () =>
    server.studioCommand(owner, {
      action: "approve",
      items: [{ id: postId, revision: post.revision }],
      rights: true,
    });
  env.STUDIO_DRIVE_CLIENT_ID = "";
  await assert.rejects(approve(), /background Drive/);
  env.STUDIO_DRIVE_CLIENT_ID = "client";
  calls.changed = true;
  await assert.rejects(approve(), /Drive could not verify/);
  assert.equal(calls.approval, "");
  calls.changed = false;
  await approve();
  assert.equal(calls.approval, path);
  assert.equal(calls.legacy, 0);
  assert.equal(calls.read, 0);
});

test("Studio Reel pointers require the corresponding job, never a storage fallback", async () => {
  const { queue, job, post, tables, calls, get } = fixture();
  const url = await queue.readExport(owner, account, path);
  const response = await get(url);
  assert.equal(response.status, 206);
  assert.equal(await response.text(), "bytes=0-2");
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  job.state = "cancelled";
  assert.equal((await get(url)).status, 404);
  post.reel_job_id = crypto.randomUUID();
  await assert.rejects(queue.readExport(owner, account, path));
  tables.studio_posts = [];
  await assert.rejects(queue.readExport(owner, account, path));
  assert.equal(calls.legacy, 0);
  job.original_audio = false;
  assert.equal(await queue.readExport(owner, account, path), "legacy");
});

test("Delivery links are scoped to one approval, file, origin and ten-minute window", async () => {
  const { service, post, asset, get, calls, env } = fixture();
  post.format = "story";
  const link = await service.driveDeliveryUrl(owner, asset, postId);
  assert.equal(new URL(link).origin, "https://admin.whatelz.ai");
  assert.ok(!link.includes("refresh"));
  for (const url of [
    link.replace(postId, crypto.randomUUID()),
    link.replace("admin.whatelz.ai", "example.com"),
    link + "x",
  ])
    assert.equal((await get(url)).status, 404);
  assert.equal(calls.oauth, 0);
  post.state = "processing";
  assert.equal((await get(link)).status, 206);
  calls.changed = true;
  assert.equal((await get(link)).status, 404);
  calls.changed = false;
  post.state = "cancelled";
  assert.equal((await get(link)).status, 404);
  post.state = "preparing";
  env.REEL_PUBLISH_ENABLED = "false";
  assert.equal((await get(link)).status, 404);
  env.REEL_PUBLISH_ENABLED = "true";
  calls.now += 600000;
  assert.equal((await get(link)).status, 404);
  assert.equal(calls.read, 1);
  await assert.rejects(service.driveDeliveryUrl("other", asset, postId));
  await assert.rejects(
    service.driveDeliveryUrl(owner, { ...asset, sha256: null }, postId),
  );
});
