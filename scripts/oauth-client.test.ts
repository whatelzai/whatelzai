import test from "node:test";
import assert from "node:assert/strict";
import {
  validCallback,
  clientName,
  registerClient,
  escapeHtml,
} from "../lib/auth/oauth-client";
import { mcpPath } from "../lib/mcp-host";
import {
  ALL_SCOPES,
  ELEVATED_SCOPES,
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
  assert.deepEqual(resolveGrant("  "), SAFE_DEFAULT_SCOPES);
  assert.deepEqual(resolveGrant("docs:*"), ["docs:read"]);
  assert.deepEqual(resolveGrant("tokens:* unknown"), []);
  assert.deepEqual(
    resolveGrant("dashboard:read docs:read * docs:read").sort(),
    ["dashboard:read", "docs:read"],
  );
  for (const scope of ALL_SCOPES) {
    if (ELEVATED_SCOPES.includes(scope)) {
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
    "quiz:manage",
    "blog:publish",
  ]);
  assert.ok(
    lines.includes("Delete documents, dashboard cards, and quiz items."),
  );
  assert.ok(lines.includes("Publish blog posts."));
});

test("broader requests still show consequential permissions up front", () => {
  assert.deepEqual(summarizeGrant(consentScopes), [
    "View and edit WhatELZ content.",
    "View private Reel source videos and download links, subscriber details, and quiz responses.",
    "Publish blog posts.",
    "Delete documents, dashboard cards, and quiz items.",
  ]);
  assert.deepEqual(
    summarizeGrant(consentScopes.filter((s) => s.endsWith(":read"))),
    [
      "View WhatELZ content.",
      "View private Reel source videos and download links and subscriber details.",
    ],
  );
});

import { mcpAccess, mcpGrant } from "../lib/auth/scopes";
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
    assert.deepEqual(
      mcpAccess(mcpGrant(scopes, redirect)).scopes,
      scopes.slice(0, 3),
    );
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
