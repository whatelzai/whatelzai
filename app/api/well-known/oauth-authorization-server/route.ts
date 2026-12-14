import { baseUrl, jsonWithCors } from "@/lib/mcp-discovery";
import { ALL_SCOPES, OWNER_SCOPE } from "@/lib/auth/scopes";

export async function GET(req: Request) {
  const base = baseUrl(req);
  if (!base) return new Response(null, { status: 404 });
  return jsonWithCors({
    issuer: base,
    authorization_endpoint: `${base}/oauth/authorize`,
    token_endpoint: `${base}/oauth/token`,
    client_id_metadata_document_supported: true,
    registration_endpoint: `${base}/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [OWNER_SCOPE, ...ALL_SCOPES],
  });
}
