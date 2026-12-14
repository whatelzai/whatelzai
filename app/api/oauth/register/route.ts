import { mcpOrigin } from "@/lib/mcp-host";
import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-server";
import { registerClient, validCallback } from "@/lib/auth/oauth-client";
async function getOauthCodeSecret(): Promise<string | null> {
  const { data } = await supabaseAdmin
    .from("system_config")
    .select("value")
    .eq("key", "oauth_code_secret")
    .single();
  return data?.value ?? null;
}

export async function POST(req: NextRequest) {
  if (!mcpOrigin(req)) return new Response(null, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const uris = body?.redirect_uris;
  if (
    !Array.isArray(uris) ||
    !uris.length ||
    uris.length > 8 ||
    !uris.every(validCallback)
  )
    return NextResponse.json(
      { error: "invalid_redirect_uri" },
      { status: 400 },
    );
  const secret = await getOauthCodeSecret();
  if (!secret) return new Response(null, { status: 503 });
  const client_name =
    typeof body.client_name === "string" && body.client_name.trim()
      ? body.client_name.trim().slice(0, 80)
      : "MCP client";
  const client_id = registerClient(secret, client_name, uris);
  return NextResponse.json(
    {
      client_id,
      client_name,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      redirect_uris: body.redirect_uris ?? [],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code"],
      response_types: ["code"],
    },
    { status: 201, headers: { "Access-Control-Allow-Origin": "*" } },
  );
}

export async function OPTIONS(req: Request) {
  if (!mcpOrigin(req)) return new Response(null, { status: 404 });
  return new NextResponse(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    },
  });
}
