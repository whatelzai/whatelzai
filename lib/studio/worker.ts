import "server-only";
import { isOwnerUser } from "@/lib/admin-policy";
import { MetaError } from "@/lib/reels/meta";
import { live } from "@/lib/reels/queue";
import { supabaseAdmin as db } from "@/lib/supabase-server";
import { mediaForDelivery } from "./assets";
import { verifiedClient } from "./delivery";
import type { Post } from "./model";

const minute = 60_000;
const uncertain =
  "Check the account before retrying. Publication could not be confirmed.";
const columns =
  "id,owner_id,revision,account,format,caption,asset_ids,state,scheduled_at,approved_at,container_id,updated_at";
type Work = Pick<
  Post,
  | "id"
  | "owner_id"
  | "revision"
  | "account"
  | "format"
  | "caption"
  | "asset_ids"
  | "state"
  | "scheduled_at"
  | "container_id"
  | "updated_at"
> & { approved_at: string };
type Patch = {
  state:
    | "preparing"
    | "processing"
    | "publishing"
    | "published"
    | "review"
    | "failed";
  message?: string;
  container_id?: string;
  media_id?: string;
  published_at?: string;
};

// Compare the approval and row revision, not just the state. Neither an overlapping
// cron tick nor a cancellation can authorize a stale external write.
async function change(post: Work, patch: Patch): Promise<Work | null> {
  const query = db
    .from("studio_posts")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("owner_id", post.owner_id)
    .eq("id", post.id)
    .eq("revision", post.revision)
    .eq("account", post.account)
    .eq("format", post.format)
    .eq("state", post.state)
    .eq("approved_at", post.approved_at)
    .eq("updated_at", post.updated_at);
  if (post.container_id) query.eq("container_id", post.container_id);
  const { data, error } = await query.select(columns).maybeSingle();
  if (error) throw Error("Studio queue unavailable");
  return data;
}

export async function advancePost(post: Work, now: number, move = change) {
  const { owner_id, account, format, state, container_id } = post;
  if (!post.approved_at || !post.scheduled_at || format === "reel")
    return "ignored";
  const due = Date.parse(post.scheduled_at);
  if (state === "publishing" || state === "preparing") {
    if (now - Date.parse(post.updated_at) < 5 * minute) return "busy";
    const patch =
      state === "publishing"
        ? ({ state: "review", message: uncertain } as const)
        : ({
            state: "failed",
            message: "Preparation interrupted before publication.",
          } as const);
    return (await move(post, patch)) ? patch.state : "busy";
  }
  if (state !== "scheduled" && state !== "processing") return "ignored";
  if (!Number.isFinite(due) || now - due > 10 * minute) {
    await move(post, {
      state: "failed",
      message: "Missed the publishing window. Prepare a new draft.",
    });
    return "failed";
  }
  if (state === "scheduled") {
    if (now < due - 2 * minute) return "waiting";
    const claim = await move(post, { state: "preparing" });
    if (!claim) return "busy";
    try {
      const client = await verifiedClient(owner_id, account, format);
      const media =
        format === "threads"
          ? []
          : await mediaForDelivery(owner_id, post.asset_ids, post.id);
      if (media.length !== post.asset_ids.length)
        throw new MetaError("Missing or unexpected media.");
      const container = await client.create(post.caption, media);
      return (await move(claim, {
        state: "processing",
        container_id: container,
      }))
        ? "processing"
        : "busy";
    } catch (error) {
      const message =
        error instanceof MetaError
          ? error.message
          : "Preparation failed. Check the connection and media.";
      await move(claim, { state: "failed", message });
      return "failed";
    }
  }
  if (
    !container_id ||
    now < due ||
    (format === "threads" && now - Date.parse(post.updated_at) < 30_000)
  )
    return "waiting";

  let client, status;
  try {
    client = await verifiedClient(owner_id, account, format);
    status = await client.status(container_id);
  } catch {
    // Read-only preflight may retry on the next minute until the window closes.
    return "waiting";
  }
  if (status === "IN_PROGRESS") return "waiting";
  if (status !== "FINISHED") {
    const patch =
      status === "PUBLISHED"
        ? ({ state: "review", message: uncertain } as const)
        : ({
            state: "failed",
            message: "Meta rejected or expired the upload.",
          } as const);
    return (await move(post, patch)) ? patch.state : "busy";
  }
  const claim = await move(post, { state: "publishing" });
  if (!claim) return "busy";
  try {
    const media_id = await client.publish(container_id);
    return (await move(claim, {
      state: "published",
      media_id,
      published_at: new Date().toISOString(),
    }))
      ? "published"
      : "review";
  } catch {
    await move(claim, { state: "review", message: uncertain });
    return "review";
  }
}

export async function runStudioSchedule(now = Date.now()) {
  if (!live()) return [];
  const owner = process.env.WHATELZ_OWNER_USER_ID;
  if (!owner) throw Error("No owner");
  const user = await db
    .from("users")
    .select("id,role")
    .eq("id", owner)
    .single();
  if (user.error || !isOwnerUser(user.data)) throw Error("Owner unavailable");
  const { data, error } = await db
    .from("studio_posts")
    .select(columns)
    .eq("owner_id", owner)
    .neq("format", "reel")
    .not("approved_at", "is", null)
    .in("state", ["scheduled", "preparing", "processing", "publishing"])
    .lte("scheduled_at", new Date(now + 2 * minute).toISOString())
    .order("scheduled_at")
    .limit(8);
  if (error) throw Error("Studio queue unavailable");
  return Promise.all(
    data.map(async (row: Work) => {
      try {
        return {
          account: row.account,
          format: row.format,
          result: await advancePost(row, now),
        };
      } catch {
        return {
          account: row.account,
          format: row.format,
          result: "unavailable",
        };
      }
    }),
  );
}
