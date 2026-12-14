import { ALL_SCOPES, isElevatedScope, matchesScope } from "./scopes";
import { describeGrant } from "./oauth-consent";

const extraPermissions: Record<string, string> = {
  "newsletter:send": "Send newsletters.",
  "newsletter:subscribers:manage": "Manage subscribers.",
  "blog:delete": "Delete blog posts.",
  "services:delete": "Delete services.",
  "social:publish": "Publish social posts.",
  "tokens:manage": "Manage tokens.",
};

function permissionText(scopes: string[]) {
  if (scopes.includes("*")) return "All owner permissions";
  const granted = ALL_SCOPES.filter((scope) => matchesScope(scope, scopes));
  return (
    [
      ...describeGrant(granted),
      ...granted.map((scope) => extraPermissions[scope]).filter(Boolean),
    ].join(" ") || "No recognised scopes"
  );
}

export type SessionRecord = {
  id: string;
  name: string;
  scopes: string[];
  created_at: string;
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  issue: { user_agent: string | null; payload: unknown }[];
  clients: { payload: unknown }[];
  writes: { user_agent: string | null }[];
};

// Only retain a product hint from clientInfo and historical user agents.
// A client can claim any name. Never use it to make an access decision.
export function clientHint(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.slice(0, 256);
  for (const [pattern, label] of [
    [/\bcodex\b|codex[_-]/i, "Codex"],
    [/chatgpt/i, "ChatGPT"],
    [/openai/i, "OpenAI"],
    [/claude[\s_-]?code/i, "Claude Code"],
    [/claude/i, "Claude"],
    [/anthropic/i, "Anthropic"],
    [/grok[\s_-]?bot/i, "Grok Bot"],
    [/grok/i, "Grok"],
    [/cursor/i, "Cursor"],
    [/gemini/i, "Gemini"],
    [/muse/i, "Muse"],
  ] as const)
    if (pattern.test(text)) return label;
  return null;
}

export function displayName(value: unknown) {
  if (typeof value !== "string") return null;
  // Disallow bidi overrides and invisible formatting in self-reported labels.
  const label = value
    .replace(/[\p{Cc}\p{Cf}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return label && !/whz_|bearer\s|https?:\/\//i.test(label) ? label : null;
}

function host(value: unknown) {
  return typeof value === "string" && /^[a-z0-9.:[\]-]{1,260}$/i.test(value)
    ? value
    : null;
}

export function describeSession(row: SessionRecord, now: number) {
  const issue = row.issue[0];
  const details = issue?.payload as {
    app?: unknown;
    callbackHost?: unknown;
    metadataHost?: unknown;
  } | null;
  const reported = clientHint(
    (row.clients[0]?.payload as { app?: unknown } | null)?.app,
  );
  const original = displayName(details?.app);
  const oauth = !!issue || /^oauth-(scoped-)?\d{4}-\d{2}-\d{2}-/.test(row.name);
  const hint = clientHint(issue?.user_agent);
  const source = original
    ? "consent"
    : !oauth
      ? "manual"
      : hint
        ? "agent"
        : reported
          ? "client"
          : "unknown";
  const title =
    original ||
    (!oauth
      ? displayName(row.name) || "API token"
      : hint || reported || "Unknown app");
  const status = row.revoked_at
    ? "Revoked"
    : row.expires_at && Date.parse(row.expires_at) <= now
      ? "Expired"
      : "Active";
  const elevated = row.scopes.some(isElevatedScope);
  const access = row.scopes.includes("*")
    ? "Full owner access"
    : elevated
      ? "Elevated access"
      : row.scopes.some((s) => !s.endsWith(":read"))
        ? "Read and write"
        : "Read only";
  const idle =
    now - Date.parse(row.last_used_at || row.created_at) >= 90 * 86400000;
  // Only these fields cross the server/client boundary.
  return {
    id: row.id,
    title,
    source,
    oauth,
    status,
    access,
    elevated,
    idle,
    callback: host(details?.callbackHost),
    metadata: host(details?.metadataHost),
    reported,
    writeHint: clientHint(row.writes[0]?.user_agent),
    scopes: row.scopes,
    permissions: permissionText(row.scopes),
    started: row.created_at,
    used: row.last_used_at,
    expires: row.expires_at,
    revoked: row.revoked_at,
  } as const;
}
export type AccessSession = ReturnType<typeof describeSession>;
