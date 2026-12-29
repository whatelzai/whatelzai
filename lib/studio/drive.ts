import "server-only";
import { inboxId } from "./inbox";

type Media = { mime: string; bytes: number; sha256: string };
type Reference = Media & { file_id: string };
type Metadata = {
  id: string;
  name: string;
  mimeType: string;
  trashed: boolean;
  ownedByMe: boolean;
  shared: boolean;
  parents?: string[];
  appProperties?: { whatelzStudio?: string; sha256?: string };
  size?: string;
  sha256Checksum?: string;
  videoMediaMetadata?: {
    width: number;
    height: number;
    durationMillis: string;
  };
};

const api = "https://www.googleapis.com";
const files = "/drive/v3/files";
const folderMime = "application/vnd.google-apps.folder";
const fields =
  "id,name,mimeType,trashed,ownedByMe,shared,parents,appProperties";
const marker = "library-v1";
const upload = "media-v1";
const privateCache = "private, no-store";
const supported = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "video/mp4",
  "video/quicktime",
];

function ensure(condition: unknown): asserts condition {
  if (!condition) throw Error("Drive file unavailable or changed.");
}

function checkFile(file: Media) {
  ensure(
    supported.includes(file.mime) &&
      Number.isSafeInteger(file.bytes) &&
      file.bytes > 0 &&
      /^[0-9a-f]{64}$/.test(file.sha256),
  );
}

function validId(id: string) {
  ensure(typeof id === "string" && /^[A-Za-z0-9_-]{1,256}$/.test(id));
  return id;
}

async function request(token: string, path: string, options: RequestInit = {}) {
  ensure(token && !/\s/.test(token));
  try {
    const response = await fetch(api + path, {
      ...options,
      headers: { Authorization: "Bearer " + token, ...options.headers },
      cache: "no-store",
      redirect: "error",
      signal: options.signal ?? AbortSignal.timeout(15000),
    });
    if (response.ok) return response;
    await response.body?.cancel();
  } catch {
    // Never pass Google response bodies, temporary upload handles or tokens to callers.
  }
  throw Error("Google Drive request failed.");
}

async function json<T>(token: string, path: string, body?: object): Promise<T> {
  const response = await request(
    token,
    path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  const data = await response.json().catch(() => null);
  ensure(data && typeof data === "object");
  return data;
}

function privateFile(item: Metadata) {
  ensure(
    item.ownedByMe === true && item.shared === false && item.trashed === false,
  );
}

function checkRoot(folder: Metadata) {
  privateFile(folder);
  ensure(
    folder.mimeType === folderMime &&
      folder.appProperties?.whatelzStudio === marker,
  );
  return validId(folder.id);
}

async function studioFolder(token: string) {
  const params = new URLSearchParams({
    q:
      "trashed = false and 'me' in owners and mimeType = '" +
      folderMime +
      "' and appProperties has { key='whatelzStudio' and value='" +
      marker +
      "' }",
    fields: "files(" + fields + "),incompleteSearch,nextPageToken",
    spaces: "drive",
    orderBy: "createdTime",
    pageSize: "1",
  });
  const seen = new Set<string>();
  for (;;) {
    const page = await json<{
      files: Metadata[];
      incompleteSearch?: boolean;
      nextPageToken?: string;
    }>(token, files + "?" + params);
    ensure(Array.isArray(page.files) && !page.incompleteSearch);
    if (page.files.length) return checkRoot(page.files[0]);
    if (!page.nextPageToken) break;
    ensure(!seen.has(page.nextPageToken) && seen.size < 10);
    seen.add(page.nextPageToken);
    params.set("pageToken", page.nextPageToken);
  }
  return checkRoot(
    await json<Metadata>(token, files + "?fields=" + fields, {
      name: "Whatelzai Studio",
      mimeType: folderMime,
      appProperties: { whatelzStudio: marker },
    }),
  );
}

export async function beginDriveUpload(
  token: string,
  file: Media & { filename: string; collection: string },
) {
  checkFile(file);
  const parent = await studioFolder(token);
  const generated = await json<{ ids: string[] }>(
    token,
    files + "/generateIds?count=1&space=drive",
  );
  const file_id = validId(generated.ids?.[0]);
  const response = await request(
    token,
    "/upload" + files + "?uploadType=resumable",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": file.mime,
        "X-Upload-Content-Length": String(file.bytes),
      },
      body: JSON.stringify({
        id: file_id,
        name: file.filename,
        mimeType: file.mime,
        parents: [parent],
        appProperties: { whatelzStudio: upload, sha256: file.sha256 },
      }),
    },
  );
  const location = response.headers.get("location");
  ensure(location && URL.canParse(location));
  const session = new URL(location);
  ensure(
    session.origin === api &&
      !session.username &&
      !session.password &&
      !session.hash &&
      session.pathname === "/upload" + files &&
      session.searchParams.get("upload_id") &&
      !session.searchParams.has("access_token") &&
      ![...session.searchParams.values()].some((value) =>
        value.includes(token),
      ),
  );
  return { url: session.href, file_id };
}

