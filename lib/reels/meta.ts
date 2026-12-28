import "server-only";
import { z } from "zod";
import { reelMode, type ReelAccount } from "./model";

const accounts = {
  "whatelz.ai": "META_WHATELZ_AI",
  "elz.ming": "META_ELZ_MING",
  kingstonshuo: "META_KINGSTONSHUO",
} satisfies Record<ReelAccount, string>;
type Access = { user: string; token: string };
export type Track = {
  id: string;
  title: string;
  artist: string;
  durationMs: number;
};

// Only expose our own diagnostics. Meta errors can contain signed links or tokens.
export class MetaError extends Error {}

const id = z.string().regex(/^[1-9]\d{0,31}$/);
const result = z.object({ id });
const music = z.object({
  audio_type: z.literal("music"),
  audio_id: id,
  duration_in_ms: z.int().positive(),
  title: z.string().trim().min(1).max(512),
  display_artist: z.string().trim().min(1).max(512),
});
const states = z.enum([
  "IN_PROGRESS",
  "FINISHED",
  "PUBLISHED",
  "ERROR",
  "EXPIRED",
]);

function credentials(account: ReelAccount, access?: Access) {
  if (!Object.hasOwn(accounts, account)) return;
  const prefix = accounts[account];
  const { user, token } = access ?? {
    user: process.env[prefix + "_IG_USER_ID"]?.trim(),
    token: process.env[prefix + "_USER_TOKEN"]?.trim(),
  };
  if (
    user &&
    id.safeParse(user).success &&
    typeof token === "string" &&
    token &&
    !/\s/.test(token)
  )
    return { user, token };
}

export function configured(account: ReelAccount) {
  return Boolean(credentials(account));
}

// Meta ranks tracks by popularity. The history is newest first, per account.
export function chooseTrack(tracks: Track[], recentIds: string[]): Track {
  let fallback: Track | undefined;
  let oldest = -1;
  for (const track of tracks) {
    if (
      !Number.isSafeInteger(track.durationMs) ||
      track.durationMs < 20_000 ||
      !id.safeParse(track.id).success
    )
      continue;
    const index = recentIds.indexOf(track.id);
    if (index < 0) return track;
    if (index > oldest) {
      oldest = index;
      fallback = track;
    }
  }
  if (!fallback)
    throw new MetaError("No eligible trending music of at least 20 seconds.");
  return fallback;
}

