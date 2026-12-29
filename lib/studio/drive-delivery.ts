import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { supabaseAdmin as db } from "@/lib/supabase-server";
import { readDriveMedia, verifyDriveMedia } from "./drive";
import type { Asset, ReelAccount } from "./model";

const origin = "https://admin.whatelz.ai";
const ttl = 600;
const active = ["preparing", "processing"];

function unavailable(): never {
  throw Error("Studio Drive delivery unavailable.");
}

export function driveDeliveryConfigured() {
  const env = process.env;
  return !!(
    env.STUDIO_DRIVE_CLIENT_ID?.trim() &&
    env.STUDIO_DRIVE_CLIENT_SECRET?.trim() &&
    env.STUDIO_DRIVE_REFRESH_TOKEN?.trim() &&
    (env.STUDIO_DRIVE_DELIVERY_SECRET?.trim().length ?? 0) >= 32
  );
}

function requireOwner(owner: string) {
  if (!owner || owner !== process.env.WHATELZ_OWNER_USER_ID) unavailable();
}

function assertEnabled() {
  if (
    process.env.VERCEL_ENV !== "production" ||
    process.env.REEL_PUBLISH_ENABLED !== "true" ||
    !driveDeliveryConfigured()
  )
    unavailable();
}

// The scheduled worker has no browser cookie. Its separate read grant must
// come from the same Google application as the owner's private exports.
async function accessToken() {
  assertEnabled();
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: process.env.STUDIO_DRIVE_CLIENT_ID!,
      client_secret: process.env.STUDIO_DRIVE_CLIENT_SECRET!,
      refresh_token: process.env.STUDIO_DRIVE_REFRESH_TOKEN!,
    }),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) unavailable();
  const body = await response.json();
  if (typeof body?.access_token !== "string" || !body.access_token)
    unavailable();
  return body.access_token as string;
}

function driveFile(owner: string, asset: Asset) {
  if (
    asset.owner_id !== owner ||
    !asset.drive_file_id ||
    !/^[a-zA-Z0-9_-]{1,256}$/.test(asset.drive_file_id) ||
    !asset.sha256 ||
    !/^[a-f0-9]{64}$/.test(asset.sha256) ||
    !["video/mp4", "image/jpeg"].includes(asset.mime) ||
    !Number.isSafeInteger(asset.bytes) ||
    asset.bytes <= 0
  )
    unavailable();
  return {
    file_id: asset.drive_file_id,
    sha256: asset.sha256,
    mime: asset.mime,
    bytes: asset.bytes,
  };
}

export async function verifyDriveDelivery(owner: string, assets: Asset[]) {
  requireOwner(owner);
  const files = assets.map((asset) => driveFile(owner, asset));
  const token = await accessToken();
  for (let i = 0; i < files.length; i += 4) {
    await Promise.all(
      files.slice(i, i + 4).map((file) => verifyDriveMedia(token, file)),
    );
  }
}

function signature(
  owner: string,
  asset: string,
  post: string,
  expires: number,
) {
  return createHmac("sha256", process.env.STUDIO_DRIVE_DELIVERY_SECRET!)
    .update(JSON.stringify(["studio-delivery-v1", owner, asset, post, expires]))
    .digest("base64url");
}

// The post and asset are immutable once approved. Check the live approval on
// every request so cancellation invalidates an already issued link.
async function authorizedAsset(owner: string, id: string, postId: string) {
  const { data: post, error } = await db
    .from("studio_posts")
    .select("account,format,asset_ids,reel_job_id")
    .eq("owner_id", owner)
    .eq("id", postId)
    .not("approved_at", "is", null)
    .in("state", active)
    .single();
  if (
    error ||
    !post ||
    post.format === "threads" ||
    !post.asset_ids.includes(id)
  )
    unavailable();
  if (post.format === "reel") {
    if (!post.reel_job_id || post.asset_ids.length !== 1) unavailable();
    const job = await db
      .from("reel_jobs")
      .select("id")
      .eq("id", post.reel_job_id)
      .eq("account", post.account)
      .eq("owner_id", owner)
      .eq("path", [owner, "exports", post.account, postId + ".mp4"].join("/"))
      .eq("original_audio", true)
      .not("approved_at", "is", null)
      .in("state", active)
      .single();
    if (job.error || !job.data) unavailable();
  }
  const asset = await db
    .from("studio_assets")
    .select("id,owner_id,drive_file_id,sha256,mime,bytes")
    .eq("owner_id", owner)
    .eq("id", id)
    .single();
  if (asset.error || !asset.data) unavailable();
  return asset.data as Asset;
}

