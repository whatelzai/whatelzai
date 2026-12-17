import { dailyOwner } from "@/lib/daily/server";
import { eventMediaAdminHost } from "@/lib/event-admin/media-policy";
import { changeQueue, listJobs, scheduleError } from "@/lib/reels/queue";
import { listSchema, requestSchema } from "@/lib/reels/model";

export const maxDuration = 90;
const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
async function getOwner(req: Request) {
  if (!eventMediaAdminHost(req)) return null;
  return dailyOwner().catch(() => null);
}
export async function GET(req: Request) {
  const owner = await getOwner(req);
  if (!owner) return json({ error: "Owner Admin access required." }, 403);
  const query = listSchema.safeParse(
    Object.fromEntries(new URL(req.url).searchParams),
  );
  if (!query.success)
    return json({ error: "Choose a valid account and optional export." }, 400);
  try {
    return json(await listJobs(owner, query.data.account, query.data.preview));
  } catch (e) {
    return json(scheduleError(e), 503);
  }
}
export async function POST(req: Request) {
  if (
    req.headers.get("origin") !== new URL(req.url).origin ||
    req.headers.get("content-type")?.split(";")[0] !== "application/json"
  )
    return json({ error: "Same-origin JSON required." }, 403);
  const owner = await getOwner(req);
  if (!owner) return json({ error: "Owner Admin access required." }, 403);
  const input = requestSchema.safeParse(await req.json().catch(() => null));
  if (!input.success)
    return json(
      { error: "Check the account, schedule, MP4 files and caption lengths." },
      400,
    );
  try {
    return json(await changeQueue(owner, input.data));
  } catch (e) {
    return json(scheduleError(e), 409);
  }
}