async function metadata(token: string, id: string, media = false) {
  const extra = media ? ",size,sha256Checksum,videoMediaMetadata" : "";
  const item = await json<Metadata>(
    token,
    files + "/" + validId(id) + "?fields=" + fields + extra,
  );
  ensure(item.id === id);
  privateFile(item);
  return item;
}

async function checked(token: string, file: Reference) {
  checkFile(file);
  const item = await metadata(token, file.file_id, true);
  ensure(
    item.mimeType === file.mime &&
      item.size === String(file.bytes) &&
      item.sha256Checksum === file.sha256,
  );
  return item;
}

// Drive IDs survive moves. Follow the current parents instead of trusting the
// collection name or the ancestry observed during the hourly metadata scan.
async function verified(token: string, file: Reference, finishing = false) {
  const item = await checked(token, file);
  let current = item;
  for (let depth = 0; depth <= 32; depth++) {
    ensure(current.parents?.length === 1);
    const parent = current.parents[0];
    if (!finishing && parent === inboxId) return item;
    current = await metadata(token, parent);
    ensure(current.mimeType === folderMime);
    if (depth === 0 && current.appProperties?.whatelzStudio === marker) {
      checkRoot(current);
      ensure(
        item.appProperties?.whatelzStudio === upload &&
          item.appProperties.sha256 === file.sha256,
      );
      return item;
    }
    ensure(!finishing);
  }
  throw Error("File outside Studio.");
}

export async function finishDriveUpload(
  token: string,
  file: Reference & { filename: string },
) {
  const item = await verified(token, file, true);
  ensure(item.name === file.filename);
}

export async function verifyDriveMedia(token: string, file: Reference) {
  await verified(token, file);
}

export async function driveVideoInfo(token: string, file: Reference) {
  const info = (await verified(token, file)).videoMediaMetadata;
  if (!file.mime.startsWith("video/") || !info) return null;
  const { width, height, durationMillis } = info;
  const duration = Number(durationMillis) / 1000;
  if (
    ![width, height].every((n) => Number.isInteger(n) && n > 0 && n <= 65535) ||
    !Number.isFinite(duration) ||
    duration <= 0
  )
    return null;
  return { width, height, duration };
}

function byteRange(input: string, total: number) {
  const m = /^bytes=(\d*)-(\d*)$/i.exec(input);
  if (!m || (!m[1] && !m[2])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0, total - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(total - 1, Number(m[2])) : total - 1;
  if (start > end || start >= total) return null;
  return { start, end };
}

export async function readDriveMedia(
  token: string,
  file: Reference,
  range: string | null,
): Promise<Response> {
  await verified(token, file);
  const span = range === null ? null : byteRange(range, file.bytes);
  const headers = new Headers({
    "Cache-Control": privateCache,
    "Content-Type": file.mime,
    "Accept-Ranges": "bytes",
    "X-Content-Type-Options": "nosniff",
  });
  if (range !== null && !span) {
    headers.set("Content-Range", "bytes */" + file.bytes);
    return new Response(null, { status: 416, headers });
  }
  const media = await request(
    token,
    files + "/" + file.file_id + "?alt=media",
    {
      headers: {
        "Accept-Encoding": "identity",
        ...(span ? { Range: "bytes=" + span.start + "-" + span.end } : {}),
      },
      signal: AbortSignal.timeout(120000),
    },
  );
  try {
    const length = span ? span.end - span.start + 1 : file.bytes;
    const size = media.headers.get("content-length");
    ensure(
      media.body &&
        media.status === (span ? 206 : 200) &&
        (size === null || size === String(length)),
    );
    if (span) {
      const content = "bytes " + span.start + "-" + span.end + "/" + file.bytes;
      ensure(media.headers.get("content-range") === content);
      headers.set("Content-Range", content);
    }
    // Detect replacement between inspecting the file and opening its stream.
    await verified(token, file);
    headers.set("Content-Length", String(length));
    return new Response(media.body, { status: media.status, headers });
  } catch {
    await media.body?.cancel().catch(() => {});
    throw Error("Drive file unavailable or changed.");
  }
}
