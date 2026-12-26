import { test } from "node:test";
import assert from "node:assert/strict";
import { operation, callback, sources, tool } from "../lib/weos-mcp";
test("only weOS discovery, OAuth and MCP routes are forwarded", () => {
  assert.equal(operation("/mcp"), "rpc");
  assert.equal(
    operation("/.well-known/oauth-protected-resource/mcp"),
    "resource",
  );
  for (const p of [
    "/api/mcp/function",
    "/api/admin",
    "/oauth/admin",
    "/mcp/admin",
  ])
    assert.equal(operation(p), undefined);
});
test("callback must be a ChatGPT connector", () => {
  for (const v of [
    "https://chatgpt.com/connector_platform_oauth_redirect",
    "https://chatgpt.com/connector/oauth/demo-id",
  ])
    assert.equal(callback(v), true);
  for (const v of [
    "https://chatgpt.com.attacker.example/connector/oauth/id",
    "https://chatgpt.com/connector/oauth/id?url=test",
    "https://admin.whatelz.ai/",
  ])
    assert.equal(callback(v), false);
});
test("read-only tool excludes chats, tasks, social and admin", () => {
  assert.equal(tool.annotations.readOnlyHint, true);
  assert.deepEqual(sources, [
    "leads",
    "hqh",
    "briefings",
    "events",
    "products",
    "culture",
    "learning",
  ]);
});
