import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import type { Asset } from "../lib/studio/model";
import { uploadFile } from "../lib/studio/upload";
import { eventMediaAdminHost } from "../lib/event-admin/media-policy";

const owner = "owner";
const input = {
  action: "start" as const,
  filename: "练习.jpg",
  collection: "Summer",
  notes: "One morning",
  bytes: 123,
  mime: "image/jpeg" as const,
  width: 800,
  height: 600,
  duration: null,
  sha256: "a".repeat(64),
};

function fixture() {
  const rows: Asset[] = [];
  const config = {
    public: false,
    file_size_limit: 104857600,
    allowed_mime_types: [input.mime],
  };
  const object = { id: "file", contentType: "image/jpeg", size: input.bytes };
  const store = {
    async createSignedUploadUrl(path: string, options: { upsert: boolean }) {
      assert.equal(options.upsert, false);
      return { data: { signedUrl: "put/" + path } };
    },
    async info() {
      return { data: object };
    },
    async createSignedUrls(paths: string[], seconds: number) {
      return {
        data: paths
          .filter(() => !!object.id)
          .map((path) => ({ path, signedUrl: seconds + "/" + path }))
          .reverse(),
      };
    },
  };
  const db = {
    storage: { getBucket: async () => ({ data: config }), from: () => store },
    from(name: string) {
      assert.equal(name, "studio_assets");
      let hash: string;
      let pending: Asset;
      return {
        select() {
          return this;
        },
        eq(key: string, value: string) {
          if (key === "owner_id") assert.equal(value, owner);
          else if (key === "sha256") hash = value;
          return this;
        },
        async maybeSingle() {
          return { data: rows.find((a) => a.sha256 === hash) ?? null };
        },
        insert(row: Asset) {
          pending = row;
          return this;
        },
        async single() {
          const row = { ...pending, id: String(rows.length) };
          rows.push(row);
          return { data: row };
        },
        async in(_key: string, ids: string[]) {
          assert.ok(ids.length <= 100);
          return { data: rows.filter((a) => ids.includes(a.id)) };
        },
        order() {
          return this;
        },
        async range(first: number, last: number) {
          assert.equal(last - first, 99);
          return { data: rows.slice(first, last + 1) };
        },
      };
    },
  };
  function load<T>(file: string, mocks: Record<string, unknown>) {
    const exports = {} as T;
    vm.runInNewContext(
      ts.transpile(
        readFileSync(new URL("../" + file, import.meta.url), "utf8"),
        { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      ),
      {
        exports,
        module: { exports },
        URL,
        Response,
        process: { env: { WHATELZ_OWNER_USER_ID: owner } },
        require: (name: string) => (name === "zod" ? { z } : mocks[name]),
      },
    );
    return exports;
  }
  const lib = load<typeof import("../lib/studio/assets")>(
    "lib/studio/assets.ts",
    {
      "server-only": {},
      "@/lib/supabase-server": { supabaseAdmin: db },
    },
  );
  const route = load<typeof import("../app/api/studio/assets/route")>(
    "app/api/studio/assets/route.ts",
    {
      "@/lib/studio/assets": lib,
      "@/lib/daily/server": { dailyOwner: async () => owner },
      "@/lib/event-admin/media-policy": { eventMediaAdminHost },
    },
  );
  return { object, rows, config, lib, route };
}

test("private intake only accepts same-origin owner metadata for supported media", async () => {
  const { lib, route, config } = fixture();
  const api = "https://admin.whatelz.ai/api/studio/assets";
  const request = (origin: string) =>
    new Request(api, {
      method: "POST",
      body: JSON.stringify(input),
      headers: { origin, "content-type": "application/json" },
    });
  assert.equal(
    (await route.GET(new Request("https://whatelz.ai/api/studio/assets")))
      .status,
    403,
  );
  assert.equal((await route.POST(request("https://example.com"))).status, 403);
  const result = await route.POST(request("https://admin.whatelz.ai"));
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("cache-control"), "private, no-store");
  assert.equal((await result.json()).url, "put/owner/" + input.sha256 + ".jpg");
  for (const patch of [
    { bytes: 104857601 },
    { bytes: 0 },
    { filename: "../x.jpg" },
    { path: "bad" },
    { sha256: "a".repeat(63) },
    { mime: "image/svg+xml" },
    { mime: "video/mp4" },
    { duration: 5 },
    { width: 0 },
  ]) {
    assert.equal(
      lib.uploadSchema.safeParse({ ...input, ...patch }).success,
      false,
    );
  }
  await assert.rejects(lib.changeUpload("other", input));
  config.public = true;
  await assert.rejects(lib.changeUpload(owner, input));
});

test("completion verifies storage metadata and registering a duplicate reuses its original record", async () => {
  const { lib, rows, object } = fixture();
  const finish = { ...input, action: "finish" as const };
  object.size++;
  await assert.rejects(lib.changeUpload(owner, finish));
  object.size--;
  object.contentType = "video/mp4";
  await assert.rejects(lib.changeUpload(owner, finish));
  object.contentType = input.mime;
  assert.equal(rows.length, 0);
  await lib.changeUpload(owner, finish);
  const existing = await lib.changeUpload(owner, {
    ...input,
    notes: "different",
  });
  assert.equal(existing.asset?.notes, input.notes);
  assert.ok(existing.asset?.url);
  assert.equal(rows.length, 1);
  assert.ok(!("url" in rows[0]));
  object.id = "";
  assert.equal((await lib.listAssets(owner))[0].url, undefined);
  await assert.rejects(lib.signAssets(owner, rows, 60));
  await assert.rejects(lib.mediaForDelivery(owner, [rows[0].id]));
});

test("private delivery preserves asset order and refuses missing or foreign files", async () => {
  const { lib, rows } = fixture();
  for (const c of ["a", "b"])
    await lib.changeUpload(owner, {
      ...input,
      sha256: c.repeat(64),
      action: "finish",
    });
  const files = await lib.mediaForDelivery(owner, ["1", "0"]);
  assert.equal(files[0].url, "600/" + rows[1].path);
  assert.equal(files[1].url, "600/" + rows[0].path);
  assert.equal((await lib.listAssets(owner, 1))[0].id, "1");
  await assert.rejects(lib.loadAssets(owner, ["2"]));
  await assert.rejects(lib.listAssets("other"));
  rows[1].path = "other/" + input.sha256 + ".jpg";
  await assert.rejects(lib.mediaForDelivery(owner, ["1"]));
});

test("browser rejects invalid selections before reading file bytes", async () => {
  await assert.rejects(uploadFile(new File([], "x.mp4"), "", ""), /100 MiB/);
  await assert.rejects(
    uploadFile(new File(["x"], "x.svg", { type: "image/svg+xml" }), "", ""),
    /JPEG/,
  );
});

test("large batches resolve assets in bounded queries without losing references", async () => {
  const { lib, rows } = fixture();
  await lib.changeUpload(owner, { ...input, action: "finish" });
  for (let i = 1; i < 221; i++) rows.push({ ...rows[0], id: String(i) });
  const ids = ["220", ...rows.map((row) => row.id), "0"];
  const ordered = await lib.loadAssets(owner, ids);
  assert.deepEqual(
    ordered.map((file) => file.id),
    ids,
  );
});
