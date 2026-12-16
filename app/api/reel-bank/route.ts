import { dailyOwner } from "@/lib/daily/server";
import { eventMediaAdminHost } from "@/lib/event-admin/media-policy";
import {
  listReelClips,
  reelQuery,
  reelUpload,
  signReelUpload,
} from "@/lib/reel-bank";

const json = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });

async function owner(req: Request) {
  if (!eventMediaAdminHost(req)) return null;
  return dailyOwner().catch(() => null);
}

export async function GET(req: Request) {
  const id = await owner(req);
  if (!id) return json({ error: "Owner Admin access required." }, 403);
  const query = reelQuery.safeParse({
    week: new URL(req.url).searchParams.get("week"),
  });
  if (!query.success)
    return json({ error: "Choose a Monday in YYYY-MM-DD format." }, 400);
  try {
    return json(await listReelClips(id, query.data));
  } catch {
    return json({ error: "Video previews unavailable. Retry." }, 503);
  }
}
export async function POST(req: Request) {
  if (
    req.headers.get("origin") !== new URL(req.url).origin ||
    req.headers.get("content-type")?.split(";")[0] !== "application/json"
  )
    return json({ error: "Same-origin JSON required." }, 403);
  const id = await owner(req);
  if (!id) return json({ error: "Owner Admin access required." }, 403);
  const parsed = reelUpload.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return json(
      {
        error:
          "Choose a week, a clip slot and an MP4, MOV or WebM file up to 100 MiB.",
      },
      400,
    );
  try {
    return json(await signReelUpload(id, parsed.data));
  } catch {
    return json(
      {
        error: "Could not start upload. Check private video storage and retry.",
      },
      503,
    );
  }
}