function sign(owner: string, asset: Asset, postId: string) {
  assertEnabled();
  driveFile(owner, asset);
  const expires = Math.floor(Date.now() / 1000) + ttl;
  const url = new URL("/api/studio/delivery/" + asset.id, origin);
  url.searchParams.set("post", postId);
  url.searchParams.set("exp", String(expires));
  url.searchParams.set("sig", signature(owner, asset.id, postId, expires));
  return url.toString();
}

export async function driveDeliveryUrl(
  owner: string,
  asset: Asset,
  postId: string,
) {
  requireOwner(owner);
  const current = await authorizedAsset(owner, asset.id, postId);
  if (
    current.drive_file_id !== asset.drive_file_id ||
    current.sha256 !== asset.sha256 ||
    current.mime !== asset.mime ||
    current.bytes !== asset.bytes
  )
    unavailable();
  return sign(owner, current, postId);
}

// Only a confirmed non-Studio job can fall through to the legacy Reel bank.
export async function studioReelUrl(
  owner: string,
  account: ReelAccount,
  path: string,
  previewJobId?: string,
) {
  requireOwner(owner);
  const postId = path.split("/").at(-1)?.slice(0, -4);
  if (
    !postId ||
    path !== [owner, "exports", account, postId + ".mp4"].join("/")
  )
    unavailable();
  const { data: job, error } = await db
    .from("reel_jobs")
    .select("id,original_audio,approved_at")
    .eq("owner_id", owner)
    .eq("account", account)
    .eq("path", path)
    .single();
  if (error || !job || (previewJobId && job.id !== previewJobId)) unavailable();
  const link = await db
    .from("studio_posts")
    .select("asset_ids,approved_at,reel_job_id,format")
    .eq("owner_id", owner)
    .eq("account", account)
    .eq("id", postId)
    .maybeSingle();
  if (link.error) unavailable();
  if (!link.data && job.original_audio === false) return null;
  if (
    !job.original_audio ||
    !job.approved_at ||
    !link.data?.approved_at ||
    link.data.format !== "reel" ||
    link.data.reel_job_id !== job.id ||
    link.data.asset_ids?.length !== 1
  )
    unavailable();
  const id = link.data.asset_ids[0];
  if (previewJobId) return "/api/studio/media/" + id;
  return sign(owner, await authorizedAsset(owner, id, postId), postId);
}

export async function serveDriveDelivery(req: Request, id: string) {
  const url = new URL(req.url);
  const owner = process.env.WHATELZ_OWNER_USER_ID;
  const post = url.searchParams.get("post");
  const exp = Number(url.searchParams.get("exp"));
  const sig = url.searchParams.get("sig");
  const now = Math.floor(Date.now() / 1000);
  assertEnabled();
  if (
    !owner ||
    url.origin !== origin ||
    !z.uuid().safeParse(id).success ||
    !post ||
    !z.uuid().safeParse(post).success ||
    !Number.isSafeInteger(exp) ||
    exp <= now ||
    exp > now + ttl ||
    !sig ||
    !/^[a-zA-Z0-9_-]{43}$/.test(sig) ||
    !timingSafeEqual(
      Buffer.from(sig),
      Buffer.from(signature(owner, id, post, exp)),
    )
  )
    unavailable();
  const file = driveFile(owner, await authorizedAsset(owner, id, post));
  return readDriveMedia(await accessToken(), file, req.headers.get("range"));
}
