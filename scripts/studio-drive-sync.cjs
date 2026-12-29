// Drive-only source library. Read metadata and index references without
// copying media. Only counters leave this function, even on connector errors.
module.exports = async function sync(tools) {
  const root = "19PZAG9EcibORI_-r6XauudCiKkHzgP-a";
  const folderType = "application/vnd.google-apps.folder";
  const allowed = new Set([
    "image/jpeg",
    "image/png",
    "image/webp",
    "video/mp4",
    "video/quicktime",
  ]);
  const result = {
    folders: 0,
    scanned: 0,
    imported: 0,
    duplicate: 0,
    failed: 0,
    failures: { listing: 0, metadata: 0, check: 0, index: 0 },
    skipped: {
      shortcut: 0,
      unsupported: 0,
      empty: 0,
      oversized: 0,
      outside: 0,
      depth: 0,
    },
  };
  function fail(stage, count = 1) {
    result.failed += count;
    result.failures[stage] += count;
  }
  function data(response) {
    if (!response || response.isError) throw Error("Tool failed.");
    return response.structuredContent ?? JSON.parse(response.content[0].text);
  }
  function label(value, limit) {
    const clean = value
      .replace(/[\\/\p{Cc}\p{Cf}]/gu, " ")
      .trim()
      .slice(0, limit)
      .trim();
    return (
      clean.replace(/[\uD800-\uDBFF]$/u, "").replace(/^\.{1,2}$/u, "") ||
      "Untitled"
    );
  }
  const metadata = async (id, parent, mime) => {
    if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,256}$/.test(id))
      throw Error("Invalid ID.");
    const item = data(
      await tools.mcp__codex_apps__google_drive_get_file_metadata({
        fileId: id,
        fields: "id,name,mimeType,size,sha256Checksum,parents,trashed",
      }),
    );
    if (
      item.id !== id ||
      item.mime_type !== mime ||
      !Array.isArray(item.parent_ids)
    )
      throw Error("Invalid metadata.");
    if (
      item.trashed ||
      item.shortcut_target_id ||
      !item.parent_ids.includes(parent)
    )
      return null;
    return item;
  };

  const known = new Set();
  const visited = new Set([root]);
  const queue = [{ id: root, parents: [], folders: [] }];

  async function examine(entry, folder) {
    const mime = entry.mime_type;
    if (mime === "application/vnd.google-apps.shortcut") {
      result.skipped.shortcut++;
      return;
    }
    if (mime !== folderType && !allowed.has(mime)) {
      result.skipped.unsupported++;
      return;
    }
    const item = await metadata(entry.id, folder.id, mime);
    if (!item) {
      result.skipped.outside++;
      return;
    }
    if (mime === folderType) {
      if (visited.has(item.id)) return;
      if (folder.folders.length >= 32) {
        result.skipped.depth++;
        return;
      }
      visited.add(item.id);
      queue.push({
        id: item.id,
        parents: [...folder.parents, folder.id],
        folders: [...folder.folders, label(item.title, 120)],
      });
      return;
    }
    const bytes = Number(item.size);
    if (!Number.isSafeInteger(bytes) || !/^[0-9]+$/.test(item.size))
      throw Error("Invalid size.");
    if (bytes === 0) {
      result.skipped.empty++;
      return;
    }
    if (bytes > 5 * 1024 ** 4) {
      result.skipped.oversized++;
      return;
    }
    if (
      typeof item.sha256_checksum !== "string" ||
      !/^[0-9a-f]{64}$/.test(item.sha256_checksum)
    )
      throw Error("Missing file metadata.");
    return item;
  }

  // A folder can move during pagination. Check every link both before
  // listing a page and immediately before indexing a file from that page.
  async function inInbox(folder) {
    for (let i = 0; i < folder.parents.length; i++) {
      const id = folder.parents[i + 1] ?? folder.id;
      if (!(await metadata(id, folder.parents[i], folderType))) return false;
    }
    return true;
  }

  async function index(item, folder) {
    const sha256 = item.sha256_checksum;
    if (known.has(sha256)) {
      result.duplicate++;
      return;
    }
    if (!(await inInbox(folder))) {
      result.skipped.outside++;
      return;
    }
    const latest = await metadata(item.id, folder.id, item.mime_type);
    if (!latest) {
      result.skipped.outside++;
      return;
    }
    if (latest.sha256_checksum !== sha256 || latest.size !== item.size)
      throw Error("File changed.");
    const reply = data(
      await tools.mcp__codex_apps__whatelz_write({
        action: "studio.index_incoming",
        arguments: {
          folder_id: root,
          file_id: item.id,
          filename: label(latest.title, 255),
          mime: item.mime_type,
          bytes: Number(item.size),
          sha256,
          folders: folder.folders,
        },
      }),
    );
    if (
      !reply.id ||
      (reply.status !== "imported" && reply.status !== "duplicate")
    )
      throw Error("Invalid reply.");
    known.add(sha256);
    result[reply.status]++;
  }

  async function batch(entries, folder) {
    const items = [];
    for (let i = 0; i < entries.length; i += 4) {
      const chunk = await Promise.allSettled(
        entries.slice(i, i + 4).map((entry) => examine(entry, folder)),
      );
      for (const r of chunk) {
        if (r.status === "rejected") fail("metadata");
        else if (r.value) items.push(r.value);
      }
    }
    const hashes = [
      ...new Set(items.map((item) => item.sha256_checksum)),
    ].filter((h) => !known.has(h));
    if (hashes.length) {
      try {
        const { existing } = data(
          await tools.mcp__codex_apps__whatelz_read({
            action: "studio.check_incoming",
            arguments: { hashes },
          }),
        );
        if (
          !Array.isArray(existing) ||
          existing.some((h) => !hashes.includes(h))
        )
          throw Error("Invalid preflight.");
        for (const h of existing) known.add(h);
      } catch {
        fail("check", items.length);
        return;
      }
    }
    // Serial writes allow immediate deduplication within the same batch.
    for (const item of items) {
      try {
        await index(item, folder);
      } catch {
        fail("index");
      }
    }
  }

  for (const folder of queue) {
    let page_token;
    const tokens = new Set();
    try {
      do {
        if (!(await inInbox(folder))) {
          result.skipped.outside++;
          break;
        }
        const page = data(
          await tools.mcp__codex_apps__google_drive_list_folder_page({
            url: "https://drive.google.com/drive/folders/" + folder.id,
            page_size: 80,
            ...(page_token ? { page_token } : {}),
          }),
        );
        if (!Array.isArray(page.files)) throw Error("Invalid Drive page.");
        result.scanned += page.files.length;
        for (let i = 0; i < page.files.length; i += 80)
          await batch(page.files.slice(i, i + 80), folder);
        page_token = page.next_page_token;
        if (tokens.has(page_token)) throw Error("Repeated page token.");
        tokens.add(page_token);
      } while (page_token);
      result.folders++;
    } catch {
      fail("listing");
    }
  }
  return result;
};