export function metaClient(
  account: ReelAccount,
  fetcher: typeof fetch = fetch,
  access?: Access,
) {
  const config = credentials(account, access);
  if (!config)
    throw new MetaError(
      "Set the Instagram account ID and Facebook user token.",
    );
  const { user, token } = config;
  let followers: number | undefined;

  async function graph<T>(
    endpoint: string,
    schema: z.ZodType<T>,
    fields?: Record<string, string>,
  ): Promise<T> {
    if (fields && followers === undefined)
      throw new MetaError("Verify the Instagram account before publishing.");
    // Never follow paging URLs, redirect credentials, or retry uncertain writes.
    const response = await fetcher(
      "https://graph.facebook.com/v27.0/" + endpoint,
      {
        method: fields ? "POST" : "GET",
        headers: { Authorization: "Bearer " + token },
        body: fields ? new URLSearchParams(fields) : undefined,
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      },
    ).catch(() => {
      throw new MetaError("Meta request failed or timed out.");
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || data?.error) {
      const code = data?.error?.code;
      const detail = Number.isSafeInteger(code) ? ", code " + code : "";
      throw new MetaError(
        "Meta request failed (HTTP " +
          response.status +
          detail +
          "). Check access, limits and media eligibility.",
      );
    }
    const parsed = schema.safeParse(data);
    if (!parsed.success) throw new MetaError("Unexpected response from Meta.");
    return parsed.data;
  }

  return {
    async verify(): Promise<number> {
      followers = undefined;
      const profile = await graph(
        user + "?fields=id,username,followers_count",
        result.extend({
          username: z.string(),
          followers_count: z.int().nonnegative(),
        }),
      );
      if (profile.id !== user || profile.username.toLowerCase() !== account)
        throw new MetaError("Instagram account ID or username mismatch.");
      followers = profile.followers_count;
      return followers;
    },
    async checkQuota() {
      const limit = z.object({
        quota_usage: z.int().nonnegative(),
        config: z.object({ quota_total: z.int().nonnegative() }),
      });
      const {
        data: [quota],
      } = await graph(
        user + "/content_publishing_limit?fields=quota_usage,config",
        z.object({ data: z.tuple([limit]) }),
      );
      if (quota.quota_usage >= quota.config.quota_total)
        throw new MetaError("Instagram publishing quota exhausted.");
    },
    async trending(): Promise<Track[]> {
      // Omitting search_query requests current trends, limited to tracks
      // Instagram authorizes for third-party publishing on this account.
      const { audio } = await graph(
        "ig_audio?audio_type=music&user_id=" + user,
        z.object({ audio: z.array(z.unknown()) }),
      );
      return audio.flatMap((row) => {
        const parsed = music.safeParse(row);
        if (!parsed.success) return [];
        const song = parsed.data;
        return [
          {
            id: song.audio_id,
            title: song.title,
            artist: song.display_artist,
            durationMs: song.duration_in_ms,
          },
        ];
      });
    },
    async createPost(
      format: "photo" | "carousel" | "story",
      caption: string,
      media: { url: string; mime: string }[],
    ) {
      if (
        Array.from(caption).length > 2200 ||
        (format === "carousel"
          ? media.length < 2 || media.length > 10
          : media.length !== 1) ||
        media.some(
          ({ url, mime }) =>
            !URL.canParse(url) ||
            new URL(url).protocol !== "https:" ||
            (mime !== "image/jpeg" &&
              !(format === "story" && mime === "video/mp4")),
        )
      )
        throw new MetaError("Invalid Instagram caption or media.");
      const create = async (fields: Record<string, string>) =>
        (await graph(user + "/media", result, fields)).id;
      const first = media[0];
      if (format === "story") {
        if (caption) throw new MetaError("Stories have no caption field.");
        return create({
          media_type: "STORIES",
          [first.mime === "video/mp4" ? "video_url" : "image_url"]: first.url,
        });
      }
      if (format === "photo") return create({ image_url: first.url, caption });
      // Promise.all preserves the approved slide order even if uploads finish out of order.
      const children = await Promise.all(
        media.map(({ url }) =>
          create({ image_url: url, is_carousel_item: "true" }),
        ),
      );
      return create({
        media_type: "CAROUSEL",
        children: JSON.stringify(children),
        caption,
      });
    },
    async create({
      videoUrl,
      caption,
      audioId,
      volume,
    }: {
      videoUrl: string;
      caption: string;
      audioId: string;
      volume: number;
    }) {
      if (
        !URL.canParse(videoUrl) ||
        new URL(videoUrl).protocol !== "https:" ||
        (audioId !== "original" && !id.safeParse(audioId).success) ||
        !Number.isInteger(volume) ||
        volume < 1 ||
        volume > 100 ||
        Array.from(caption).length > 2200
      )
        throw new MetaError("Invalid Reel URL, caption, music ID or volume.");
      const { id: container } = await graph(user + "/media", result, {
        media_type: "REELS",
        video_url: videoUrl,
        caption,
        ...(audioId === "original"
          ? {}
          : {
              audio_configuration: JSON.stringify({
                audio_id: audioId,
                audio_volume: volume,
              }),
            }),
        ...(followers !== undefined && reelMode(followers) === "trial"
          ? { trial_params: JSON.stringify({ graduation_strategy: "MANUAL" }) }
          : { share_to_feed: "true" }),
      });
      return container;
    },
    async status(containerId: string) {
      if (!id.safeParse(containerId).success)
        throw new MetaError("Invalid Instagram container ID.");
      const state = await graph(
        containerId + "?fields=status_code",
        z.object({
          status_code: states,
          id: z.literal(containerId).optional(),
        }),
      );
      return state.status_code;
    },
    async publish(containerId: string) {
      if (!id.safeParse(containerId).success)
        throw new MetaError("Invalid Instagram container ID.");
      const post = await graph(user + "/media_publish", result, {
        creation_id: containerId,
      });
      return post.id;
    },
  };
}
