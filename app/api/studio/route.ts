import { dailyOwner } from "@/lib/daily/server";
import { eventMediaAdminHost } from "@/lib/event-admin/media-policy";
import { commands } from "@/lib/studio/model";
import { listPosts, studioCommand, StudioError } from "@/lib/studio/server";

export const maxDuration = 120;
const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
async function run(req: Request, fn: (owner: string) => Promise<unknown>) {
  const owner =
    eventMediaAdminHost(req) && (await dailyOwner().catch(() => null));
  if (!owner) return json({ error: "Owner Admin access required." }, 403);
  try {
    return json(await fn(owner));
  } catch (e) {
    return e instanceof StudioError
      ? json({ error: e.message }, 409)
      : json(
          {
            error:
              "Studio unavailable. Refresh and check the queue before retrying.",
          },
          503,
        );
  }
}
export async function GET(req: Request) {
  const offset = Number(new URL(req.url).searchParams.get("offset") ?? 0);
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1000000)
    return json({ error: "Invalid page." }, 400);
  return run(req, (owner) => listPosts(owner, offset));
}
export async function POST(req: Request) {
  if (
    req.headers.get("origin") !== new URL(req.url).origin ||
    req.headers.get("content-type")?.split(";")[0] !== "application/json"
  )
    return json({ error: "Same-origin JSON required." }, 403);
  return run(req, async (owner) => {
    const parsed = commands.safeParse(await req.json().catch(() => null));
    if (!parsed.success)
      throw new StudioError("Check the media, caption lengths and times.");
    return studioCommand(owner, parsed.data);
  });
}
