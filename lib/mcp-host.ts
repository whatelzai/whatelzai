export const MCP_ORIGIN = "https://admin.whatelz.ai";

export function mcpOrigin(req: Request): string | null {
  const host = req.headers.get("host")?.toLowerCase();
  if (host === "admin.whatelz.ai" || host === "admin.whatelz.ai:443")
    return MCP_ORIGIN;
  if (
    process.env.NODE_ENV === "development" &&
    host &&
    /^(admin\.)?localhost(:\d+)?$/.test(host)
  )
    return new URL(req.url).origin;
  return null;
}

export function mcpPath(path: string) {
  return /^\/(?:oauth|mcp|api\/(?:mcp|oauth)|(?:\.well-known|api\/well-known)\/(?:mcp|oauth-protected-resource|oauth-authorization-server))(?:\/|$)/.test(
    path,
  );
}
