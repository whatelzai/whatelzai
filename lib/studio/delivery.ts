import "server-only";
import { z } from "zod";
import { clientFor, connectionStatus } from "@/lib/reels/connections";
import { MetaError } from "@/lib/reels/meta";
import { accountSchema, type ReelAccount } from "@/lib/reels/model";
import { live } from "@/lib/reels/queue";
import type { Format } from "./model";

function tokenFor(account: ReelAccount) {
  const tokens = {
    "whatelz.ai": process.env.META_WHATELZ_AI_THREADS_TOKEN,
    kingstonshuo: process.env.META_KINGSTONSHUO_THREADS_TOKEN,
    "elz.ming":
      process.env.META_ELZ_MING_THREADS_TOKEN ??
      process.env.WHATELZ_THREADS_PUBLISH_TOKEN,
  };
  const token = tokens[account]?.trim();
  return token && !/\s/.test(token) ? token : undefined;
}

function blocker(owner: string, account: ReelAccount) {
  if (
    !owner ||
    owner !== process.env.WHATELZ_OWNER_USER_ID ||
    !accountSchema.safeParse(account).success
  )
    return "Unknown owner or account.";
  if (!live()) return "Publishing is disabled. Drafts can still be saved.";
  return null;
}

export async function deliveryStatus(
  owner: string,
  account: ReelAccount,
  format: Format,
): Promise<string | null> {
  const reason = blocker(owner, account);
  if (reason) return reason;
  if (format === "threads")
    return tokenFor(account)
      ? null
      : "Configure Threads publishing for @" + account + ".";
  try {
    return (await connectionStatus(owner, account)).configured
      ? null
      : "Connect @" + account + " in Reel bank.";
  } catch {
    return "Could not check the Instagram connection.";
  }
}

const id = z.string().regex(/^[1-9]\d{0,31}$/);
const result = z.object({ id });

async function threadsClient(account: ReelAccount) {
  const token = tokenFor(account);
  if (!token)
    throw new MetaError("Configure Threads publishing for @" + account + ".");
  async function request<T>(
    path: string,
    schema: z.ZodType<T>,
    fields?: Record<string, string>,
  ): Promise<T> {
    const response = await fetch("https://graph.threads.com/v1.0/" + path, {
      method: fields ? "POST" : "GET",
      headers: { Authorization: "Bearer " + token },
      body: fields ? new URLSearchParams(fields) : undefined,
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
      redirect: "error",
    });
    const body = await response.json().catch(() => null);
    const parsed = schema.safeParse(body);
    if (!response.ok || body?.error || !parsed.success)
      throw new MetaError("Check Threads permissions and publishing limits.");
    return parsed.data;
  }
  const { id: user, username } = await request(
    "me?fields=id,username",
    result.extend({ username: z.string() }),
  );
  if (username.toLowerCase() !== account)
    throw new MetaError("Threads account mismatch. Expected @" + account + ".");
  return {
    async create(caption: string, media: { url: string; mime: string }[]) {
      if (media.length || !caption.trim() || Array.from(caption).length > 500)
        throw new MetaError(
          "Threads needs a text post of up to 500 characters.",
        );
      return (
        await request(user + "/threads", result, {
          media_type: "TEXT",
          text: caption,
        })
      ).id;
    },
    async status(container: string) {
      const { status } = await request(
        id.parse(container) + "?fields=status",
        z.object({
          id: z.literal(container).optional(),
          status: z.enum([
            "IN_PROGRESS",
            "FINISHED",
            "PUBLISHED",
            "EXPIRED",
            "ERROR",
          ]),
        }),
      );
      return status;
    },
    async publish(container: string) {
      return (
        await request(user + "/threads_publish", result, {
          creation_id: id.parse(container),
        })
      ).id;
    },
  };
}

// Each phase uses a fresh client. Revocation or a changed username stops delivery.
export async function verifiedClient(
  owner: string,
  account: ReelAccount,
  format: Format,
) {
  const reason = blocker(owner, account);
  if (reason) throw new MetaError(reason);
  if (format === "threads") return threadsClient(account);
  const ig = await clientFor(owner, account);
  if (!ig) throw new MetaError("Connect @" + account + " in Reel bank.");
  await ig.verify();
  await ig.checkQuota();
  return {
    async create(caption: string, media: { url: string; mime: string }[]) {
      if (format !== "story" && format !== "carousel" && format !== "photo")
        throw new MetaError("Use Reel bank to deliver Reels.");
      return ig.createPost(format, caption, media);
    },
    status: ig.status,
    publish: ig.publish,
  };
}

export async function verifyDelivery(
  owner: string,
  account: ReelAccount,
  format: Format,
): Promise<string | null> {
  try {
    await verifiedClient(owner, account, format);
    return null;
  } catch (error) {
    return error instanceof MetaError
      ? error.message
      : "Check the account connection and try again.";
  }
}
