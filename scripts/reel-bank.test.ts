import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import { resolveGrant, summarizeGrant } from "../lib/auth/oauth-consent";

const owner = "owner",
  week = "2026-12-14";
const input = { week, clip: "writing", type: "video/mp4", size: 345 };
function load<T>(file: string, mocks: Record<string, unknown>) {
  const source = readFileSync(new URL("../" + file, import.meta.url), "utf8");
  const mod = { exports: {} as T };
  vm.runInNewContext(
    ts.transpile(source, {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    }),
    {
      module: mod,
      exports: mod.exports,
      require: (name: string) => mocks[name],
      process: { env: { WHATELZ_OWNER_USER_ID: owner } },
      URL,
      Response,
    },
  );
  return mod.exports;
}
function fixture() {
  let exists = false,
    isPublic = false,
    path = "";
  const storage = {
    getBucket: async () =>
      exists
        ? {
            data: {
              public: isPublic,
              file_size_limit: 104857600,
              allowed_mime_types: ["video/mp4"],
            },
          }
        : { error: { status: 404 } },
    createBucket: async (_: string, opts: { public: boolean }) => {
      assert.equal(opts.public, false);
      exists = true;
    },
    from: () => ({
      createSignedUploadUrl: async (p: string, opts: { upsert: boolean }) => {
        assert.equal(opts.upsert, false);
        path = p;
        return { data: { signedUrl: "put" } };
      },
      list: async (
        folder: string,
        opts: { limit: number; sortBy: { order: string } },
      ) => {
        assert.equal(opts.limit, 1);
        assert.equal(opts.sortBy.order, "desc");
        return {
          data: path.startsWith(folder + "/")
            ? [{ id: "1", name: path.split("/").pop() }]
            : [],
        };
      },
      createSignedUrls: async (paths: string[], seconds: number) => {
        assert.equal(seconds, 600);
        return { data: paths.map((p) => ({ path: p, signedUrl: "read" })) };
      },
    }),
  };
  const bank = load<typeof import("../lib/reel-bank")>("lib/reel-bank.ts", {
    "server-only": {},
    "node:crypto": { randomUUID },
    zod: { z },
    "@/lib/supabase-server": { supabaseAdmin: { storage } },
  });
  return {
    bank,
    exists: () => exists,
    makePublic: () => {
      isPublic = true;
    },
  };
}
test("read-only discovery never provisions storage; owner uploads are immutable and week-scoped", async () => {
  const { bank, exists, makePublic } = fixture();
  assert.equal((await bank.listReelClips(owner, { week })).clips.length, 0);
  assert.equal(exists(), false);
  await assert.rejects(bank.signReelUpload("other", input));
  for (const patch of [
    { week: "2026-12-15" },
    { week: "2026-02-30" },
    { week: "../" },
    { clip: "../" },
    { type: "image/png" },
    { size: 104857601 },
    { size: 0 },
    { path: "a" },
  ]) {
    await assert.rejects(bank.signReelUpload(owner, { ...input, ...patch }));
  }
  assert.equal(exists(), false);
  const first = await bank.signReelUpload(owner, input);
  const second = await bank.signReelUpload(owner, input);
  assert.notEqual(first.path, second.path);
  assert.match(second.path, /^owner\/2026-12-14\/writing\/[a-f0-9-]+\.mp4$/);
  const { clips } = await bank.listReelClips(owner, { week });
  assert.equal(clips.length, 1);
  assert.equal(clips[0].url, "read");
  assert.equal(clips[0].path, second.path);
  assert.equal(
    (await bank.listReelClips(owner, { week: "2026-12-21" })).clips.length,
    0,
  );
  await assert.rejects(bank.listReelClips("other", { week }));
  makePublic();
  await assert.rejects(bank.listReelClips(owner, { week }));
  await assert.rejects(bank.signReelUpload(owner, input));
});
test("private source links need explicit OAuth permission", () => {
  assert.ok(!resolveGrant("").includes("reels:read"));
  assert.deepEqual(resolveGrant("reels:read"), ["reels:read"]);
  assert.match(summarizeGrant(["reels:read"]).join(" "), /private Reel/);
});
test("API rejects foreign origins, missing owner and non-admin requests", async () => {
  const { bank } = fixture();
  let signedIn = false;
  const route = load<typeof import("../app/api/reel-bank/route")>(
    "app/api/reel-bank/route.ts",
    {
      "@/lib/reel-bank": bank,
      "@/lib/daily/server": {
        dailyOwner: async () => {
          if (!signedIn) throw Error();
          return owner;
        },
      },
      "@/lib/event-admin/media-policy": {
        eventMediaAdminHost: (req: Request) =>
          new URL(req.url).hostname === "admin.whatelz.ai",
      },
    },
  );
  const endpoint = "https://admin.whatelz.ai/api/reel-bank?week=" + week;
  const upload = (origin: string) =>
    route.POST(
      new Request(endpoint, {
        method: "POST",
        body: JSON.stringify(input),
        headers: { origin, "Content-Type": "application/json" },
      }),
    );
  assert.equal((await route.GET(new Request(endpoint))).status, 403);
  signedIn = true;
  assert.equal(
    (await route.GET(new Request(endpoint.replace("admin.", "")))).status,
    403,
  );
  assert.equal((await upload("https://other.example")).status, 403);
  assert.equal((await upload("https://admin.whatelz.ai")).status, 200);
  const response = await route.GET(new Request(endpoint));
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.equal((await response.json()).clips.length, 1);
});
