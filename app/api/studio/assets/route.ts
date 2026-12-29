import { z } from "zod";
import { dailyOwner } from "@/lib/daily/server";
import { eventMediaAdminHost } from "@/lib/event-admin/media-policy";
import { changeUpload, listAssets, uploadSchema } from "@/lib/studio/assets";
import { studioDriveToken } from "@/lib/studio/session";

const json = (body: unknown, status = 200) =>
  Response.json(body, {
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
  const offset = z.coerce
    .number()
    .int()
    .nonnegative()
    .max(1000000)
    .safeParse(new URL(req.url).searchParams.get("offset") ?? 0);
  if (!offset.success) return json({ error: "Invalid library offset." }, 400);
  try {
    const [assets, token] = await Promise.all([
      listAssets(owner, offset.data),
      studioDriveToken(owner),
    ]);
    return json({ assets, connected: !!token });
  } catch {
    return json(
      { error: "Could not load your library. Refresh and try again." },
      503,
    );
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
  const parsed = uploadSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return json(
      { error: "Check the file type, size, collection and notes." },
      400,
    );
  try {
    return json(await changeUpload(owner, parsed.data));
  } catch {
    return json(
      {
        error:
          "Could not verify this upload in Google Drive. Reconnect Drive and try again.",
      },
      503,
    );
  }
}
