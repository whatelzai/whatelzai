import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { supabaseAdmin as db } from "./supabase-server";
import { reportInput, reportSource } from "./nm-mcp";

const prefix = "nm-report-";
const fields = "id,title,created_at,updated_at";

export async function writeReport(input: unknown) {
  const { idempotency_key, title, body_markdown } = reportInput.parse(input);
  // dashboard_cards.key is UNIQUE. Insert first so concurrent retries cannot
  // create duplicates or overwrite an earlier version.
  const key =
    prefix +
    (idempotency_key
      ? "v1-" + createHash("sha256").update(idempotency_key).digest("hex")
      : randomUUID());
  const { data, error } = await db
    .from("dashboard_cards")
    .insert({ key, source: reportSource, title, body_markdown })
    .select(fields)
    .single();
  if (!error) return data;
  if (error.code !== "23505" || !idempotency_key)
    throw Error("Report could not be saved.");

  const existing = await db
    .from("dashboard_cards")
    .select("id,title,created_at,updated_at,body_markdown")
    .eq("source", reportSource)
    .eq("key", key)
    .single();
  if (existing.error || !existing.data)
    throw Error("Report could not be verified.");
  if (
    existing.data.title !== title ||
    existing.data.body_markdown !== body_markdown
  )
    throw Error(
      "This idempotency key was already used for a different report.",
    );
  const { id, created_at, updated_at } = existing.data;
  return { id, title, created_at, updated_at };
}

// Keep the database's microsecond precision for rows written within the same ms.
// Only interpolate validated timestamps and UUIDs in the PostgREST expression.
export const reportListInput = z.strictObject({
  limit: z.number().int().min(1).max(20).optional(),
  cursor: z
    .string()
    .max(160)
    .transform((v) => v.split("~"))
    .pipe(z.tuple([z.iso.datetime({ offset: true }), z.uuid()]))
    .optional(),
});
export async function readReportPage({
  limit = 20,
  cursor,
}: z.infer<typeof reportListInput>) {
  let query = db
    .from("dashboard_cards")
    .select("id,title,body_markdown,created_at,updated_at")
    .eq("source", reportSource)
    .like("key", prefix + "%")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false });
  if (cursor) {
    const [stamp, id] = cursor;
    query = query.or(
      `created_at.lt.${stamp},and(created_at.eq.${stamp},id.lt.${id})`,
    );
  }
  const { data, error } = await query.limit(limit + 1);
  if (error || !data) throw Error("Reports unavailable.");
  const reports = data.slice(0, limit);
  const last = reports.at(-1);
  const next_cursor =
    data.length > limit && last ? `${last.created_at}~${last.id}` : null;
  return { reports, next_cursor };
}

export async function readReports(input: unknown = {}) {
  const options = reportListInput.parse(input);
  const page = await readReportPage(options);
  // Existing assistants expect the no-argument response to be a bare list.
  return options.limit || options.cursor ? page : page.reports;
}
