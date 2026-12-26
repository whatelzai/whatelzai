import "server-only";
import { z } from "zod";
import { decryptSecret, encryptSecret } from "@/lib/daily/crypto";
import { instagramPublisher } from "./server";

import { destinations, manualDraft } from "../nm-mcp";
const destination = z.enum(destinations);
const draftSchema = z
  .object({
    destination,
    text: z.string().trim().min(1).max(10000),
    imageUrl: z.string().url().startsWith("https://").optional(),
  })
  .strict();
type Destination = z.infer<typeof destination>;

async function meta(
  url: string,
  token: string,
  fields?: Record<string, string>,
) {
  const res = await fetch(url, {
    method: fields ? "POST" : "GET",
    headers: { Authorization: "Bearer " + token },
    body: fields ? new URLSearchParams(fields) : undefined,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok)
    throw Error(
      "Meta could not complete the request. Check account permissions, media readiness and the destination before retrying.",
    );
  return res.json();
}
async function publisher(owner: string, target: Destination) {
  if (target === "threads:elz.ming") {
    const token = process.env.WHATELZ_THREADS_PUBLISH_TOKEN;
    if (!token)
      throw Error("Configure the owner’s Threads publishing token first.");
    const profile = await meta(
      "https://graph.threads.net/v1.0/me?fields=id,username",
      token,
    );
    if (
      profile.username?.toLowerCase() !== "elz.ming" ||
      !/^\d+$/.test(profile.id)
    )
      throw Error("Threads account must match @elz.ming.");
    return {
      base: "https://graph.threads.net/v1.0/" + profile.id,
      token,
      threads: true,
    };
  }
  if (manualDraft(target))
    throw Error("Finish this manual draft on its destination.");
  const account = await instagramPublisher(owner, target.split(":")[1]);
  return {
    base: "https://graph.instagram.com/v25.0/" + account.id,
    token: account.token,
    threads: false,
  };
}
export async function preparePost(owner: string, input: unknown) {
  const draft = draftSchema.parse(input);
  if (draft.destination === "xiaohongshu") return { ...draft, manual: true };
  const threads = draft.destination.startsWith("threads:");
  if (Array.from(draft.text).length > (threads ? 500 : 2200))
    throw Error("Caption exceeds the platform limit.");
  if (!threads && !draft.imageUrl)
    throw Error("Instagram requires a publicly accessible JPEG URL.");
  if (manualDraft(draft.destination)) return { ...draft, manual: true };
  const account = await publisher(owner, draft.destination);
  const fields: Record<string, string> = threads
    ? { media_type: draft.imageUrl ? "IMAGE" : "TEXT", text: draft.text }
    : { caption: draft.text };
  if (draft.imageUrl) fields.image_url = draft.imageUrl;
  const container = await meta(
    account.base + (threads ? "/threads" : "/media"),
    account.token,
    fields,
  );
  const id = z.string().regex(/^\d+$/).parse(container.id);
  return {
    ...draft,
    ticket: encryptSecret(
      JSON.stringify({
        purpose: "publish-post",
        owner,
        target: draft.destination,
        base: account.base,
        id,
        expires: Date.now() + 3600000,
      }),
    ),
  };
}
export async function publishPost(owner: string, input: unknown) {
  const { ticket } = z
    .object({ ticket: z.string().max(4000) })
    .strict()
    .parse(input);
  const job = JSON.parse(decryptSecret(ticket));
  if (
    job.purpose !== "publish-post" ||
    job.owner !== owner ||
    job.expires < Date.now()
  )
    throw Error("Prepare a fresh preview.");
  const account = await publisher(owner, destination.parse(job.target));
  if (account.base !== job.base)
    throw Error("Destination changed. Prepare a fresh preview.");
  const result = await meta(
    account.base + (account.threads ? "/threads_publish" : "/media_publish"),
    account.token,
    { creation_id: job.id },
  );
  return { destination: job.target, postId: z.string().parse(result.id) };
}
