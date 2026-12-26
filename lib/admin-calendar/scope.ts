import { calendarWorkstreams, cleanAdminPath } from "@/lib/admin-navigation";
export type CalendarScope =
  | "all"
  | "personal"
  | "ai-business"
  | "network-marketing"
  | "day-job";
export function calendarScope(value: string | undefined | null): CalendarScope {
  if (value === "ai-business") return "network-marketing";
  if (value === "day-job") return "all";
  return ["personal", "network-marketing"].includes(value ?? "")
    ? (value as CalendarScope)
    : "all";
}
export function calendarWorkspace(scope: CalendarScope) {
  return (
    calendarWorkstreams.find((w) => cleanAdminPath(w.path) === "/" + scope)
      ?.label ?? "Overview"
  );
}
export function calendarWorkspaceHref(path: string) {
  const space = cleanAdminPath(path).slice(1);
  return (
    "/admin/calendar" + (space ? "?space=" + encodeURIComponent(space) : "")
  );
}
