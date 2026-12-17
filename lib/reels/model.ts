import { z } from "zod";

export const accounts = ["whatelz.ai", "kingstonshuo", "elz.ming"] as const;
export const accountSchema = z.enum(accounts);
export type ReelAccount = z.infer<typeof accountSchema>;
export function reelMode(followers: number): "regular" | "trial" {
  if (!Number.isSafeInteger(followers) || followers < 0)
    throw Error("Missing or invalid follower count");
  return followers >= 200 ? "trial" : "regular";
}

export type Job = {
  followers: number | null;
  mode: ReturnType<typeof reelMode> | null;
  id: string;
  account: ReelAccount;
  filename: string;
  caption: string;
  scheduledAt: string;
  volume: number;
  state:
    | "draft"
    | "scheduled"
    | "preparing"
    | "processing"
    | "publishing"
    | "published"
    | "failed"
    | "review"
    | "cancelled";
  title: string | null;
  artist: string | null;
  message: string | null;
  mediaId: string | null;
};

export const maxBytes = 100 * 1024 * 1024;
const base = z.strictObject({ account: accountSchema });
const item = z.strictObject({
  filename: z
    .string()
    .min(5)
    .max(255)
    .regex(/^[^/\\]+\.mp4$/i),
  path: z.string().max(200),
  caption: z.string().max(2200),
  volume: z.int().min(1).max(100),
  scheduledAt: z.iso.datetime(),
});
export const requestSchema = z.discriminatedUnion("action", [
  base.extend({ action: z.literal("check") }),
  base.extend({ action: z.literal("disconnect") }),
  base.extend({
    action: z.literal("upload"),
    size: z.int().positive().max(maxBytes),
  }),
  base.extend({
    action: z.literal("draft"),
    items: z.array(item).min(1).max(168),
  }),
  base.extend({
    action: z.enum(["approve", "cancel"]),
    ids: z.array(z.uuid()).min(1).max(168),
  }),
]);
export type ScheduleRequest = z.infer<typeof requestSchema>;
export const listSchema = base.extend({ preview: z.uuid().optional() });

export function exportPath(owner: string, account: ReelAccount, path: string) {
  const prefix = owner + "/exports/" + account + "/";
  return (
    path.startsWith(prefix) &&
    path.endsWith(".mp4") &&
    z.uuidv4().safeParse(path.slice(prefix.length, -4)).success
  );
}

export function validSlots(items: z.infer<typeof item>[], now: number) {
  const times = items
    .map((i) => Date.parse(i.scheduledAt))
    .sort((a, b) => a - b);
  return times.every(
    (t, i) => t > now && t % 60000 === 0 && (!i || t - times[i - 1] >= 3600000),
  );
}
