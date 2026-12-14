import test from "node:test";
import assert from "node:assert/strict";
import {
  validCallback,
  clientName,
  registerClient,
  escapeHtml,
} from "../lib/auth/oauth-client";
import { mcpPath } from "../lib/mcp-host";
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
