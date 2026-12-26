import { ADMIN_FEATURES } from "@/lib/admin-features";
import { adminChatOriginAllowed } from "@/lib/admin-chat/model";
import { recordAudit } from "@/lib/auth/audit";
import { dailyOwner } from "@/lib/daily/server";

export async function POST(request: Request) {
  if (!adminChatOriginAllowed(request, process.env.NODE_ENV === "development"))
    return new Response(null, { status: 403 });

  let owner;
  try {
    owner = await dailyOwner();
  } catch {
    return new Response(null, { status: 403 });
  }

  if (Number(request.headers.get("content-length")) > 64)
    return new Response(null, { status: 413 });
  const feature = await request.text().catch(() => "");
  if (!ADMIN_FEATURES.includes(feature))
    return new Response(null, { status: 400 });

  await recordAudit({
    actorType: "user",
    actorId: owner,
    action: feature,
    resourceType: "admin_visit",
  });
  return new Response(null, { status: 204 });
}
