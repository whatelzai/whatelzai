/* eslint-disable @typescript-eslint/no-require-imports -- Node runs this CommonJS fixture directly. */
const test = require("node:test");
const assert = require("node:assert/strict");
const sync = require("./studio-drive-sync.cjs");
const root = "19PZAG9EcibORI_-r6XauudCiKkHzgP-a";
const folder = "application/vnd.google-apps.folder";
const hash = (n) => n.toString(16).padStart(64, "0");
function file(id, n, parent = root, mime_type = "image/jpeg") {
  return {
    id,
    title: id,
    mime_type,
    size: "11",
    parent_ids: [parent],
    sha256_checksum: hash(n),
    url: "https://drive.google.com/file/d/" + id + "/view",
  };
}
function fixture(files) {
  const writes = [],
    reads = [],
    fetched = [],
    known = new Set();
  const drive = (structuredContent) => ({ structuredContent });
  const mcp = (value) => ({ content: [{ text: JSON.stringify(value) }] });
  const tools = {
    mcp__codex_apps__google_drive_list_folder_page({ url }) {
      return drive({
        files: files.filter((f) =>
          f.parent_ids.includes(url.split("/").at(-1)),
        ),
      });
    },
    mcp__codex_apps__google_drive_get_file_metadata({ fileId }) {
      return drive(files.find((f) => f.id === fileId));
    },
    mcp__codex_apps__google_drive_fetch(opts) {
      const entry = files.find((f) => f.url === opts.url);
      assert.deepEqual(opts, {
        url: entry.url,
        download_raw_file: true,
        include_base64: false,
      });
      fetched.push(entry.id);
      return drive({
        ...entry,
        file_size_bytes: 11,
        file_uri: { download_url: "test-token" },
      });
    },
    mcp__codex_apps__whatelz_read({ action, arguments: args }) {
      assert.equal(action, "studio.check_incoming");
      reads.push(args.hashes);
      return mcp({ existing: args.hashes.filter((h) => known.has(h)) });
    },
    mcp__codex_apps__whatelz_write({ action, arguments: args }) {
      assert.equal(action, "studio.import_incoming");
      writes.push(args);
      known.add(args.sha256);
      return mcp({ status: "imported", id: "asset" });
    },
  };
  return { tools, writes, reads, fetched };
}

test("empty intermediate pages, nested folders, replays and changed contents", async () => {
  const photo = file("photo", 1, "pics", "image/webp");
  const { tools, writes, reads, fetched } = fixture([
    { ...file("pics", 0, root, folder), title: "Our/Picnic" },
    photo,
    file("video", 2, root, "video/quicktime"),
    file("copy", 2),
  ]);
  const list = tools.mcp__codex_apps__google_drive_list_folder_page;
  tools.mcp__codex_apps__google_drive_list_folder_page = (opts) =>
    opts.page_token
      ? list(opts)
      : { structuredContent: { files: [], next_page_token: "second" } };
  const result = await sync(tools);
  assert.equal(result.imported, 2);
  assert.equal(result.duplicate, 1);
  assert.deepEqual(fetched, ["video", "photo"]);
  assert.deepEqual(reads, [[hash(2)], [hash(1)]]);
  assert.deepEqual(writes[1], {
    folder_id: root,
    file_id: "photo",
    filename: "photo",
    folders: ["Our Picnic"],
    mime: "image/webp",
    bytes: 11,
    sha256: hash(1),
    download_url: "test-token",
  });
  photo.title = "renamed";
  assert.equal((await sync(tools)).duplicate, 3);
  assert.equal(fetched.length, 2);
  photo.sha256_checksum = hash(3);
  assert.equal((await sync(tools)).imported, 1);
  assert.equal(writes.at(-1).filename, "renamed");
});

test("ignore shortcuts and unsupported files, reject invalid files individually", async () => {
  const { tools, fetched } = fixture([
    file("shortcut", 1, root, "application/vnd.google-apps.shortcut"),
    file("document", 2, root, "text/plain"),
    { ...file("empty", 3), size: "0" },
    { ...file("large", 4), size: "104857601" },
    { ...file("bad", 5), sha256_checksum: null },
    file("ok", 6, root, "video/mp4"),
  ]);
  const r = await sync(tools);
  assert.deepEqual(r.skipped, {
    shortcut: 1,
    unsupported: 1,
    oversized: 1,
    empty: 1,
    outside: 0,
    depth: 0,
  });
  assert.equal(r.failures.metadata, 1);
  assert.deepEqual(fetched, ["ok"]);
});

test("recheck folder and file membership after preflight", async () => {
  const { tools, fetched } = fixture([
    file("source", 0, root, folder),
    file("child", 1, "source"),
    file("outside", 2),
  ]);
  const meta = tools.mcp__codex_apps__google_drive_get_file_metadata;
  const seen = new Set();
  tools.mcp__codex_apps__google_drive_get_file_metadata = (opts) => {
    const r = meta(opts);
    if (seen.has(opts.fileId))
      return {
        structuredContent: { ...r.structuredContent, parent_ids: ["private"] },
      };
    seen.add(opts.fileId);
    return r;
  };
  assert.equal((await sync(tools)).skipped.outside, 2);
  assert.deepEqual(fetched, []);
});

test("fail closed on invalid preflight and continue after individual transfer errors without logging URLs", async () => {
  const { tools, fetched } = fixture([file("first", 1), file("second", 2)]);
  const read = tools.mcp__codex_apps__whatelz_read;
  tools.mcp__codex_apps__whatelz_read = () => ({ isError: true });
  assert.equal((await sync(tools)).failures.check, 2);
  assert.deepEqual(fetched, []);
  tools.mcp__codex_apps__whatelz_read = read;
  const write = tools.mcp__codex_apps__whatelz_write;
  tools.mcp__codex_apps__whatelz_write = (opts) => {
    if (opts.arguments.file_id === "first")
      throw Error(opts.arguments.download_url);
    return write(opts);
  };
  const r = await sync(tools);
  assert.equal(r.imported, 1);
  assert.equal(r.failures.transfer, 1);
  assert.doesNotMatch(JSON.stringify(r), /test-token/);
});

test("bounded preflight requests and repeated page token detection", async () => {
  const { tools, reads } = fixture(
    Array.from({ length: 81 }, (_, i) =>
      file("asset" + i, i, root, "image/png"),
    ),
  );
  const list = tools.mcp__codex_apps__google_drive_list_folder_page;
  tools.mcp__codex_apps__google_drive_list_folder_page = (opts) => ({
    structuredContent: {
      files: opts.page_token ? [] : list(opts).structuredContent.files,
      next_page_token: "stuck",
    },
  });
  const r = await sync(tools);
  assert.equal(r.imported, 81);
  assert.deepEqual(
    reads.map((h) => h.length),
    [80, 1],
  );
  assert.equal(r.failures.listing, 1);
});
