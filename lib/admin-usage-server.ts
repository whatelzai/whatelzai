import "server-only";
import { supabaseAdmin } from "./supabase-server";
import {
  summarizeUsage,
  usageHistory,
  type UsageRow,
  type UsageSession,
} from "./admin-usage";

// Called only after the owner check on AI Access. Never include unrelated
// audit rows (e.g. OAuth consent), request data or credentials in this query.
export async function loadUsage(owner: string, sessions: UsageSession[]) {
  const now = Date.now();
  const query = (columns: string, count?: "exact") =>
    supabaseAdmin
      .from("audit_log")
      .select(columns, { count })
      .eq("actor_type", "user")
      .eq("actor_id", owner)
      .lt("created_at", new Date(now).toISOString());
  async function first(resource: string) {
    const { data, error } = await query("created_at")
      .eq("resource_type", resource)
      .order("created_at")
      .limit(1)
      .overrideTypes<{ created_at: string }[], { merge: false }>();
    if (error) throw Error("Usage history unavailable");
    return data.length ? Date.parse(data[0].created_at) : null;
  }
  async function recent() {
    const rows: UsageRow[] = [];
    for (;;) {
      const { data, error, count } = await query(
        "resource_type,action,created_at,token_id,payload",
        "exact",
      )
        .in("resource_type", ["admin_visit", "mcp_usage"])
        .gte("created_at", new Date(now - usageHistory).toISOString())
        .order("created_at")
        .order("id")
        .range(rows.length, rows.length + 999)
        .overrideTypes<UsageRow[], { merge: false }>();
      if (
        error ||
        count === null ||
        !data ||
        (!data.length && rows.length < count)
      )
        throw Error("Usage incomplete");
      rows.push(...data);
      if (rows.length === count) return rows;
      if (rows.length > count) throw Error("Usage changed");
    }
  }
  try {
    const [mcp_usage, admin_visit, rows] = await Promise.all([
      first("mcp_usage"),
      first("admin_visit"),
      recent(),
    ]);
    const summarize = (period: "30" | "90" | "month") =>
      summarizeUsage(rows, sessions, { mcp_usage, admin_visit }, now, period);
    return {
      "30": summarize("30"),
      "90": summarize("90"),
      month: summarize("month"),
    };
  } catch {
    return null;
  }
}
