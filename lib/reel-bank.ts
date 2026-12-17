import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { supabaseAdmin } from "@/lib/supabase-server";

const bucket = "elz-reel-bank-private";
const types = {
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
} as const;
const slots = [
  "leg-press",
  "writing",
  "typing",
  "reading",
  "juice",
  "pushups",
  "walking",
] as const;
const limit = 100 * 1024 * 1024;
const week = z.iso.date().refine((v) => new Date(v).getUTCDay() === 1);
export const reelQuery = z.strictObject({ week });
export const reelUpload = z.strictObject({
  week,
  clip: z.enum(slots),
  size: z.number().int().positive().max(limit),
  type: z.enum(["video/mp4", "video/quicktime", "video/webm"]),
});

function storageUnavailable(): never {
  throw Error(
    "Private video storage unavailable. Check the bucket configuration and retry.",
  );
}

// First owner upload provisions storage. A read never creates a bucket.
export async function privateBucket(owner: string, provision: boolean) {
  if (!owner || owner !== process.env.WHATELZ_OWNER_USER_ID)
    throw Error("Owner access required.");
  const storage = supabaseAdmin.storage;
  let result = await storage.getBucket(bucket);
  if (
    result.error &&
    (result.error.status === 404 ||
      result.error.statusCode === "404" ||
      result.error.message === "Bucket not found")
  ) {
    if (!provision) return null;
    await storage.createBucket(bucket, {
      public: false,
      fileSizeLimit: limit,
      allowedMimeTypes: Object.keys(types),
    });
    // Validate after creation, including concurrent first uploads.
    result = await storage.getBucket(bucket);
  }
  const b = result.data;
  if (
    !b ||
    b.public !== false ||
    !b.file_size_limit ||
    b.file_size_limit > limit ||
    !b.allowed_mime_types?.length ||
    b.allowed_mime_types.some((t) => !Object.hasOwn(types, t))
  )
    storageUnavailable();
  return storage.from(bucket);
}

export async function signReelUpload(owner: string, input: unknown) {
  const { week, clip, type } = reelUpload.parse(input);
  const store = await privateBucket(owner, true);
  if (!store) storageUnavailable();
  const path = [owner, week, clip, randomUUID() + "." + types[type]].join("/");
  const { data, error } = await store.createSignedUploadUrl(path, {
    upsert: false,
  });
  if (error || !data?.signedUrl) storageUnavailable();
  return { url: data.signedUrl, path };
}

export async function listReelClips(owner: string, input: unknown) {
  const query = reelQuery.safeParse(input);
  if (!query.success)
    throw Error("Supply the Monday of the week as YYYY-MM-DD.");
  const { week } = query.data;
  const store = await privateBucket(owner, false);
  if (!store) return { week, clips: [] };
  const files = (
    await Promise.all(
      slots.map(async (clip) => {
        const folder = [owner, week, clip].join("/");
        const { data, error } = await store.list(folder, {
          limit: 1,
          sortBy: { column: "created_at", order: "desc" },
        });
        if (error) storageUnavailable();
        const file = data?.[0];
        if (!file) return null;
        if (!file.id || !/^[a-f0-9-]{36}\.(mp4|mov|webm)$/.test(file.name))
          storageUnavailable();
        return {
          clip,
          path: folder + "/" + file.name,
          size: file.metadata?.size,
          createdAt: file.created_at,
        };
      }),
    )
  ).filter((f) => f !== null);
  if (!files.length) return { week, clips: [] };
  const { data, error } = await store.createSignedUrls(
    files.map((f) => f.path),
    600,
  );
  if (error || !data) storageUnavailable();
  return {
    week,
    clips: files.map((f) => {
      const link = data.find((d) => d.path === f.path);
      if (!link?.signedUrl || link.error) storageUnavailable();
      return { ...f, url: link.signedUrl };
    }),
  };
}
