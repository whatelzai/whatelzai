export function safeAuthRedirect(
  value: string | null | undefined,
  origin: string,
): string {
  const fallback = new URL("/", origin).toString();
  if (!value || value.includes("\\")) return fallback;
  try {
    const target = new URL(value, origin);
    if (target.username || target.password) return fallback;
    if (target.origin !== origin) return fallback;
    if (!["https:", "http:"].includes(target.protocol)) return fallback;
    return target.toString();
  } catch {
    return fallback;
  }
}

export function authCookieOptions(host: string) {
  const hostname = host.toLowerCase().split(":")[0];
  const surface =
    hostname === "app.whatelz.ai"
      ? "app"
      : hostname === "admin.whatelz.ai"
        ? "admin"
        : null;
  return {
    path: "/",
    sameSite: "lax" as const,
    domain: undefined,
    ...(surface ? { name: "__Host-whatelz-" + surface, secure: true } : {}),
  };
}
