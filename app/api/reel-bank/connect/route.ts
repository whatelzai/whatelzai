import { type NextRequest, NextResponse } from "next/server";
import { dailyOwner } from "@/lib/daily/server";
import { beginLogin, completeLogin } from "@/lib/reels/connections";
import { accountSchema, type ReelAccount } from "@/lib/reels/model";

export const maxDuration = 90;
const admin = "https://admin.whatelz.ai";
const cookie = "__Host-reel-state";
const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
};
const denied = () =>
  new Response("Owner Admin required.", { status: 403, headers });

async function owner(req: Request) {
  if (
    new URL(req.url).origin !== admin ||
    process.env.VERCEL_ENV !== "production"
  )
    return null;
  return dailyOwner().catch(() => null);
}

function landing(account?: ReelAccount, success = false) {
  const url = new URL("/personal/reels", admin);
  url.searchParams.set("connection", success ? "success" : "error");
  if (account) url.searchParams.set("reelAccount", account);
  return NextResponse.redirect(url, { status: 303, headers });
}
const options = {
  httpOnly: true,
  secure: true,
  path: "/",
  sameSite: "lax",
} as const;

export async function POST(req: Request) {
  if (
    req.headers.get("origin") !== admin ||
    req.headers.get("content-type")?.split(";")[0] !==
      "application/x-www-form-urlencoded"
  )
    return denied();
  const id = await owner(req);
  if (!id) return denied();
  const form = await req.formData().catch(() => null);
  const parsed = accountSchema.safeParse(form?.get("account"));
  if (!parsed.success) return denied();
  try {
    const { state, url } = await beginLogin(id, parsed.data);
    const res = NextResponse.redirect(url, { status: 303, headers });
    res.cookies.set(cookie, parsed.data + "/" + state, {
      ...options,
      maxAge: 600,
    });
    return res;
  } catch {
    return landing(parsed.data);
  }
}

export async function GET(req: NextRequest) {
  const id = await owner(req);
  if (!id) return denied();
  const query = new URL(req.url).searchParams;
  const state = query.get("state") ?? "";
  const [target, saved] = req.cookies.get(cookie)?.value.split("/") ?? [];
  let res;
  try {
    const account = await completeLogin(id, state, saved, query.get("code"));
    res = landing(account, true);
  } catch {
    res = landing(accountSchema.safeParse(target).data);
  }
  if (saved && saved === state)
    res.cookies.set(cookie, "", { ...options, maxAge: 0 });
  return res;
}

export function HEAD() {
  return new Response(null, { status: 405, headers });
}
