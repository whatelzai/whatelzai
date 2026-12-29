import { strict as assert } from "node:assert";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import { inboxId } from "../lib/studio/inbox";
import type { Asset } from "../lib/studio/model";
import { uploadFile } from "../lib/studio/upload";
import { eventMediaAdminHost } from "../lib/event-admin/media-policy";

const owner = randomUUID();
const file = {
  filename: "练习.jpg",
  mime: "image/jpeg" as const,
  bytes: 123,
  sha256: "a".repeat(64),
};
const source = {
  ...file,
  folder_id: inboxId,
  file_id: "private1",
  folders: ["Run", "Bishan"],
};
const upload = {
  ...file,
  action: "start" as const,
  width: 1080,
  height: 1350,
  duration: null,
  collection: "Exports / Run",
  notes: "",
};
const origin = "https://admin.whatelz.ai";
const url = origin + "/api/studio/assets";
const googleUrl =
  "https://www.googleapis.com/upload/drive/v3/files?upload_id=private";
function fixture() {
  const rows: Asset[] = [];
  const calls: string[] = [];
  const state = { connected: true, good: true };
  const db = {
    get storage(): never {
      throw Error("Supabase object storage is forbidden.");
    },
    from(table: string) {
      assert.equal(table, "studio_assets");
      const eqs: Record<string, string> = {};
      let pending: Asset;
      return {
        select() {
          return this;
        },
        eq(k: string, v: string) {
          if (k === "owner_id") assert.equal(v, owner);
          eqs[k] = v;
          return this;
        },
        async maybeSingle() {
          return { data: rows.find((a) => a.sha256 === eqs.sha256) ?? null };
        },
        async in(k: "id" | "sha256", values: string[]) {
          assert.equal(eqs.owner_id, owner);
          assert.ok(values.length <= 100);
          return { data: rows.filter((r) => values.includes(String(r[k]))) };
        },
        insert(a: Asset) {
          assert.equal(a.owner_id, owner);
          assert.ok(
            !("url" in a) &&
              !("file_id" in a) &&
              !("download_url" in a) &&
              !("action" in a),
          );
          pending = a;
          return this;
        },
        async single() {
          if (rows.some((a) => a.sha256 === pending.sha256))
            return { data: null, error: { code: "23505" } };
          const data = { ...pending, id: randomUUID() };
          rows.push(data);
          return { data, error: null };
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
  const mocks: Record<string, unknown> = {
    "server-only": {},
    zod: { z },
    "@/lib/supabase-server": { supabaseAdmin: db },
    "@/lib/daily/server": { dailyOwner: async () => owner },
    "@/lib/event-admin/media-policy": { eventMediaAdminHost },
    "./inbox": { inboxId },
    "./drive": {
      async beginDriveUpload() {
        calls.push("begin");
        return { url: googleUrl, file_id: "private2" };
      },
      async finishDriveUpload() {
        calls.push("finish");
        if (!state.good) throw Error("checksum mismatch");
      },
      async readDriveMedia() {
        calls.push("read");
        return new Response("verified file");
      },
    },
    "./session": {
      studioDriveToken: async () => (state.connected ? "session" : null),
    },
    "./drive-delivery": {
      driveDeliveryUrl: async (u: string, a: Asset, post: string) => {
        assert.equal(u, owner);
        return post + "/" + a.id;
      },
    },
  };
  function load<T>(name: string) {
    const exports = {} as T;
    vm.runInNewContext(
      ts.transpile(
        readFileSync(new URL("../" + name, import.meta.url), "utf8"),
        { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      ),
      {
        exports,
        URL,
        Response,
        process: { env: { WHATELZ_OWNER_USER_ID: owner } },
        require: (k: string) => mocks[k],
      },
    );
    return exports;
  }
  const assets = load<typeof import("../lib/studio/assets")>(
    "lib/studio/assets.ts",
  );
  mocks["./assets"] = assets;
  for (const k of ["assets", "drive", "session"])
    mocks["@/lib/studio/" + k] = mocks["./" + k];
  const incoming = load<typeof import("../lib/studio/incoming")>(
    "lib/studio/incoming.ts",
  );
  const api = load<typeof import("../app/api/studio/assets/route")>(
    "app/api/studio/assets/route.ts",
  );
  const media = load<typeof import("../app/api/studio/media/[id]/route")>(
    "app/api/studio/media/[id]/route.ts",
  );
  const post = (v: object, from = origin) =>
    api.POST(
      new Request(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: from },
        body: JSON.stringify(v),
      }),
    );
  return { rows, calls, state, assets, api, media, post, ...incoming };
}

test("incoming only stores metadata, one row for repeated files, no tokens or byte reads", async () => {
  const f = fixture();
  f.state.connected = false;
  assert.ok(z.toJSONSchema(f.incomingSchema).properties);
  const first = await f.indexIncoming(owner, source);
  assert.equal(first.status, "imported");
  assert.deepEqual(Object.keys(first).sort(), ["id", "status"]);
  assert.equal(
    (
      await f.indexIncoming(owner, {
        ...source,
        file_id: "another",
        filename: "other.jpg",
      })
    ).status,
    "duplicate",
  );
  assert.equal(f.rows.length, 1);
  assert.equal(f.rows[0].drive_file_id, "private1");
  assert.equal(f.rows[0].collection, "Drive / Run / Bishan");
  assert.equal(f.rows[0].width, null);
  assert.equal(
    (await f.checkIncoming(owner, { hashes: [file.sha256] })).existing[0],
    file.sha256,
  );
  await f.indexIncoming(owner, {
    ...source,
    folders: [],
    sha256: "b".repeat(64),
    mime: "video/mp4",
    bytes: 8 * 1024 ** 3,
  });
  assert.equal(f.rows[1].collection, "Drive / 00-Incoming");
  const result = await (await f.api.GET(new Request(url))).json();
  assert.equal(result.connected, false);
  assert.equal(result.assets[0].url, "/api/studio/media/" + first.id);
  assert.deepEqual(f.calls, []);
});

test("metadata rejects file handles, extra fields, foreign owners and invalid references", async () => {
  const f = fixture();
  for (const v of [
    { download_url: "https://example.org/" },
    { bytes: 5 * 1024 ** 4 + 1 },
    { bytes: 0 },
    { folder_id: "bad" },
    { file_id: "../x" },
    { sha256: "1" },
    { mime: "text/html" },
    { owner_id: "id" },
    { folders: ["../out"] },
  ]) {
    await assert.rejects(f.indexIncoming(owner, { ...source, ...v }));
  }
  await assert.rejects(f.indexIncoming("other", source));
  await assert.rejects(async () =>
    f.checkIncoming("other", { hashes: [file.sha256] }),
  );
  await assert.rejects(async () =>
    f.checkIncoming(owner, { hashes: Array(81).fill(file.sha256) }),
  );
  assert.equal(f.rows.length, 0);
});

test("browser uploads use only Drive, verify the actual file before registering and reuse prior files", async () => {
  const f = fixture();
  assert.equal(
    (await f.api.GET(new Request("https://whatelz.ai/api/studio/assets")))
      .status,
    403,
  );
  assert.equal((await f.post(upload, "https://example.com")).status, 403);
  const start = await f.post(upload);
  assert.equal(start.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await start.json(), { url: googleUrl, file_id: "private2" });
  const finish = { ...upload, action: "finish", file_id: "private2" };
  for (const v of [
    { action: "finish" },
    { file_id: "x" },
    { owner_id: owner },
    { mime: "image/svg+xml" },
    { bytes: 104857601 },
    { filename: "../x.jpg" },
    { duration: 2 },
  ])
    assert.equal((await f.post({ ...upload, ...v })).status, 400);
  f.state.good = false;
  assert.equal((await f.post(finish)).status, 503);
  assert.equal(f.rows.length, 0);
  f.state.good = true;
  assert.equal((await f.post(finish)).status, 200);
  assert.equal((await (await f.post(upload)).json()).asset.id, f.rows[0].id);
  assert.equal(f.rows[0].drive_file_id, "private2");
  assert.deepEqual(f.calls, ["begin", "finish", "finish"]);
  f.state.connected = false;
  assert.equal((await f.post(upload)).status, 503);
  assert.equal(f.rows.length, 1);
  assert.ok(!JSON.stringify(f.rows).includes("upload_id"));
});

test("previews need owner Drive access and immutable valid records", async () => {
  const f = fixture();
  const { id } = await f.indexIncoming(owner, source);
  const ctx = { params: Promise.resolve({ id }) };
  const get = (site = "same-origin") =>
    f.media.GET(
      new Request(origin + "/api/studio/media/" + id, {
        headers: { "sec-fetch-site": site },
      }),
      ctx,
    );
  f.state.connected = false;
  assert.equal((await get()).status, 401);
  f.state.connected = true;
  assert.equal((await get("cross-site")).status, 403);
  assert.equal((await get()).status, 200);
  f.rows[0].path = "other";
  assert.equal((await get()).status, 404);
  assert.deepEqual(f.calls, ["read"]);
});

test("large selections preserve order including approved delivery, fail closed on missing rows", async () => {
  const f = fixture();
  await f.indexIncoming(owner, source);
  for (let i = 1; i < 221; i++) f.rows.push({ ...f.rows[0], id: String(i) });
  const ids = ["220", ...f.rows.map((a) => a.id)];
  const ordered = await f.assets.loadAssets(owner, ids);
  assert.deepEqual(
    Array.from(ordered, (a) => a.id),
    ids,
  );
  assert.equal((await f.assets.listAssets(owner, 1))[0].id, "1");
  assert.equal(
    (await f.assets.mediaForDelivery(owner, ["10", "4"], "post"))[0].url,
    "post/10",
  );
  await assert.rejects(f.assets.loadAssets(owner, ["bad"]));
  await assert.rejects(f.assets.listAssets("other"));
});

test("browser rejects invalid selections before reading file bytes", async () => {
  await assert.rejects(uploadFile(new File([], "x.mp4"), "", ""), /100 MiB/);
  await assert.rejects(
    uploadFile(new File(["x"], "x.svg", { type: "image/svg+xml" }), "", ""),
    /JPEG/,
  );
});
