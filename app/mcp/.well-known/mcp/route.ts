import { baseUrl, jsonWithCors } from "@/lib/mcp-discovery";

export async function GET(req: Request) {
  const base = baseUrl(req);
  if (!base) return new Response(null, { status: 404 });
  return jsonWithCors({
    mcp_endpoint: `${base}/mcp`,
    authorization_servers: [base],
  });
}
