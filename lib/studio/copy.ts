import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { supabaseAdmin as db } from "@/lib/supabase-server";

const briefs = z.strictObject({ cursor: z.uuid().optional() });
const copy = z.strictObject({
  id: z.uuid(),
  revision: z.uuid(),
  caption: z.string().trim().min(1).max(2200),
});
const instagram = ["photo", "carousel", "reel"];
const formats = [...instagram, "threads"];
const pageSize = 10;

function posts(owner: string) {
  if (!owner || owner !== process.env.WHATELZ_OWNER_USER_ID)
    throw Error("Owner access required.");
  return db.from("studio_posts");
}

export async function listBriefs(owner: string, input: unknown) {
  const { cursor } = briefs.parse(input);
  const query = posts(owner)
    .select("id,revision,account,format,campaign,brief,caption,scheduled_at")
    .eq("owner_id", owner)
    .eq("state", "draft")
    .eq("shared", true)
    .in("format", formats)
    .order("id")
    .limit(pageSize + 1);
  if (cursor) query.gt("id", cursor);
  const { data, error } = await query;
  if (error || !data) throw Error("Shared briefs could not be loaded.");
  return {
    briefs: data.slice(0, pageSize),
    next_cursor: data.length > pageSize ? data[pageSize - 1].id : null,
  };
}

export async function writeCopy(owner: string, input: unknown) {
  const { id, revision, caption } = copy.parse(input);
  // Check sharing, length for the actual destination and the owner's revision
  // in the write itself. The caller never chooses a destination or time.
  const { data, error } = await posts(owner)
    .update({
      caption,
      shared: false,
      updated_at: new Date().toISOString(),
      revision: randomUUID(),
    })
    .eq("owner_id", owner)
    .eq("id", id)
    .eq("revision", revision)
    .eq("state", "draft")
    .eq("shared", true)
    .in("format", caption.length > 500 ? instagram : formats)
    .select("id")
    .maybeSingle();
  if (error || !data)
    throw Error(
      "Check the shared draft and revision. Threads allows up to 500 characters.",
    );
  return { id: data.id, state: "draft", shared: false };
}
