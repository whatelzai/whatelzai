import { mcpOrigin } from "@/lib/mcp-host";
import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";

export async function POST(req: NextRequest) {
  if (!mcpOrigin(req)) return new Response(null, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const client_id = `mcp_${crypto.randomBytes(8).toString("hex")}`;
  return NextResponse.json(
    {
      client_id,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      redirect_uris: body.redirect_uris ?? [],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code"],
      response_types: ["code"],
    },
    { headers: { "Access-Control-Allow-Origin": "*" } },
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
