// Only provider-controlled hosts. Never follow redirects or send cookies.
const hosts = new Set([
  "chatgpt.com",
  "claude.ai",
  "claude.com",
  "platform.muse.ai",
  "grok.com",
  "bot.grok.com",
  "cursor.com",
  "www.cursor.com",
  "api.anthropic.com",
]);
export function isDocumentId(id: string) {
  return typeof id === "string" && id.includes(":");
}
function callback(raw: unknown) {
  if (typeof raw !== "string" || raw.length > 2048 || /[\s#\\]/.test(raw))
    throw Error();
  const u = new URL(raw);
  if (
    u.href !== raw ||
    u.username ||
    u.password ||
    !(
      u.protocol === "https:" ||
      (u.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname))
    )
  )
    throw Error();
  return raw;
}
export function callbackMatches(registered: string[], requested: string) {
  if (registered.includes(requested)) return true;
  try {
    const u = new URL(callback(requested));
    if (u.protocol !== "http:" || !u.port) return false;
    u.port = "";
    return registered.includes(u.href);
  } catch {
    return false;
  }
}
export async function resolveDocument(
  id: string,
  request: typeof fetch = fetch,
) {
  try {
    if (id.length > 1024 || /[\s?#\\]/.test(id)) return null;
    const url = new URL(id);
    if (
      url.href !== id ||
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      !hosts.has(url.hostname) ||
      url.pathname === "/"
    )
      return null;
    const res = await request(id, {
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      signal: AbortSignal.timeout(4500),
      headers: { Accept: "application/json" },
    });
    if (!res.body) return null;
    const reader = res.body.getReader();
    let raw = "";
    try {
      if (
        res.status !== 200 ||
        !/^application\/json\s*(;|$)/i.test(
          res.headers.get("content-type") ?? "",
        )
      )
        return null;
      const decoder = new TextDecoder("utf-8", { fatal: true });
      let size = 0;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 16384) return null;
        raw += decoder.decode(value, { stream: true });
      }
      raw += decoder.decode();
    } finally {
      await reader.cancel();
    }
    const d = JSON.parse(raw);
    if (
      d.client_id !== id ||
      typeof d.client_name !== "string" ||
      !d.client_name.trim() ||
      d.client_name.length > 128 ||
      !Array.isArray(d.redirect_uris) ||
      !d.redirect_uris.length ||
      d.redirect_uris.length > 32
    )
      return null;
    if (
      d.token_endpoint_auth_method !== undefined &&
      d.token_endpoint_auth_method !== "none" &&
      !(
        Array.isArray(d.token_endpoint_auth_methods_supported) &&
        d.token_endpoint_auth_methods_supported.includes("none")
      )
    )
      return null;
    for (const [values, required] of [
      [d.grant_types, "authorization_code"],
      [d.response_types, "code"],
    ]) {
      if (
        values !== undefined &&
        (!Array.isArray(values) || !values.includes(required))
      )
        return null;
    }
    const redirect_uris: string[] = d.redirect_uris.map(callback);
    return {
      client_id: id,
      client_name: d.client_name as string,
      redirect_uris,
    };
  } catch {
    return null;
  }
}
