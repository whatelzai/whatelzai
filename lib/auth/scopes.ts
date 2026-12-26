// Scope catalog + wildcard matcher for token-based auth.
// Format: `resource:action` or `resource:sub:action`. `*` is the owner wildcard.
// `blog:*` matches any `blog:*` scope; nested wildcards are not supported.

export const SCOPES = {
  reels: ["read"],
  social: ["prepare", "publish"],
  blog: ["read", "write", "publish", "delete"],
  reports: ["read", "write"],
  testimonials: ["read", "write", "feature"],
  dashboard: ["read", "write"],
  docs: ["read", "write"],
  events: ["read"],
  system: ["read"],
  tokens: ["manage"],
} as const;

export const OWNER_SCOPE = "*" as const;

export type ScopeResource = keyof typeof SCOPES;

// The Admin API supports more permissions than the MCP surface.
export const ALL_SCOPES: readonly string[] = Object.entries(SCOPES).flatMap(
  ([resource, actions]) => actions.map((a) => `${resource}:${a}`),
);

// Safe defaults applied to newly-registered clients (i.e. any OAuth client
// that provides a client_id) when they don't explicitly request scopes.
// Default business access includes event summaries and append-only reports.
export const SAFE_DEFAULT_SCOPES: readonly string[] = [
  "docs:read",
  "events:read",
  "reports:read",
  "reports:write",
  "testimonials:read",
  "dashboard:read",
  "dashboard:write",
];

// Elevated permissions are excluded from one-click OAuth consent. Admin
// tokens still use the full catalog and flag these permissions separately.
export const ELEVATED_SCOPES: readonly string[] = [
  OWNER_SCOPE,
  "social:publish",
  "blog:delete",
  "tokens:manage",
];

const ELEVATED_SET = new Set<string>(ELEVATED_SCOPES);

export function isElevatedScope(scope: string): boolean {
  if (ELEVATED_SET.has(scope)) return true;
  // Any :* wildcard on a resource that has an elevated action is elevated.
  // e.g. blog:* implies blog:delete.
  if (/^[a-z]+:\*$/.test(scope)) {
    const resource = scope.slice(0, -2);
    return ELEVATED_SCOPES.some((s) => s.startsWith(`${resource}:`));
  }
  return false;
}

export function matchesScope(
  required: string,
  granted: readonly string[],
): boolean {
  if (granted.includes(OWNER_SCOPE)) return true;
  if (granted.includes(required)) return true;

  // Prefix wildcards: 'blog:*' matches 'blog:write', 'blog:read', etc.
  const firstColon = required.indexOf(":");
  if (firstColon === -1) return false;
  const resourcePrefix = required.slice(0, firstColon) + ":*";
  return granted.includes(resourcePrefix);
}

// Server-only grant metadata. Never include in ALL_SCOPES, consent scopes
// or OAuth responses. Manual tokens and pre-policy sessions lack proof.
const CHATGPT_BOUND = "@mcp/chatgpt-bound-v1";
export function chatGPTCallback(uri: string) {
  return (
    uri === "https://chatgpt.com/connector_platform_oauth_redirect" ||
    /^https:\/\/chatgpt\.com\/connector\/oauth\/[A-Za-z0-9_-]+$/.test(uri)
  );
}
// Enumerate business permissions explicitly. Mixed data and future scopes
// stay private until reviewed. A workspace never expands the original grant.
const businessScopes = [
  "reports:read",
  "reports:write",
  "reels:read",
  "social:prepare",
  "testimonials:read",
  "testimonials:write",
  "testimonials:feature",
  "events:read",
];
export const MCP_SCOPES: readonly string[] = [
  "docs:read",
  "docs:write",
  "dashboard:read",
  "dashboard:write",
  "system:read",
  ...businessScopes,
];

export function mcpAccess(stored: readonly string[]) {
  const personal = stored.includes(CHATGPT_BOUND);
  // Apply today's policy on every request, including existing and wildcard
  // grants. Never pass raw token metadata or retired permissions to tools.
  const allowed = personal ? MCP_SCOPES : businessScopes;
  const effective = allowed.filter((scope) => matchesScope(scope, stored));
  // Older dashboard grants already covered report cards. Expose only the
  // report subset, never the dashboard itself, to non-ChatGPT clients.
  for (const verb of ["read", "write"]) {
    if (
      matchesScope("dashboard:" + verb, stored) &&
      !effective.includes("reports:" + verb)
    )
      effective.push("reports:" + verb);
  }
  return {
    workspace: personal ? "Personal + NM Business" : "NM Business only",
    scopes: effective,
  };
}
export function mcpGrant(requested: readonly string[], boundRedirect: string) {
  const personal = chatGPTCallback(boundRedirect);
  const allowed = personal ? MCP_SCOPES : businessScopes;
  const scopes = allowed.filter(
    (s) => requested.includes(s) && !isElevatedScope(s),
  );
  return personal ? [...scopes, CHATGPT_BOUND] : scopes;
}
