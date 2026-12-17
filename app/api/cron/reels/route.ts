import { validPushCronBearer } from "@/lib/admin-push/cron-auth";
import { runSchedule } from "@/lib/reels/worker";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;
const headers = { "Cache-Control": "private, no-store" };
export async function GET(request: Request) {
  if (
    !validPushCronBearer(
      request.headers.get("authorization") ?? "",
      process.env.CRON_SECRET,
    )
  )
    return Response.json({ error: "Unauthorized" }, { status: 401, headers });
  if (process.env.VERCEL_ENV !== "production")
    return Response.json(
      { error: "Production only" },
      { status: 503, headers },
    );
  try {
    const summary = await runSchedule();
    const failed =
      Array.isArray(summary) && summary.some((r) => r.result === "unavailable");
    return Response.json(summary, { status: failed ? 503 : 200, headers });
  } catch {
    return Response.json(
      { error: "Schedule unavailable" },
      { status: 503, headers },
    );
  }
}
export async function HEAD() {
  return new Response(null, { status: 405 });
}
