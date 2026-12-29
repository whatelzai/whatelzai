import "server-only";
import { z } from "zod";
import { supabaseAdmin as db } from "@/lib/supabase-server";
import { beginDriveUpload, finishDriveUpload, driveVideoInfo } from "./drive";
import { studioDriveToken } from "./session";
import { driveDeliveryUrl } from "./drive-delivery";
import type { Asset } from "./model";

const extensions = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
} as const;
const fields =
  "id,owner_id,path,drive_file_id,filename,mime,bytes,collection,notes,created_at,sha256,width,height,duration";

export const driveId = z.string().regex(/^[a-zA-Z0-9_-]{1,256}$/);
export const sourceFields = {
  filename: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .regex(/^[^/\\\p{Cc}]+$/u),
  mime: z.enum(Object.keys(extensions) as (keyof typeof extensions)[]),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
};
export const uploadSchema = z
  .strictObject({
    ...sourceFields,
    action: z.enum(["start", "finish"]),
    file_id: driveId.optional(),
    bytes: z
      .int()
      .positive()
      .max(100 * 1024 * 1024),
    collection: z.string().trim().min(1).max(160),
    notes: z.string().trim().max(2000),
    width: z.int().positive().max(65535),
    height: z.int().positive().max(65535),
    duration: z.number().positive().nullable(),
  })
  .refine(
    (v) =>
      v.mime.startsWith("video/") === (v.duration !== null) &&
      (v.action === "finish") === !!v.file_id,
  );

type Upload = z.infer<typeof uploadSchema>;
type Reference = Omit<Upload, "action" | "file_id" | "width" | "height"> & {
  drive_file_id: string;
  width: number | null;
  height: number | null;
};

function guard(owner: string) {
  if (!owner || owner !== process.env.WHATELZ_OWNER_USER_ID)
    throw Error("Owner access required.");
}
function preview(asset: Asset): Asset {
  return {
    ...asset,
    url: asset.drive_file_id ? "/api/studio/media/" + asset.id : undefined,
  };
}
async function find(owner: string, sha256: string): Promise<Asset | null> {
  guard(owner);
  const { data, error } = await db
    .from("studio_assets")
    .select(fields)
    .eq("owner_id", owner)
    .eq("sha256", sha256)
    .maybeSingle();
  if (error) throw Error("Asset lookup failed.");
  return data;
}

// Only ordinary file metadata reaches Postgres. No binary storage client,
// resumable URL, signed link, Drive token or thumbnail is used by this write.
export async function recordReference(owner: string, file: Reference) {
  guard(owner);
  const path = owner + "/" + file.sha256 + "." + extensions[file.mime];
  const row = await db
    .from("studio_assets")
    .insert({ ...file, path, owner_id: owner })
    .select(fields)
    .single();
  const duplicate = row.error?.code === "23505";
  const asset: Asset | null = duplicate
    ? await find(owner, file.sha256)
    : row.data;
  if (!asset) throw Error("Cannot register this Drive file.");
  return { duplicate, asset: preview(asset) };
}

export async function changeUpload(owner: string, input: Upload) {
  guard(owner);
  const { action, file_id, ...file } = uploadSchema.parse(input);
  const token = await studioDriveToken(owner);
  if (!token) throw Error("Drive connection required.");
  const existing = await find(owner, file.sha256);
  if (existing) return { asset: preview(existing) };
  if (action === "start") return beginDriveUpload(token, file);
  if (!file_id) throw Error("No Drive file.");
  await finishDriveUpload(token, { ...file, file_id });
  const { asset } = await recordReference(owner, {
    ...file,
    drive_file_id: file_id,
  });
  return { asset };
}

export async function incomingMatches(owner: string, hashes: string[]) {
  guard(owner);
  const { data, error } = await db
    .from("studio_assets")
    .select("sha256")
    .eq("owner_id", owner)
    .in("sha256", hashes);
  if (error || !data) throw Error("Cannot check the Studio library.");
  return { existing: data.map((row) => row.sha256 as string) };
}

export function driveRef(asset: Asset) {
  if (!asset.drive_file_id || !asset.sha256) throw Error("Drive file missing.");
  return {
    file_id: driveId.parse(asset.drive_file_id),
    sha256: asset.sha256,
    mime: asset.mime,
    bytes: asset.bytes,
  };
}

export async function loadAssets(
  owner: string,
  ids: string[],
  hydrate = false,
): Promise<Asset[]> {
  guard(owner);
  const unique = [...new Set(ids)];
  const rows = new Map<string, Asset>();
  for (let i = 0; i < unique.length; i += 100) {
    const { data, error } = await db
      .from("studio_assets")
      .select(fields)
      .eq("owner_id", owner)
      .in("id", unique.slice(i, i + 100));
    if (error || !data) throw Error("Could not load assets.");
    for (const asset of data) {
      const mime = asset.mime as keyof typeof extensions;
      if (
        asset.owner_id !== owner ||
        !Object.hasOwn(extensions, mime) ||
        !sourceFields.sha256.safeParse(asset.sha256).success ||
        asset.path !== owner + "/" + asset.sha256 + "." + extensions[mime] ||
        !driveId.safeParse(asset.drive_file_id).success
      )
        throw Error("Invalid Drive reference.");
      rows.set(asset.id, preview(asset));
    }
  }
  if (hydrate) {
    const pending = [...rows.values()].filter(
      (a) => a.mime.startsWith("video/") && !a.duration,
    );
    const token = pending.length ? await studioDriveToken(owner) : null;
    if (token)
      for (const asset of pending) {
        const info = await driveVideoInfo(token, driveRef(asset));
        if (!info) continue;
        const { width, height, duration } = info;
        const { error } = await db
          .from("studio_assets")
          .update({ width, height, duration })
          .eq("owner_id", owner)
          .eq("id", asset.id)
          .is("width", null);
        if (error) throw Error("Cannot read video dimensions.");
        Object.assign(asset, info);
      }
  }
  return ids.map((id) => {
    const asset = rows.get(id);
    if (!asset) throw Error("Missing asset.");
    return asset;
  });
}

export async function listAssets(owner: string, offset = 0): Promise<Asset[]> {
  guard(owner);
  const { data, error } = await db
    .from("studio_assets")
    .select(fields)
    .eq("owner_id", owner)
    .order("created_at", { ascending: false })
    .order("id")
    .range(offset, offset + 99);
  if (error || !data) throw Error("Could not load library.");
  return data.map(preview);
}

export async function mediaForDelivery(
  owner: string,
  ids: string[],
  postId: string,
) {
  const assets = await loadAssets(owner, ids);
  return Promise.all(
    assets.map(async (asset) => ({
      url: await driveDeliveryUrl(owner, asset, postId),
      mime: asset.mime,
    })),
  );
}
