import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { importAsset, incomingMatches, uploadSchema } from "./assets";
import { inboxId } from "./inbox";
import { inspectMedia } from "./inspect-media";

const { sha256, mime, filename, bytes } = uploadSchema.shape;
export const lookupSchema = z.strictObject({
  hashes: z.array(sha256).min(1).max(80),
});

// The Drive connector checks ancestry. Studio accepts only temporary file
// handles from the connector's download host, never a Drive sharing URL.
export const incomingSchema = z.strictObject({
  folder_id: z.literal(inboxId),
  file_id: z.string().regex(/^[a-zA-Z0-9_-]{1,256}$/),
  folders: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(255)
        .regex(/^[^/\\\p{Cc}]+$/u),
    )
    .max(32),
  filename,
  mime,
  bytes,
  sha256,
  download_url: z
    .string()
    .max(8192)
    .regex(/^https:\/\/[a-z0-9-]+\.oaiusercontent\.com\/[^#\s\\]+$/),
});

export function checkIncoming(owner: string, input: unknown) {
  return incomingMatches(owner, lookupSchema.parse(input).hashes);
}

async function download(file: z.infer<typeof incomingSchema>) {
  const response = await fetch(file.download_url, {
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(60000),
  });
  const size = response.headers.get("content-length");
  if (
    response.status !== 200 ||
    !response.body ||
    (size !== null && Number(size) !== file.bytes)
  ) {
    await response.body?.cancel();
    throw Error();
  }
  // Do not rely solely on Content-Length or allocate an unbounded arrayBuffer.
  const data = Buffer.alloc(file.bytes);
  const reader = response.body.getReader();
  let used = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (used + value.byteLength > data.length) throw Error();
      data.set(value, used);
      used += value.byteLength;
    }
  } finally {
    await reader.cancel();
  }
  if (
    used !== data.length ||
    createHash("sha256").update(data).digest("hex") !== file.sha256
  )
    throw Error();
  return data;
}

export async function importIncoming(owner: string, input: unknown) {
  const source = incomingSchema.parse(input);
  try {
    return await importAsset(owner, source.sha256, async () => {
      const data = await download(source);
      const dimensions = await inspectMedia(data, source.mime);
      const folder = source.folders.join(" / ") || "00-Incoming";
      return {
        bytes: data,
        file: {
          ...dimensions,
          collection: ("Drive / " + folder)
            .slice(0, 160)
            .replace(/[\uD800-\uDBFF]$/u, "")
            .trim(),
          filename: source.filename,
          sha256: source.sha256,
          bytes: data.length,
          mime: source.mime,
          notes: "",
        },
      };
    });
  } catch {
    // Fetch exceptions can include the signed query string. Never echo it.
    throw Error("Private media import failed. Check the source and retry.");
  }
}
