const storedSpaces = [
  { label: "Overview", path: "/admin" },
  { label: "Personal", path: "/admin/personal" },
  { label: "Marketing", path: "/admin/marketing" },
  { label: "AI Business", path: "/admin/ai-business" },
  { label: "Network Marketing", path: "/admin/network-marketing" },
] as const;

export const adminFocusSpaces = [
  ...storedSpaces,
  { label: "Day Job", path: "/admin/day-job" },
] as const;
export const adminWorkstreams = storedSpaces.filter(
  (w) => w.label !== "Marketing" && w.label !== "AI Business",
);
export const calendarWorkstreams = adminWorkstreams;
export function includesLane(scope: string, lane: string) {
  return (
    scope === lane || (scope === "network-marketing" && lane === "ai-business")
  );
}
export const pillarLabel = (name: string) =>
  name === "Network Marketing" ? "NM Business" : name;

export function cleanAdminPath(pathname: string) {
  return pathname.replace(/^\/admin(?=\/|$)/, "") || "/";
}
const within = (path: string, root: string) =>
  path === root || path.startsWith(root + "/");

export function adminNavigation(pathname: string) {
  const path = cleanAdminPath(pathname);
  if (
    ["/marketing", "/blog", "/newsletter", "/personal/reels"].some((root) =>
      within(path, root),
    )
  )
    return { tab: "home" as const, workstream: "Network Marketing" };
  if (within(path, "/personal") || within(path, "/rhythm"))
    return { tab: "home" as const, workstream: "Personal" };
  if (within(path, "/chat")) return { tab: "chat" as const, workstream: null };
  if (within(path, "/calendar"))
    return { tab: "home" as const, workstream: "Overview" };
  if (
    ["/profile", "/settings", "/tokens", "/developer"].some((root) =>
      within(path, root),
    )
  )
    return { tab: "profile" as const, workstream: null };
  const workstream = [
    "/network-marketing",
    "/team",
    "/calendar-access",
    "/users",
  ].some((root) => within(path, root))
    ? "Network Marketing"
    : within(path, "/day-job")
      ? "Overview"
      : path === "/" ||
          within(path, "/today") ||
          within(path, "/command-center") ||
          within(path, "/focus")
        ? "Overview"
        : "Network Marketing";
  return { tab: "home" as const, workstream };
}
