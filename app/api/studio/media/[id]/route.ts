import { z } from "zod";
import { dailyOwner } from "@/lib/daily/server";
import { eventMediaAdminHost } from "@/lib/event-admin/media-policy";
import { loadAssets, driveRef } from "@/lib/studio/assets";
import { studioDriveToken } from "@/lib/studio/session";
import { readDriveMedia } from "@/lib/studio/drive";

export const maxDuration = 180;
function blocked(status: number) {
  return new Response(null, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}
export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (
    !eventMediaAdminHost(req) ||
    req.headers.get("sec-fetch-site") === "cross-site"
  )
    return blocked(403);
  const owner = await dailyOwner().catch(() => null);
  if (!owner) return blocked(403);
  const id = z.uuid().safeParse((await context.params).id);
  if (!id.success) return blocked(404);
  try {
    const token = await studioDriveToken(owner);
    if (!token) return blocked(401);
    const [asset] = await loadAssets(owner, [id.data]);
    return await readDriveMedia(
      token,
      driveRef(asset),
      req.headers.get("range"),
    );
  } catch {
    return blocked(404);
  }
}
