import { NextResponse } from "next/server";
import { safeAuthRedirect } from "@/lib/auth/redirect";
import { dailyOwner } from "@/lib/daily/server";
import { siteSurface } from "@/lib/domain-routing";
import { eventMediaAdminHost } from "@/lib/event-admin/media-policy";
import { driveScopes } from "@/lib/studio/session";
import { createAuthClient } from "@/lib/supabase/auth-server";

const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
};

// Google sign-in elsewhere keeps its normal, narrower permissions.
export async function POST(req: Request) {
  const { origin, hostname } = new URL(req.url);
  if (
    !eventMediaAdminHost(req) ||
    req.headers.get("origin") !== origin ||
    req.headers.get("content-type")?.split(";")[0] !==
      "application/x-www-form-urlencoded" ||
    !(await dailyOwner().catch(() => null))
  )
    return new Response("Owner Admin access required.", {
      status: 403,
      headers,
    });

  try {
    const callback = new URL("/auth/callback", origin);
    const next =
      siteSurface(hostname) === "admin" ? "/marketing" : "/admin/marketing";
    callback.searchParams.set("next", safeAuthRedirect(next, origin));
    const client = await createAuthClient();
    const { data, error } = await client.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: callback.href,
        scopes: driveScopes.join(" "),
        queryParams: { access_type: "online", prompt: "consent" },
      },
    });
    if (
      !error &&
      data.url &&
      new URL(data.url).origin ===
        new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).origin
    )
      return NextResponse.redirect(data.url, { status: 303, headers });
  } catch {
    // Provider errors can contain private authorization parameters.
  }
  return new Response("Drive connection unavailable. Try again.", {
    status: 503,
    headers,
  });
}
