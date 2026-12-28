import "server-only";
import { randomUUID } from "node:crypto";
import { supabaseAdmin as db } from "@/lib/supabase-server";
import { privateBucket } from "@/lib/reel-bank";
import { accounts } from "@/lib/reels/model";
import { deliveryStatus, verifyDelivery } from "./delivery";
import { loadAssets, signAssets } from "./assets";
import { outputValid, type Post, type Command, type Asset } from "./model";

export class StudioError extends Error {}
function table(owner: string) {
  if (!owner || owner !== process.env.WHATELZ_OWNER_USER_ID)
    throw Error("Owner required");
  return db.from("studio_posts");
}
const changed =
  "A draft changed or is no longer available. Refresh and review it again.";
export async function listPosts(owner: string, offset = 0) {
  const { data, error } = await table(owner)
    .select("*")
    .eq("owner_id", owner)
    .order("created_at", { ascending: false })
    .order("sequence")
    .range(offset, offset + 99);
  if (error) throw Error("Queue unavailable");
  const status = Object.fromEntries(
    await Promise.all(
      accounts.map(async (account) => {
        const [ig, threads] = await Promise.all([
          deliveryStatus(owner, account, "photo"),
          deliveryStatus(owner, account, "threads"),
        ]);
        return [
          account,
          { reel: ig, photo: ig, story: ig, carousel: ig, threads },
        ];
      }),
    ),
  );
  return { posts: data, status };
}
function exact(owner: string, id: string, revision: string) {
  return table(owner)
    .select("*")
    .eq("owner_id", owner)
    .eq("id", id)
    .eq("revision", revision)
    .single();
}
const updated = () => ({
  revision: randomUUID(),
  updated_at: new Date().toISOString(),
});
async function approve(
  owner: string,
  items: Extract<Command, { action: "approve" }>["items"],
) {
  const { data, error } = await table(owner)
    .select("*")
    .eq("owner_id", owner)
    .eq("state", "draft")
    .in(
      "id",
      items.map((i) => i.id),
    );
  const rows = data as Post[] | null;
  if (
    error ||
    !rows ||
    rows.length !== items.length ||
    rows.some(
      (r) => !items.some((i) => i.id === r.id && i.revision === r.revision),
    )
  )
    throw new StudioError(changed);
  if (
    rows.some(
      (p) => !p.scheduled_at || Date.parse(p.scheduled_at) <= Date.now(),
    )
  )
    throw new StudioError("Choose a future time for every post.");
  const targets = new Map(
    rows.map((p) => [
      p.account + (p.format === "threads" ? "/threads" : "/instagram"),
      p,
    ]),
  );
  const checks = await Promise.all(
    [...targets.values()].map((p) =>
      verifyDelivery(owner, p.account, p.format),
    ),
  );
  const reason = checks.find(Boolean);
  if (reason) throw new StudioError(reason);
  const exports = [];
  for (const p of rows) {
    const assets = await loadAssets(owner, p.asset_ids);
    if (!outputValid(p.format, assets))
      throw new StudioError("Rebuild the media and review it again.");
    // Verify existence just before locking the reviewed snapshot. The provider receives a new URL at delivery.
    await signAssets(owner, assets, 60);
    let export_path = null;
    if (p.format === "reel") {
      const bucket = await privateBucket(owner, true);
      if (!bucket) throw new StudioError("Reel storage unavailable.");
      // Both target and media are immutable after draft creation. Reuse this
      // exact export after a slot conflict or a lost approval response.
      export_path = [owner, "exports", p.account, p.id + ".mp4"].join("/");
      const copy = await db.storage
        .from("studio-assets")
        .copy(assets[0].path, export_path, {
          destinationBucket: "elz-reel-bank-private",
        });
      if (copy.error) {
        const { data: object } = await bucket.info(export_path);
        if (
          !object?.id ||
          (object.size ?? object.metadata?.size) !== assets[0].bytes ||
          (object.contentType ?? object.metadata?.mimetype) !== "video/mp4"
        )
          throw new StudioError(
            "Cannot prepare the private Reel export. Check storage and try again.",
          );
      }
    }
    exports.push({ id: p.id, revision: p.revision, export_path });
  }
  const result = await db.rpc("approve_studio", {
    p_owner: owner,
    p_items: exports,
  });
  if (result.error)
    throw new StudioError(
      ["23505", "23P01"].includes(result.error.code)
        ? "That slot is taken. Space Reels at least an hour apart on each account."
        : changed,
    );
  return { ok: true };
}

export async function studioCommand(owner: string, input: Command) {
  const posts = table(owner);
  if (input.action === "media")
    return {
      assets: await signAssets(owner, await loadAssets(owner, input.ids)),
    };
  if (input.action === "approve") return approve(owner, input.items);
  if (input.action === "draft") {
    const ids = [
      ...new Set(input.items.flatMap((i) => [...i.asset_ids, ...i.source_ids])),
    ];
    if (ids.length > 40)
      throw new StudioError("Split this batch into smaller groups.");
    const byId = new Map((await loadAssets(owner, ids)).map((a) => [a.id, a]));
    const rows = input.items.map((item, sequence) => {
      if (
        !outputValid(
          item.format,
          item.asset_ids.map((id) => byId.get(id) as Asset),
        )
      )
        throw new StudioError(
          "Check the rendered media size, format and duration.",
        );
      return { ...item, owner_id: owner, batch_id: input.batch_id, sequence };
    });
    const result = await posts.insert(rows);
    if (result.error)
      throw new StudioError(
        result.error.code === "23505"
          ? "This batch is already saved. Refresh the queue."
          : "Could not save the batch. Check your drafts before retrying.",
      );
    return { ok: true };
  }
  const { data } = await exact(owner, input.id, input.revision);
  if (!data) throw new StudioError(changed);
  const row = data as Post;
  if (input.action === "cancel" && row.reel_job_id) {
    const { error } = await db.rpc("decide_reel_jobs", {
      p_owner: owner,
      p_account: row.account,
      p_ids: [row.reel_job_id],
      p_action: "cancel",
    });
    if (error) throw new StudioError(changed);
    return { ok: true };
  }
  if (
    input.action === "edit" &&
    ((row.format === "story" && (input.caption || input.shared)) ||
      (row.format === "threads" &&
        (!input.caption.trim() || input.caption.length > 500)))
  )
    throw new StudioError("Check the caption for this format.");
  const patch =
    input.action === "cancel"
      ? { state: "cancelled", shared: false }
      : {
          caption: input.caption,
          scheduled_at: input.scheduled_at,
          shared: input.shared,
        };
  const { error } = await posts
    .update({ ...patch, ...updated() })
    .eq("owner_id", owner)
    .eq("id", row.id)
    .eq("revision", row.revision)
    .in(
      "state",
      input.action === "cancel"
        ? ["draft", "scheduled", "preparing", "processing"]
        : ["draft"],
    )
    .select("id")
    .single();
  if (error) throw new StudioError(changed);
  return { ok: true };
}
