import "server-only";
import { supabaseAdmin } from "@/lib/supabase-server";
import { ensureUserRow } from "@/lib/users";
import { isMcpOwner } from "./mcp-owner";
import { describeSession, type SessionRecord } from "./ai-access";

export async function accessOwner() {
  const user = await ensureUserRow();
  return user && (await isMcpOwner(user)) ? user.id : null;
}

export async function loadSessions(ownerId: string) {
  const rows: SessionRecord[] = [];
  // Only take the latest hint per source. Never load write payloads.
  // Left joins preserve older sessions which have no audit record.
  for (;;) {
    const { data, error, count } = await supabaseAdmin
      .from("auth_tokens")
      .select(
        "id,name,scopes,created_at,last_used_at,expires_at,revoked_at,issue:audit_log(user_agent,payload),clients:audit_log(payload),writes:audit_log(user_agent)",
        { count: "exact" },
      )
      .eq("user_id", ownerId)
      .eq("issue.action", "tokens:issue:oauth")
      .eq("clients.action", "mcp:client")
      .eq("writes.resource_type", "mcp_verb")
      .order("created_at", { ascending: false, referencedTable: "writes" })
      .limit(1, { referencedTable: "writes" })
      .order("created_at", { ascending: false, referencedTable: "clients" })
      .limit(1, { referencedTable: "clients" })
      .limit(1, { referencedTable: "issue" })
      .order("id")
      .range(rows.length, rows.length + 199);
    if (error || !data) return null;
    rows.push(...data);
    if (typeof count !== "number" || (!data.length && rows.length < count))
      return null;
    if (rows.length >= count) break;
  }
  const now = Date.now();
  const sessions = rows
    .map((row) => describeSession(row, now))
    .sort(
      (a, b) =>
        Date.parse(b.used ?? b.started) - Date.parse(a.used ?? a.started),
    );
  return { sessions, checkedAt: new Date(now).toISOString() };
}
