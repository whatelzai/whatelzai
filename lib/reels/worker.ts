import "server-only";
import { isOwnerUser } from "@/lib/admin-policy";
import { supabaseAdmin as db } from "@/lib/supabase-server";
import { accounts, reelMode, type Job, type ReelAccount } from "./model";
import { clientFor } from "./connections";
import { type metaClient, chooseTrack } from "./meta";
import { live, readExport, scheduleError } from "./queue";

const minute = 60_000;
const iso = (ms: number) => new Date(ms).toISOString();
type Work = Pick<
  Job,
  "id" | "account" | "state" | "volume" | "caption" | "followers"
> & {
  scheduled_at: string;
  updated_at: string;
  container_id: string | null;
  path: string;
  original_audio?: boolean;
};
type Change = {
  state: Job["state"];
  message?: string;
  followers?: number | null;
  container_id?: string | null;
  media_id?: string;
  audio_id?: string | null;
  title?: string | null;
  artist?: string | null;
};

// Every external write requires a successful database compare-and-set first.
// An interrupted publishing attempt is never replayed, even after a timeout.
function store(owner: string, account: ReelAccount) {
  return {
    async next(now: number): Promise<Work | null> {
      const stale = await db
        .from("reel_jobs")
        .update({
          state: "failed",
          updated_at: iso(now),
          message: "Missed the publishing window. Prepare a new draft.",
        })
        .eq("owner_id", owner)
        .eq("account", account)
        .in("state", ["scheduled", "preparing", "processing"])
        .lt("scheduled_at", iso(now - 10 * minute));
      if (stale.error) throw Error("Queue cleanup failed");
      const { data, error } = await db
        .from("reel_jobs")
        .select(
          "id,account,state,volume,caption,followers,scheduled_at,updated_at,container_id,path,original_audio",
        )
        .eq("owner_id", owner)
        .eq("account", account)
        .not("approved_at", "is", null)
        .in("state", ["scheduled", "preparing", "processing", "publishing"])
        .lte("scheduled_at", iso(now + 2 * minute))
        .order("scheduled_at")
        .limit(1)
        .maybeSingle();
      if (error) throw Error("Queue read failed");
      return data;
    },
    async recent(): Promise<string[]> {
      const { data, error } = await db
        .from("reel_jobs")
        .select("audio_id")
        .eq("owner_id", owner)
        .eq("account", account)
        .eq("state", "published")
        .order("scheduled_at", { ascending: false })
        .limit(12);
      if (error) throw Error("Music history unavailable");
      return data.map((row) => row.audio_id);
    },
    async move(
      id: string,
      from: Job["state"],
      patch: Change,
      container?: string,
    ) {
      const query = db
        .from("reel_jobs")
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq("owner_id", owner)
        .eq("account", account)
        .eq("id", id)
        .eq("state", from);
      if (container) query.eq("container_id", container);
      const { data, error } = await query
        .not("approved_at", "is", null)
        .select("id")
        .maybeSingle();
      if (error) throw Error("Queue state unavailable");
      return !!data;
    },
    url: (path: string) => readExport(owner, account, path),
  };
}

const uncertain =
  "Check Instagram before taking any action. Publication could not be confirmed.";
export async function advance(
  queue: ReturnType<typeof store>,
  client: Omit<ReturnType<typeof metaClient>, "createPost">,
  now: number,
) {
  const row = await queue.next(now);
  if (!row) return "idle";
  const { id, state, container_id: container } = row;
  if (state === "preparing" || state === "publishing") {
    // Give the invocation holding this claim time to finish.
    if (now - Date.parse(row.updated_at) < 5 * minute) return "busy";
    const publishing = state === "publishing";
    await queue.move(id, state, {
      state: publishing ? "review" : "failed",
      message: publishing
        ? uncertain
        : "Preparation interrupted. No publish attempt.",
    });
    return "interrupted";
  }
  const due = Date.parse(row.scheduled_at);
  if (state === "scheduled") {
    if (!(await queue.move(id, "scheduled", { state: "preparing" })))
      return "busy";
    try {
      const followers = await client.verify();
      await client.checkQuota();
      const track = row.original_audio
        ? { id: "original", title: null, artist: null }
        : chooseTrack(await client.trending(), await queue.recent());
      const videoUrl = await queue.url(row.path);
      const containerId = await client.create({
        videoUrl,
        caption: row.caption,
        audioId: track.id,
        volume: row.volume,
      });
      const saved = await queue.move(id, "preparing", {
        state: "processing",
        followers,
        container_id: containerId,
        audio_id: track.id,
        title: track.title,
        artist: track.artist,
      });
      return saved ? "processing" : "cancelled";
    } catch (error) {
      await queue.move(id, "preparing", {
        state: "failed",
        message: scheduleError(error).error,
      });
      return "failed";
    }
  }
  if (state !== "processing" || !container || now < due) return "waiting";
  let status, followers;
  try {
    followers = await client.verify();
    reelMode(followers);
    status = await client.status(container);
  } catch {
    // Read-only status checks can retry on the next tick within the window.
    return "waiting";
  }
  if (status === "IN_PROGRESS") return "waiting";
  if (status !== "FINISHED") {
    const published = status === "PUBLISHED";
    await queue.move(
      id,
      state,
      {
        state: published ? "review" : "failed",
        message: published
          ? uncertain
          : "Instagram rejected or expired this Reel.",
      },
      container,
    );
    return published ? "review" : "failed";
  }
  // Meta fixes the audience at creation. Discard a stale, unpublished
  // container if the live account crossed the threshold during processing.
  if (
    row.followers === null ||
    reelMode(followers) !== reelMode(row.followers)
  ) {
    const reset = await queue.move(
      id,
      state,
      {
        state: "scheduled",
        followers: null,
        container_id: null,
        audio_id: null,
        title: null,
        artist: null,
      },
      container,
    );
    return reset ? "rescheduled" : "busy";
  }
  if (
    !(await queue.move(
      id,
      "processing",
      { state: "publishing", followers },
      container,
    ))
  )
    return "busy";
  try {
    const media_id = await client.publish(container);
    if (!(await queue.move(id, "publishing", { state: "published", media_id })))
      return "review";
    return "published";
  } catch {
    await queue.move(id, "publishing", { state: "review", message: uncertain });
    return "review";
  }
}

export async function runSchedule(now = Date.now()) {
  if (!live()) return { enabled: false };
  const owner = process.env.WHATELZ_OWNER_USER_ID;
  if (!owner) throw Error("No owner");
  const { data, error } = await db
    .from("users")
    .select("id,role")
    .eq("id", owner)
    .single();
  if (error || !isOwnerUser(data)) throw Error("Owner unavailable");
  return Promise.all(
    accounts.map(async (account) => {
      try {
        const client = await clientFor(owner, account);
        if (!client) return { account, result: "disabled" };
        return {
          account,
          result: await advance(store(owner, account), client, now),
        };
      } catch {
        return { account, result: "unavailable" };
      }
    }),
  );
}
