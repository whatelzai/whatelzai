import "server-only";
import { z } from "zod";
import { supabaseAdmin as db } from "@/lib/supabase-server";
import type { Asset } from "./model";

const bucket = "studio-assets";
const extensions = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
} as const;
const maxBytes = 100 * 1024 * 1024;
const fields =
  "id,owner_id,path,filename,mime,bytes,collection,notes,created_at,sha256,width,height,duration";

export const uploadSchema = z
  .strictObject({
    action: z.enum(["start", "finish"]),
    filename: z
      .string()
      .trim()
      .min(1)
      .max(255)
      .regex(/^[^/\\]+$/),
    mime: z.enum(Object.keys(extensions) as (keyof typeof extensions)[]),
    bytes: z.int().positive().max(maxBytes),
    collection: z.string().trim().min(1).max(160),
    notes: z.string().trim().max(2000),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    width: z.int().positive().max(65535),
    height: z.int().positive().max(65535),
    duration: z.number().positive().nullable(),
  })
  .refine((v) => v.mime.startsWith("video/") === (v.duration !== null));

type Upload = z.infer<typeof uploadSchema>;

function guard(owner: string) {
  if (!owner || owner !== process.env.WHATELZ_OWNER_USER_ID)
    throw Error("Owner access required.");
}

async function storage(owner: string) {
  guard(owner);
  const { data, error } = await db.storage.getBucket(bucket);
  if (
    error ||
    data?.public !== false ||
    !data.file_size_limit ||
    data.file_size_limit > maxBytes ||
    !data.allowed_mime_types?.length ||
    data.allowed_mime_types.some((mime) => !Object.hasOwn(extensions, mime))
  )
    throw Error("Private storage unavailable.");
  return db.storage.from(bucket);
}

async function findUpload(
  owner: string,
  sha256: string,
): Promise<Asset | null> {
  const { data, error } = await db
    .from("studio_assets")
    .select(fields)
    .eq("owner_id", owner)
    .eq("sha256", sha256)
    .maybeSingle();
  if (error) throw Error("Asset lookup failed.");
  return data;
}

// Never accept a path, object URL or owner ID from a browser. The hash is an
// owner-local deduplication hint, not an authorization credential.
export async function changeUpload(owner: string, input: Upload) {
  guard(owner);
  const { action, ...file } = uploadSchema.parse(input);
  const path = owner + "/" + file.sha256 + "." + extensions[file.mime];
  const previous = await findUpload(owner, file.sha256);
  if (previous) return { asset: (await signAssets(owner, [previous]))[0] };

  const store = await storage(owner);
  if (action === "start") {
    const result = await store.createSignedUploadUrl(path, { upsert: false });
    if (result.data?.signedUrl) return { url: result.data.signedUrl };
    // A previous PUT may have succeeded even if registration was interrupted.
  }

  const { asset } = await register(owner, store, path, file);
  return { asset: (await signAssets(owner, [asset]))[0] };
}

async function register(
  owner: string,
  store: Awaited<ReturnType<typeof storage>>,
  path: string,
  file: Omit<Upload, "action">,
) {
  const { data: object, error } = await store.info(path);
  if (
    error ||
    !object?.id ||
    (object.size ?? object.metadata?.size) !== file.bytes ||
    (object.contentType ?? object.metadata?.mimetype) !== file.mime
  )
    throw Error("Uploaded file is missing or inconsistent.");

  const created = await db
    .from("studio_assets")
    .insert({ ...file, path, owner_id: owner })
    .select(fields)
    .single();
  // Two selections of the same file may finish concurrently.
  const asset =
    created.error?.code === "23505"
      ? await findUpload(owner, file.sha256)
      : created.data;
  if (!asset) throw Error("Asset registration failed.");
  return { asset, duplicate: !!created.error };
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

// Validate the account and bucket before requesting any private Drive bytes.
// Never return storage paths, preview URLs or credentials to the connector.
export async function importAsset(
  owner: string,
  hash: string,
  read: () => Promise<{ file: Omit<Upload, "action">; bytes: Buffer }>,
) {
  const store = await storage(owner);
  const previous = await findUpload(owner, hash);
  if (previous) return { status: "duplicate", id: previous.id };
  const { file: metadata, bytes } = await read();
  const { action, ...file } = uploadSchema.parse({
    ...metadata,
    action: "finish",
  });
  if (
    action !== "finish" ||
    file.sha256 !== hash ||
    bytes.length !== file.bytes
  )
    throw Error("Import mismatch.");
  const path = owner + "/" + hash + "." + extensions[file.mime];
  const { error } = await store.upload(path, bytes, {
    contentType: file.mime,
    upsert: false,
  });
  // A duplicate object can also be the result of a previous interrupted upload.
  if (
    error &&
    !("statusCode" in error && String(error.statusCode) === "409") &&
    !("error" in error && error.error === "Duplicate")
  )
    throw Error("Private upload failed.");
  const { asset, duplicate } = await register(owner, store, path, file);
  return { status: duplicate ? "duplicate" : "imported", id: asset.id };
}

export async function loadAssets(
  owner: string,
  ids: string[],
): Promise<Asset[]> {
  guard(owner);
  const unique = [...new Set(ids)];
  const rows = new Map<string, Asset>();
  // A batch can reference hundreds of originals and outputs. Keep PostgREST
  // URLs short enough for the gateway, including query and column names.
  for (let i = 0; i < unique.length; i += 100) {
    const { data, error } = await db
      .from("studio_assets")
      .select(fields)
      .eq("owner_id", owner)
      .in("id", unique.slice(i, i + 100));
    if (error) throw Error("Could not load assets.");
    for (const item of data) rows.set(item.id, item);
  }
  // SQL IN does not preserve carousel order.
  return ids.map((id) => {
    const asset = rows.get(id);
    if (!asset || asset.owner_id !== owner || !validPath(owner, asset))
      throw Error("Missing asset.");
    return asset;
  });
}

function validPath(owner: string, asset: Asset) {
  const mime = asset.mime as keyof typeof extensions;
  return (
    Object.hasOwn(extensions, mime) &&
    !!asset.sha256 &&
    /^[0-9a-f]{64}$/.test(asset.sha256) &&
    asset.path === owner + "/" + asset.sha256 + "." + extensions[mime]
  );
}

export async function signAssets(
  owner: string,
  assets: Asset[],
  seconds = 1800,
  allowMissingPreview = false,
): Promise<Asset[]> {
  guard(owner);
  if (!assets.length) return [];
  if (assets.some((a) => a.owner_id !== owner || !validPath(owner, a)))
    throw Error("Invalid storage path.");
  const store = await storage(owner);
  const { data, error } = await store.createSignedUrls(
    assets.map((a) => a.path),
    seconds,
  );
  if (error || !data) throw Error("Could not sign previews.");
  const urls = new Map(
    data.filter((v) => !v.error).map((v) => [v.path, v.signedUrl]),
  );
  return assets.map((a) => {
    const url = urls.get(a.path) ?? undefined;
    if (!url && !allowMissingPreview) throw Error("Missing media.");
    return { ...a, url };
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
  if (error) throw Error("Could not load library.");
  // Keep the library browsable if a single preview is missing. Approval
  // and delivery require every URL in the selected set to succeed.
  return signAssets(owner, data, 1800, true);
}

export async function mediaForDelivery(
  owner: string,
  ids: string[],
): Promise<Array<{ url: string; mime: string }>> {
  const files = await signAssets(owner, await loadAssets(owner, ids), 600);
  return files.map(({ url, mime }) => {
    if (!url) throw Error("Missing media.");
    return { url, mime };
  });
}
