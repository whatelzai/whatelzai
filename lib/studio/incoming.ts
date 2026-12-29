import "server-only";
import { z } from "zod";
import {
  driveId,
  sourceFields,
  incomingMatches,
  recordReference,
} from "./assets";
import { inboxId } from "./inbox";

export const lookupSchema = z.strictObject({
  hashes: z.array(sourceFields.sha256).min(1).max(80),
});
export const incomingSchema = z.strictObject({
  ...sourceFields,
  folder_id: z.literal(inboxId),
  file_id: driveId,
  folders: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(120)
        .regex(/^[^/\\\p{Cc}]+$/u),
    )
    .max(32),
  bytes: z
    .int()
    .positive()
    .max(5 * 1024 ** 4),
});

export function checkIncoming(owner: string, input: unknown) {
  return incomingMatches(owner, lookupSchema.parse(input).hashes);
}

export async function indexIncoming(owner: string, input: unknown) {
  const { file_id, filename, mime, bytes, sha256, folders } =
    incomingSchema.parse(input);
  const folder = folders.join(" / ") || "00-Incoming";
  const { asset, duplicate } = await recordReference(owner, {
    drive_file_id: file_id,
    filename,
    sha256,
    mime,
    bytes,
    collection: ("Drive / " + folder)
      .slice(0, 160)
      .replace(/[\uD800-\uDBFF]$/u, "")
      .trim(),
    width: null,
    height: null,
    duration: null,
    notes: "",
  });
  return { status: duplicate ? "duplicate" : "imported", id: asset.id };
}
