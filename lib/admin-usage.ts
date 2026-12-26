import { ADMIN_FEATURES } from "./admin-features";
import { clientHint, type AccessSession } from "./auth/ai-access";
import { matchesScope } from "./auth/scopes";
import { TOOL_SCOPES, canonicalAction } from "./mcp-actions";

const day = 86_400_000;
const sgt = 8 * 3600000;
export const usageHistory = 90 * day;
export type UsageRow = {
  resource_type: string;
  action: string;
  created_at: string;
  token_id: string | null;
  payload: {
    ok: boolean;
    ms: number;
    client: string | null;
    audit: boolean;
  } | null;
};
export type UsageSession = Pick<
  AccessSession,
  "id" | "title" | "source" | "reported" | "status" | "started" | "scopes"
>;
export type TrackingStart = {
  mcp_usage: number | null;
  admin_visit: number | null;
};
export type UsageGroup = "actions" | "visits" | "audits";
export type UsagePeriod = "30" | "90" | "month";
export function usageWindow(period: UsagePeriod, now: number) {
  if (period !== "month") {
    const midnight = Math.floor((now + sgt) / day) * day - sgt;
    return { from: midnight - (Number(period) - 1) * day, until: now };
  }
  const local = new Date(now + sgt);
  const boundary = (m: number) =>
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + m, 1) - sgt;
  return { from: boundary(-1), until: boundary(0) };
}
function assistant(session: UsageSession | undefined, hint: unknown) {
  const label = clientHint(session?.title);
  if (session?.source === "owner" || session?.source === "metadata")
    return label ?? "Other";
  const names = [clientHint(hint), label, clientHint(session?.reported)];
  return (
    names.find((n) => n && n !== "OpenAI" && n !== "Anthropic") ??
    names.find(Boolean) ??
    "Unknown"
  );
}
function counter() {
  return { calls: 0, days: new Set<number>(), failed: 0, totalMs: 0, last: 0 };
}
type Counter = ReturnType<typeof counter>;
function count(c: Counter, at: number, info: UsageRow["payload"]) {
  c.calls++;
  c.days.add(Math.floor((at + sgt) / day));
  c.last = Math.max(at, c.last);
  if (info && !info.ok) c.failed++;
  c.totalMs += info?.ms ?? 0;
}
function stats(c: Counter) {
  return {
    calls: c.calls,
    days: c.days.size,
    failed: c.failed,
    mean: c.calls ? Math.round(c.totalMs / c.calls) : null,
    last: c.last || null,
  };
}
function entry(start: number | null) {
  return {
    start,
    latestSuccess: 0,
    latestFailure: 0,
    counts: counter(),
    clients: new Map<string, Counter>(),
  };
}
type Entry = ReturnType<typeof entry>;
const protectedTools = new Set([
  "set_doc_status",
  "delete_doc",
  "delete_section",
  "dashboard.delete_card",
]);
function signal(name: string, row: Entry, now: number) {
  if (row.latestFailure > now - 30 * day && row.latestSuccess <= now - 30 * day)
    return "Review · errors";
  if (protectedTools.has(name)) return "Keep for safety";
  if (row.start === null) return null;
  const idle = now - Math.max(row.start, row.latestSuccess);
  if (idle >= usageHistory) return "Review · 90d";
  if (idle >= 30 * day) return "Review · 30d";
  return null;
}
export function summarizeUsage(
  rows: UsageRow[],
  sessions: UsageSession[],
  started: TrackingStart,
  now: number,
  period: UsagePeriod,
) {
  const { from, until } = usageWindow(period, now);
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const groups: Record<UsageGroup, Map<string, Entry>> = {
    actions: new Map(),
    visits: new Map(),
    audits: new Map(),
  };
  const totals = { actions: counter(), visits: counter(), audits: counter() };
  for (const [action, scope] of Object.entries(TOOL_SCOPES)) {
    const grants = sessions.filter(
      (s) =>
        s.status === "Active" &&
        (matchesScope(scope, s.scopes) ||
          (action === "testimonials.update" &&
            matchesScope("testimonials:feature", s.scopes))),
    );
    if (grants.length)
      groups.actions.set(
        action,
        entry(
          started.mcp_usage === null
            ? null
            : Math.max(
                started.mcp_usage,
                Math.min(...grants.map((s) => Date.parse(s.started))),
              ),
        ),
      );
  }
  for (const feature of ADMIN_FEATURES)
    groups.visits.set(feature, entry(started.admin_visit));
  for (const row of rows) {
    const at = Date.parse(row.created_at);
    if (!(at >= now - usageHistory && at < now)) continue;
    const visit = row.resource_type === "admin_visit";
    const name = visit ? row.action : canonicalAction(row.action);
    const info = visit ? null : row.payload;
    const discovery = name === "discover" || name === "describe_tools";
    if (visit) {
      if (!groups.visits.has(name)) continue;
    } else {
      if (
        row.resource_type !== "mcp_usage" ||
        (!discovery && !Object.hasOwn(TOOL_SCOPES, name))
      )
        continue;
      if (
        !info ||
        typeof info.ok !== "boolean" ||
        !Number.isFinite(info.ms) ||
        info.ms < 0 ||
        typeof info.audit !== "boolean"
      )
        throw Error("Incomplete MCP usage");
    }
    const group = visit
      ? "visits"
      : discovery || info?.audit
        ? "audits"
        : "actions";
    const list = groups[group];
    const item = list.get(name) ?? entry(null);
    if (info && !info.ok) item.latestFailure = Math.max(item.latestFailure, at);
    else item.latestSuccess = Math.max(item.latestSuccess, at);
    if (at < from || at >= until) continue;
    list.set(name, item);
    count(item.counts, at, info);
    count(totals[group], at, info);
    if (info) {
      const client = assistant(byId.get(row.token_id ?? ""), info.client);
      const counts = item.clients.get(client) ?? counter();
      count(counts, at, info);
      item.clients.set(client, counts);
    }
  }
  function report(group: UsageGroup) {
    const items = Array.from(groups[group], ([name, item]) => ({
      name,
      ...stats(item.counts),
      signal: group === "audits" ? null : signal(name, item, now),
      clients: Array.from(item.clients, ([label, counts]) => ({
        label,
        ...stats(counts),
      })).sort((a, b) => b.calls - a.calls),
    })).sort((a, b) => b.calls - a.calls || a.name.localeCompare(b.name));
    return {
      items,
      ...stats(totals[group]),
      since: group === "visits" ? started.admin_visit : started.mcp_usage,
    };
  }
  return {
    now,
    period,
    from,
    until,
    actions: report("actions"),
    visits: report("visits"),
    audits: report("audits"),
  };
}
export type UsageSnapshot = ReturnType<typeof summarizeUsage>;
