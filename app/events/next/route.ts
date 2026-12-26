import { NextRequest, NextResponse } from "next/server";
import { nextCommunitySessions } from "@/lib/public-events/community";

export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  try {
    const next = nextCommunitySessions(Date.now())[0];
    return NextResponse.redirect(new URL(next?.path || "/events", req.url), {
      status: 307,
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch {
    return new Response(
      "Event information is temporarily unavailable. Please try again shortly.",
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
