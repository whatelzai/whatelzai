import { NextResponse } from "next/server";
import { accessOwner } from "@/lib/auth/ai-access-server";
import { mcpOrigin } from "@/lib/mcp-host";
import { recordAudit } from "@/lib/auth/audit";
import { supabaseAdmin } from "@/lib/supabase-server";
import { getClientIp } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Context) {
  const origin = req.headers.get("origin");
  if (!origin || origin !== (mcpOrigin(req) ?? new URL(req.url).origin))
    return NextResponse.json({ error: "invalid_origin" }, { status: 403 });
  const userId = await accessOwner();
  if (!userId)
    return NextResponse.json({ error: "owner_required" }, { status: 403 });
  const { id } = await params;
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id))
    return NextResponse.json({ error: "invalid_id" }, { status: 400 });

  const { data, error } = await supabaseAdmin
    .from("auth_tokens")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", userId)
    .is("revoked_at", null)
    .select("id, name")
    .maybeSingle();

  if (error)
    return NextResponse.json({ error: "revoke_failed" }, { status: 500 });
  if (!data)
    return NextResponse.json(
      { error: "not_found_or_already_revoked" },
      { status: 404 },
    );

  const row = data as { id: string; name: string };
  await recordAudit({
    actorType: "user",
    actorId: userId ?? null,
    action: "tokens:revoke",
    resourceType: "auth_token",
    resourceId: row.id,
    payload: { name: row.name },
    ip: getClientIp(req),
    userAgent: req.headers.get("user-agent"),
  });

  return NextResponse.json({ ok: true });
}
