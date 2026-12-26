import { z } from "zod";
export const reportInput = z
  .object({
    title: z.string().trim().min(1).max(160),
    body_markdown: z.string().trim().min(1).max(16000),
    idempotency_key: z.string().trim().min(1).max(128).optional(),
  })
  .strict();
export const reportSource = "nm-business-report-v1";
export function publicQuote(row: unknown) {
  if (!row || typeof row !== "object") return null;
  const {
    id,
    headline,
    quote,
    keywords,
    featured,
    service_event_id,
    published,
    status,
  } = row as Record<string, unknown>;
  if (published !== true || status !== "approved") return null;
  return { id, headline, quote, keywords, featured, service_event_id };
}
export function feedbackSummary(
  rows: { rating: number | null; registration: { is_test: boolean } | null }[],
) {
  const actual = rows.filter((r) => r.registration?.is_test === false);
  const ratings = actual.flatMap((r) =>
    r.rating !== null && r.rating >= 1 && r.rating <= 5 ? [r.rating] : [],
  );
  return {
    responses: actual.length,
    rated: ratings.length,
    averageRating:
      ratings.length >= 3
        ? Number(
            (ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(2),
          )
        : null,
  };
}
export const destinations = [
  "instagram:elz.ming",
  "instagram:whatelz.ai",
  "instagram:kingstonshuo",
  "threads:elz.ming",
  "threads:whatelz.ai",
  "threads:kingstonshuo",
  "xiaohongshu",
] as const;
export const manualDraft = (d: string) =>
  d === "xiaohongshu" || (d.startsWith("threads:") && d !== "threads:elz.ming");
