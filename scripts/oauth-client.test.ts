import test from "node:test";
import assert from "node:assert/strict";
import {
  validCallback,
  clientName,
  registerClient,
  escapeHtml,
} from "../lib/auth/oauth-client";
import { mcpPath } from "../lib/mcp-host";
import { TOOL_SCOPES } from "../lib/mcp-actions";
import {
  ALL_SCOPES,
  isElevatedScope,
  mcpAccess,
  mcpGrant,
  SAFE_DEFAULT_SCOPES,
} from "../lib/auth/scopes";
import {
  consentScopes,
  describeGrant,
  resolveGrant,
  summarizeGrant,
} from "../lib/auth/oauth-consent";

test("clean authorization paths use MCP host policy", () => {
  for (const path of [
    "/oauth/authorize",
    "/oauth/register",
    "/oauth/token",
    "/mcp",
  ])
    assert.ok(mcpPath(path));
});
test("client names and return addresses are bound together", () => {
  const uri = "http://127.0.0.1:8200/callback";
  for (const name of ["Codex", "Claude", "Other"]) {
    const id = registerClient("fixture", name, [uri]);
    assert.equal(clientName("fixture", id, uri), name);
    assert.equal(clientName("fixture", id, uri + "2"), null);
    assert.equal(clientName("other", id, uri), null);
  }
  assert.equal(clientName("fixture", "", "https://example.org"), null);
  assert.equal(escapeHtml('"><&'), "&quot;&gt;&lt;&amp;");
  for (const bad of [
    "javascript:alert(1)",
    "http://example.org",
    "https://user@example.org",
    "https://example.org/#fragment",
  ])
    assert.equal(validCallback(bad), false);
});

test("consent keeps the browser origin and checks it before issuing codes", async () => {
  const { readFileSync } = await import("node:fs");
  const route = readFileSync("app/api/oauth/authorize/route.ts", "utf8");
  assert.ok(route.includes('"Referrer-Policy": "strict-origin"'));
  assert.ok(route.includes('req.headers.get("origin") !== mcpOrigin(req)'));
});

test("one-click permissions only include supported, named actions", () => {
  const supported = new Set([
    ...Object.values(TOOL_SCOPES).filter((s) => !isElevatedScope(s)),
    "testimonials:feature", // Alternative to write when only featuring a quote.
  ]);
  assert.deepEqual(new Set(consentScopes), supported);
  assert.deepEqual(resolveGrant("  "), SAFE_DEFAULT_SCOPES);
  assert.deepEqual(resolveGrant("docs:*"), ["docs:read"]);
  assert.deepEqual(resolveGrant("tokens:* unknown"), []);
  assert.deepEqual(
    resolveGrant("dashboard:read docs:read * docs:read").sort(),
    ["dashboard:read", "docs:read"],
  );
  for (const scope of ALL_SCOPES) {
    if (!supported.has(scope)) {
      assert.deepEqual(resolveGrant(scope), []);
    } else {
      assert.deepEqual(resolveGrant(scope), [scope]);
      assert.ok(describeGrant([scope]).length);
    }
  }
  assert.deepEqual(resolveGrant(["*", ...ALL_SCOPES].join(" ")), consentScopes);
});

test("consent explains the effects of bundled write access", () => {
  assert.deepEqual(describeGrant(["events:read"]), ["View events."]);
  const lines = describeGrant([
    "docs:write",
    "dashboard:write",
    "reports:write",
    "social:prepare",
  ]);
  assert.ok(lines.includes("Delete documents and dashboard cards."));
  assert.ok(lines.includes("Create NM Business reports."));
  assert.ok(lines.includes("Index private Drive file metadata in Studio."));
  assert.ok(lines.includes("Prepare social posts."));
});

test("broader requests still show consequential permissions up front", () => {
  assert.deepEqual(summarizeGrant(consentScopes), [
    "View and edit WhatELZ content.",
    "View private Reel source videos and download links.",
    "Create NM Business reports.",
    "Index private Drive file metadata in Studio.",
    "Feature testimonials.",
    "Prepare social posts.",
    "Delete documents and dashboard cards.",
  ]);
  assert.deepEqual(
    summarizeGrant(consentScopes.filter((s) => s.endsWith(":read"))),
    [
      "View WhatELZ content.",
      "View private Reel source videos and download links.",
    ],
  );
});

test("retired scopes stay out of consent and new and existing MCP sessions", () => {
  const retired = [
    "blog:read",
    "blog:write",
    "blog:publish",
    "blog:delete",
    "blog:*",
    "quiz:*",
    "newsletter:read",
    "offers:read",
    "services:*",
    "sections:write",
    "hackathons:read",
    "future:write",
    "tokens:manage",
    "social:publish",
  ];
  assert.deepEqual(resolveGrant(retired.join(" ")), []);
  assert.deepEqual(describeGrant(retired), []);
  for (const redirect of [
    "https://agent.meta.ai/",
    "https://chatgpt.com/connector/oauth/abc",
  ]) {
    const clean = mcpGrant(["events:read"], redirect);
    assert.deepEqual(mcpGrant([...retired, "events:read"], redirect), clean);
    assert.deepEqual(mcpAccess([...clean, ...retired]).scopes, ["events:read"]);
    assert.ok(
      mcpAccess([...clean, "*"]).scopes.every((s) => consentScopes.includes(s)),
    );
  }
  // Old dashboard sessions retain reports. New business sessions must
  // request reports directly, never gain them by asking for private data.
  assert.deepEqual(mcpAccess(["dashboard:*"]).scopes, [
    "reports:read",
    "reports:write",
  ]);
  assert.deepEqual(mcpGrant(["dashboard:write"], "https://agent.meta.ai/"), []);
  assert.ok(ALL_SCOPES.includes("blog:read"));
});

test("only a bound ChatGPT callback admits personal scopes, within consent", () => {
  const scopes = [
    "docs:read",
    "dashboard:read",
    "events:read",
    "social:publish",
    "tokens:manage",
  ];
  for (const redirect of [
    "",
    "https://claude.ai/callback",
    "https://agent.meta.ai/",
    "https://chatgpt.com.example.net/connector/oauth/foo",
    "https://chatgpt.com/other",
    "http://chatgpt.com/connector/oauth/x",
    "https://chatgpt.com/connector/oauth/a?x=1",
  ]) {
    assert.deepEqual(mcpAccess(mcpGrant(scopes, redirect)).scopes, [
      "events:read",
    ]);
  }
  for (const redirect of [
    "https://chatgpt.com/connector/oauth/abc-123",
    "https://chatgpt.com/connector_platform_oauth_redirect",
  ]) {
    assert.deepEqual(mcpAccess(mcpGrant(scopes, redirect)).scopes, [
      ...scopes.slice(0, 3),
      "reports:read",
    ]);
  }
  const legacy = mcpAccess(["*"]);
  assert.ok(legacy.scopes.includes("reels:read"));
  for (const scope of [
    "*",
    "tokens:manage",
    "docs:read",
    "dashboard:read",
    "system:read",
    "hackathons:read",
  ])
    assert.ok(!legacy.scopes.includes(scope));
  assert.deepEqual(mcpAccess(["future:read", "docs:*"]).scopes, []);
});
