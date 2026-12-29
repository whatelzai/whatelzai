import "server-only";
import { randomUUID } from "node:crypto";
import { privateBucket } from "@/lib/reel-bank";
import { studioReelUrl } from "@/lib/studio/drive-delivery";
import { supabaseAdmin as db } from "@/lib/supabase-server";
import { clientFor, connectionStatus, disconnect } from "./connections";
import { MetaError, chooseTrack } from "./meta";
import {
  exportPath,
  reelMode,
  validSlots,
  type ReelAccount,
  type ScheduleRequest,
  type Job,
} from "./model";

export class QueueError extends Error {}
export const live = () =>
  process.env.VERCEL_ENV === "production" &&
  process.env.REEL_PUBLISH_ENABLED === "true";
const columns =
  "id,account,followers,mode,filename,caption,scheduledAt:scheduled_at,volume,state,title,artist,message,mediaId:media_id";
function scoped(owner: string, account: ReelAccount) {
  if (!owner || owner !== process.env.WHATELZ_OWNER_USER_ID)
    throw Error("Owner required");
  return db
    .from("reel_jobs")
    .select(columns)
    .eq("owner_id", owner)
    .eq("account", account);
}

export async function readExport(
  owner: string,
  account: ReelAccount,
  path: string,
  previewJobId?: string,
) {
  if (!exportPath(owner, account, path))
    throw new QueueError("Choose an export for this account.");
  const drive = await studioReelUrl(owner, account, path, previewJobId);
  if (drive) return drive;
  const store = await privateBucket(owner, false);
  if (!store) throw new QueueError("Private export storage unavailable.");
  const link = await store.createSignedUrl(path, 600);
  if (link.error || !link.data?.signedUrl)
    throw new QueueError("Could not open this export.");
  return link.data.signedUrl;
}

export async function listJobs(
  owner: string,
  account: ReelAccount,
  preview?: string,
) {
  if (preview) {
    const { data, error } = await db
      .from("reel_jobs")
      .select("path")
      .eq("owner_id", owner)
      .eq("account", account)
      .eq("id", preview)
      .single();
    if (error || !data) throw new QueueError("Export not found.");
    return { url: await readExport(owner, account, data.path, preview) };
  }
  const [active, history] = await Promise.all([
    scoped(owner, account)
      .in("state", [
        "draft",
        "scheduled",
        "preparing",
        "processing",
        "publishing",
        "review",
      ])
      .order("scheduled_at")
      .limit(1000),
    scoped(owner, account)
      .in("state", ["cancelled", "published", "failed"])
      .order("updated_at", { ascending: false })
      .limit(168),
  ]);
  if (active.error || history.error) throw Error("Queue unavailable");
  const jobs: Job[] = [...active.data, ...history.data] as Job[];
  return { ...(await connectionStatus(owner, account)), enabled: live(), jobs };
}

export async function changeQueue(owner: string, input: ScheduleRequest) {
  if (!owner || owner !== process.env.WHATELZ_OWNER_USER_ID)
    throw Error("Owner required");
  const { account } = input;
  if (input.action === "disconnect") {
    await disconnect(owner, account);
    return { ok: true };
  }
  if (input.action === "check") {
    const client = await clientFor(owner, account);
    if (!client) throw new QueueError("Connect this Instagram account first.");
    const followers = await client.verify();
    // Still show the audience if the music library has no eligible songs.
    const tracks = await client.trending();
    return {
      followers,
      mode: reelMode(followers),
      tracks: tracks.filter((t) => t.durationMs >= 20000).slice(0, 10),
    };
  }
  if (input.action === "upload") {
    const store = await privateBucket(owner, true);
    if (!store) throw Error("Storage unavailable");
    const path = [owner, "exports", account, randomUUID() + ".mp4"].join("/");
    const { data, error } = await store.createSignedUploadUrl(path, {
      upsert: false,
    });
    if (error || !data?.signedUrl) throw Error("Cannot start upload");
    return { path, url: data.signedUrl };
  }
  if (input.action === "draft") {
    if (!validSlots(input.items, Date.now()))
      throw new QueueError("Choose future times at least one hour apart.");
    const rows = input.items.map(({ scheduledAt, path, ...item }) => {
      if (!exportPath(owner, account, path))
        throw new QueueError("Choose exports for this account only.");
      return {
        ...item,
        owner_id: owner,
        account,
        path,
        scheduled_at: scheduledAt,
      };
    });
    const store = await privateBucket(owner, false);
    if (!store) throw Error("Storage unavailable");
    // Check the whole batch in one request. Never store the temporary URLs.
    const { data, error } = await store.createSignedUrls(
      rows.map((r) => r.path),
      60,
    );
    const uploaded = new Set(
      data?.filter((x) => x.signedUrl && !x.error).map((x) => x.path),
    );
    if (error || !rows.every((r) => uploaded.has(r.path)))
      throw new QueueError("Some uploads are missing. Retry incomplete files.");
    const result = await db.from("reel_jobs").insert(rows);
    if (result.error?.code === "23505")
      throw new QueueError(
        "This upload is already in the queue. Refresh to check it.",
      );
    if (result.error) throw Error("Insert failed");
    return { ok: true };
  }
  if (input.action === "approve") {
    if (!live())
      throw new QueueError(
        "Publishing is disabled or the account is not configured.",
      );
    const client = await clientFor(owner, account);
    if (!client) throw new QueueError("Connect this Instagram account first.");
    await client.verify();
    await client.checkQuota();
    chooseTrack(await client.trending(), []);
  }
  const { error } = await db.rpc("decide_reel_jobs", {
    p_owner: owner,
    p_account: account,
    p_action: input.action,
    p_ids: input.ids,
  });
  if (error?.code === "23P01")
    throw new QueueError(
      "Keep at least one hour between scheduled Reels on the same account.",
    );
  if (error?.code === "P0001")
    throw new QueueError(
      "A time or status changed. Refresh and select future drafts to approve.",
    );
  if (error) throw Error("Queue change failed");
  return { ok: true };
}

export function scheduleError(error: unknown) {
  if (error instanceof QueueError || error instanceof MetaError)
    return { error: error.message };
  return { error: "Reel queue unavailable. Refresh before retrying." };
}
