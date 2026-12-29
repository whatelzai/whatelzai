import { z } from "zod";
import { accountSchema, type ReelAccount } from "../reels/model";
export type { ReelAccount };
export type Asset = {
  id: string;
  owner_id: string;
  path: string;
  drive_file_id?: string | null;
  filename: string;
  mime: string;
  bytes: number;
  collection: string;
  notes: string;
  created_at: string;
  sha256: string | null;
  width: number | null;
  height: number | null;
  duration: number | null;
  url?: string;
};
export const formats = [
  "photo",
  "carousel",
  "reel",
  "story",
  "threads",
] as const;
export type Format = (typeof formats)[number];
export const labels: Record<Format, string> = {
  photo: "Photo",
  carousel: "Carousel",
  reel: "Reel",
  story: "Story",
  threads: "Threads",
};
export type Post = {
  id: string;
  owner_id: string;
  batch_id: string;
  account: ReelAccount;
  format: Format;
  caption: string;
  asset_ids: string[];
  source_ids: string[];
  campaign: string;
  brief: string;
  state: string;
  scheduled_at: string | null;
  container_id: string | null;
  updated_at: string;
  approved_at: string | null;
  created_at: string;
  published_at: string | null;
  media_id: string | null;
  message: string | null;
  revision: string;
  shared: boolean;
  reel_job_id: string | null;
};
export type StudioStatus = Record<ReelAccount, Record<Format, string | null>>;
export const slot = z.iso.datetime().refine((t) => Date.parse(t) % 60000 === 0);
const target = z.strictObject({ id: z.uuid(), revision: z.uuid() });
export const draft = z
  .strictObject({
    account: accountSchema,
    format: z.enum(formats),
    caption: z.string().max(2200),
    asset_ids: z.array(z.uuid()).max(10),
    source_ids: z.array(z.uuid()).max(10),
    campaign: z.string().trim().min(1).max(160),
    brief: z.string().max(3000),
    scheduled_at: slot.nullable(),
    shared: z.boolean(),
  })
  .refine((row) => {
    const n = row.asset_ids.length;
    if (
      new Set(row.asset_ids).size !== n ||
      new Set(row.source_ids).size !== row.source_ids.length
    )
      return false;
    if (row.format === "threads")
      return (
        n === 0 && row.caption.trim().length > 0 && row.caption.length <= 500
      );
    if (row.format === "story" && (row.caption || row.shared)) return false;
    return (
      row.source_ids.length > 0 &&
      (row.format === "carousel" ? n >= 2 : n === 1)
    );
  });
export const commands = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("draft"),
    batch_id: z.uuid(),
    items: z.array(draft).min(1).max(16),
  }),
  target.extend({
    action: z.literal("edit"),
    caption: z.string().max(2200),
    scheduled_at: slot.nullable(),
    shared: z.boolean(),
  }),
  target.extend({ action: z.literal("cancel") }),
  z.strictObject({
    action: z.literal("approve"),
    items: z.array(target).min(1).max(16),
    rights: z.literal(true),
  }),
  z.strictObject({
    action: z.literal("media"),
    ids: z.array(z.uuid()).min(1).max(32),
  }),
]);
export type Command = z.infer<typeof commands>;
export function outputValid(format: Format, assets: Asset[]) {
  return assets.every((a) => {
    if (format === "reel" || (format === "story" && a.mime === "video/mp4"))
      return (
        a.mime === "video/mp4" &&
        a.width !== null &&
        a.height !== null &&
        Math.abs(a.width / a.height - 9 / 16) < 0.01 &&
        (a.duration ?? 0) >= 3 &&
        (a.duration ?? 0) <= (format === "story" ? 60 : 90)
      );
    return (
      a.mime === "image/jpeg" &&
      a.width === 1080 &&
      a.height === (format === "story" ? 1920 : 1350) &&
      a.bytes <= 8 * 1024 * 1024
    );
  });
}
export function localSlot(iso: string | null) {
  return iso
    ? new Date(Date.parse(iso) + 8 * 3600000).toISOString().slice(0, 16)
    : "";
}
export function instant(input: string) {
  return input ? new Date(input + ":00+08:00").toISOString() : null;
}
export function captionFor(
  handle: ReelAccount,
  format: Format,
  copy: string,
  cta: string,
) {
  if (format === "story") return "";
  const text = copy.trim(),
    end = cta.trim();
  return [
    text,
    end ||
      (handle === "kingstonshuo"
        ? "你呢？"
        : handle === "elz.ming"
          ? "What’s one thing you’re taking away?"
          : format === "threads"
            ? "What would you try first?"
            : "What would you like to try together?"),
  ]
    .filter(Boolean)
    .join("\n\n");
}
export function planSlots(kinds: Format[], start: string, minutes: number) {
  const first = instant(start);
  return kinds.map((_, i) =>
    first
      ? new Date(Date.parse(first) + minutes * i * 60000).toISOString()
      : null,
  );
}
