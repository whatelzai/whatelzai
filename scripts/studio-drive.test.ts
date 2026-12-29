import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { inboxId } from "../lib/studio/inbox";

const code = ts.transpile(
  readFileSync(new URL("../lib/studio/drive.ts", import.meta.url), "utf8"),
  {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
);
const token = "example-private-token";
const google = "https://www.googleapis.com";
const session =
  google + "/upload/drive/v3/files?uploadType=resumable&upload_id=session";
const file = {
  file_id: "file",
  filename: "一起来跑步.mp4",
  mime: "video/mp4",
  bytes: 8,
  sha256: "a".repeat(64),
  collection: "Training",
};
const privacy = { ownedByMe: true, shared: false, trashed: false };
const folder = {
  id: "folder",
  mimeType: "application/vnd.google-apps.folder",
  ...privacy,
  appProperties: { whatelzStudio: "library-v1" },
};
const meta = {
  id: file.file_id,
  name: file.filename,
  mimeType: file.mime,
  size: "8",
  sha256Checksum: file.sha256,
  parents: [folder.id],
  ...privacy,
  appProperties: { whatelzStudio: "media-v1", sha256: file.sha256 },
};
const inboxItem = { ...meta, parents: [inboxId], appProperties: undefined };

function fixture(...responses: unknown[]) {
  const calls: { url: URL; init: RequestInit; headers: Headers }[] = [];
  const api = {} as typeof import("../lib/studio/drive");
  vm.runInNewContext(code, {
    exports: api,
    require: (name: string) => (name === "./inbox" ? { inboxId } : {}),
    URL,
    URLSearchParams,
    Response,
    Headers,
    AbortSignal,
    fetch: async (value: string, init: RequestInit) => {
      calls.push({
        url: new URL(value),
        headers: new Headers(init.headers),
        init,
      });
      const response = responses.shift();
      if (response instanceof Error) throw response;
      if (response === undefined) throw Error("unexpected request");
      return response instanceof Response ? response : Response.json(response);
    },
  });
  return { api, calls };
}

test("Drive creates the private app folder once and requests only a resumable upload session", async () => {
  const { api, calls } = fixture(
    { files: [] },
    folder,
    { ids: ["file"] },
    new Response(null, { headers: { Location: session } }),
  );
  const result = await api.beginDriveUpload(token, file);
  assert.equal(result.url, session);
  assert.equal(result.file_id, file.file_id);
  assert.equal(calls.length, 4);
  for (const { url, headers, init } of calls) {
    assert.equal(url.origin, google);
    assert.equal(headers.get("authorization"), "Bearer " + token);
    assert.equal(init.redirect, "error");
    assert.equal(init.cache, "no-store");
    assert.ok(init.signal);
    assert.doesNotMatch(url.href, /example-private-token|permissions/);
  }
  assert.match(calls[0].url.searchParams.get("q")!, /appProperties/);
  assert.equal(JSON.parse(String(calls[1].init.body)).name, "Whatelzai Studio");
  assert.equal(calls[2].url.pathname, "/drive/v3/files/generateIds");
  const create = calls[3];
  assert.equal(create.url.pathname, "/upload/drive/v3/files");
  assert.equal(create.url.searchParams.get("uploadType"), "resumable");
  assert.equal(create.headers.get("x-upload-content-type"), file.mime);
  assert.equal(create.headers.get("x-upload-content-length"), "8");
  const body = JSON.parse(String(create.init.body));
  assert.deepEqual(body.parents, [folder.id]);
  assert.equal(body.id, file.file_id);
  assert.equal(body.appProperties.sha256, file.sha256);
});

test("Drive can reuse the app folder beyond empty listing pages", async () => {
  const { api, calls } = fixture(
    { files: [], nextPageToken: "next" },
    { files: [folder] },
    { ids: ["file"] },
    new Response(null, { headers: { location: session } }),
  );
  await api.beginDriveUpload(token, file);
  assert.equal(calls[1].url.searchParams.get("pageToken"), "next");
  assert.equal(calls.filter((c) => c.init.method === "POST").length, 1);
});

test("Drive rejects invalid upload handles, shared destinations and leaking upstream errors", async () => {
  for (const location of [
    session.replace("https:", "http:"),
    session.replace("googleapis.com", "googleapis.com.attacker.invalid"),
    session.replace("www.", "userinfo@www."),
    session.replace("upload_id", "unused"),
    session + "&access_token=" + token,
  ]) {
    const { api, calls } = fixture(
      { files: [folder] },
      { ids: ["file"] },
      new Response(null, { headers: { location } }),
    );
    await assert.rejects(
      api.beginDriveUpload(token, file),
      /Drive file unavailable/,
    );
    assert.equal(calls.length, 3);
  }
  const { api, calls } = fixture({ files: [{ ...folder, shared: true }] });
  await assert.rejects(api.beginDriveUpload(token, file));
  assert.equal(calls.length, 1);
  for (const failure of [
    new Error(token),
    new Response(token, { status: 403 }),
    new Response(null, { status: 302, headers: { location: session } }),
  ]) {
    await assert.rejects(
      fixture(failure).api.beginDriveUpload(token, file),
      /^(Error: )?Google Drive request failed\.$/,
    );
  }
});

test("Drive finish requires matching app-owned bytes, filename and a private app folder", async () => {
  await fixture(meta, folder).api.finishDriveUpload(token, file);
  for (const patch of [
    { id: "other" },
    { name: "wrong" },
    { size: "9" },
    { mimeType: "image/jpeg" },
    { sha256Checksum: "b".repeat(64) },
    { trashed: true },
    { shared: true },
    { ownedByMe: false },
    { appProperties: {} },
    { parents: [] },
  ]) {
    await assert.rejects(
      fixture({ ...meta, ...patch }, folder).api.finishDriveUpload(token, file),
    );
  }
  for (const patch of [
    { id: "other" },
    { shared: true },
    { appProperties: {} },
  ])
    await assert.rejects(
      fixture(meta, { ...folder, ...patch }).api.finishDriveUpload(token, file),
    );
});

test("Drive hydration follows private inbox ancestry and reports duration in seconds", async () => {
  const nested = {
    ...inboxItem,
    parents: ["nested"],
    videoMediaMetadata: { width: 1080, height: 1920, durationMillis: "3210" },
  };
  const sub = {
    ...folder,
    id: "nested",
    appProperties: undefined,
    parents: [inboxId],
  };
  const info = await fixture(nested, sub).api.driveVideoInfo(token, file);
  assert.equal(info?.duration, 3.21);
  assert.equal(info?.width, 1080);
  assert.equal(info?.height, 1920);
  assert.equal(await fixture(inboxItem).api.driveVideoInfo(token, file), null);
  for (const patch of [
    { trashed: true },
    { shared: true },
    { parents: [] },
    { mimeType: "application/vnd.google-apps.shortcut" },
  ])
    await assert.rejects(
      fixture(nested, { ...sub, ...patch }).api.verifyDriveMedia(token, file),
    );
  const { api, calls } = fixture();
  await assert.rejects(
    api.verifyDriveMedia(token, { ...file, file_id: "../escape" }),
  );
  assert.equal(calls.length, 0);
});

test("Drive streams private media, limits ranges and omits upstream response headers", async () => {
  const binary = "12345678";
  for (const [range, span] of [
    [null, null],
    ["bytes=0-", "0-7"],
    ["bytes=2-4", "2-4"],
    ["bytes=5-50", "5-7"],
    ["bytes=-2", "6-7"],
  ] as const) {
    const [start, end] = span?.split("-").map(Number) ?? [0, 7];
    const body = binary.slice(start, end + 1);
    const headers = new Headers({ "Set-Cookie": token, Location: session });
    if (span) headers.set("Content-Range", "bytes " + span + "/8");
    const { api, calls } = fixture(
      inboxItem,
      new Response(body, { status: span ? 206 : 200, headers }),
      inboxItem,
    );
    const res = await api.readDriveMedia(token, file, range);
    assert.equal(await res.text(), body);
    assert.equal(res.status, span ? 206 : 200);
    assert.equal(res.headers.get("content-type"), file.mime);
    assert.equal(res.headers.get("cache-control"), "private, no-store");
    assert.equal(res.headers.get("set-cookie"), null);
    assert.equal(res.headers.get("location"), null);
    assert.equal(res.headers.get("content-length"), String(body.length));
    assert.equal(calls[1].headers.get("range"), span ? "bytes=" + span : null);
    assert.equal(calls[1].url.searchParams.get("alt"), "media");
  }
  for (const range of [
    "bytes=5-2",
    "bytes=0-2,3-7",
    "bytes=-0",
    "bytes=8-",
    "bytes=-",
    "items=2-4",
  ]) {
    const { api, calls } = fixture(inboxItem);
    const res = await api.readDriveMedia(token, file, range);
    assert.equal(res.status, 416);
    assert.equal(res.headers.get("content-range"), "bytes */8");
    assert.equal(calls.length, 1);
  }
  const changed = fixture(inboxItem, new Response(binary), {
    ...inboxItem,
    sha256Checksum: "b".repeat(64),
  });
  await assert.rejects(changed.api.readDriveMedia(token, file, null));
  const moved = fixture(inboxItem, new Response(binary), {
    ...inboxItem,
    parents: [],
  });
  await assert.rejects(moved.api.readDriveMedia(token, file, null));
});
