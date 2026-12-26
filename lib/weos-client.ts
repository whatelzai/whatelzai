import { validCallback, clientName } from "./auth/oauth-client";
import { isDocumentId, resolveDocument, callbackMatches } from "./cimd";

export function callback(value: unknown): value is string {
  if (typeof value !== "string" || !validCallback(value)) return false;
  const url = new URL(value);
  if (
    !/^https?:\/\//.test(value) ||
    ["admin.whatelz.ai", "app.whatelz.ai"].includes(url.hostname)
  )
    return false;
  if (["code", "state", "error"].some((k) => url.searchParams.has(k)))
    return false;
  if (url.hostname === "chatgpt.com")
    return /^https:\/\/chatgpt\.com\/(?:connector_platform_oauth_redirect|connector\/oauth\/[a-zA-Z0-9_-]+)$/.test(
      value,
    );
  return (
    !url.hostname.endsWith(".chatgpt.com") &&
    !url.hostname.startsWith("chatgpt.com.")
  );
}
export function label(value: unknown) {
  return typeof value === "string" && value.trim()
    ? value
        .replace(/[\p{Cc}\p{Cf}]/gu, " ")
        .trim()
        .slice(0, 80) || "MCP client"
    : "MCP client";
}
export async function resolveClient(
  secret: string,
  id: string,
  uri: string,
  request: typeof fetch = fetch,
) {
  if (!id || !callback(uri)) return null;
  if (!isDocumentId(id)) return clientName(secret, id, uri);
  const doc = await resolveDocument(id, request);
  return doc && callbackMatches(doc.redirect_uris, uri)
    ? label(doc.client_name)
    : null;
}
