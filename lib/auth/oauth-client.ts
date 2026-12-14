import crypto from "node:crypto";
export function validCallback(value: unknown) {
  if (typeof value !== "string" || value.length > 512 || /[\s#\\]/.test(value))
    return false;
  try {
    const u = new URL(value);
    return (
      !u.username && !u.password && (u.protocol === "https:" || isLocal(u))
    );
  } catch {
    return false;
  }
}
function isLocal(u: URL) {
  return (
    u.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)
  );
}
export function registerClient(secret: string, name: string, uris: string[]) {
  const data = Buffer.from(JSON.stringify([name, uris])).toString("base64url");
  return (
    data +
    "." +
    crypto
      .createHmac("sha256", secret)
      .update("client:" + data)
      .digest("base64url")
  );
}
export function clientName(secret: string, id: string, uri: string) {
  if (!validCallback(uri)) return null;
  if (!id) return isLocal(new URL(uri)) ? "Local application" : null;
  try {
    const [name, uris] = JSON.parse(
      Buffer.from(id.split(".")[0], "base64url").toString(),
    );
    return registerClient(secret, name, uris) === id && uris.includes(uri)
      ? String(name)
      : null;
  } catch {
    return null;
  }
}
export function escapeHtml(s: string) {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
