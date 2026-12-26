import { callback, resolveClient } from "../lib/weos-client";
import { registerClient } from "../lib/auth/oauth-client";
import { test } from "node:test";
import assert from "node:assert/strict";
import { operation, sources, tool } from "../lib/weos-mcp";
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
test("supports HTTPS and local public clients with safe callbacks", () => {
  for (const v of [
    "https://chatgpt.com/connector_platform_oauth_redirect",
    "https://chatgpt.com/connector/oauth/demo-id",
    "https://platform.muse.ai/callback",
    "https://claude.ai/callback",
    "http://127.0.0.1:4213/callback",
    "https://client.example/oauth/return",
  ])
    assert.equal(callback(v), true);
  for (const v of [
    "https://chatgpt.com.attacker.example/connector/oauth/id",
    "https://chatgpt.com/connector/oauth/id?url=test",
    "https://admin.whatelz.ai/",
    "http://client.example/callback",
    "https://client.example/oauth#fragment",
    "https://client.example/oauth?code=bad",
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

test("DCR binds the client, workspace and redirect URI", async () => {
  const uri = "https://client.example/callback";
  const id = registerClient("weos", "Example", [uri]);
  assert.equal(await resolveClient("weos", id, uri), "Example");
  assert.equal(await resolveClient("admin", id, uri), null);
  assert.equal(await resolveClient("weos", id, uri + "/different"), null);
});
test("Muse CIMD must match the fetched document and callback", async () => {
  const id = "https://platform.muse.ai/client.json",
    uri = "https://platform.muse.ai/callback";
  const request = async () =>
    Response.json({ client_id: id, client_name: "Muse", redirect_uris: [uri] });
  assert.equal(await resolveClient("weos", id, uri, request), "Muse");
  assert.equal(await resolveClient("weos", id, uri + "2", request), null);
  assert.equal(
    await resolveClient(
      "weos",
      "https://untrusted.example/client.json",
      uri,
      request,
    ),
    null,
  );
});

import { parseWorkspace, workspaceTools } from "../lib/weos-workspace";
test("Beacon tools reject unauthorized fields and require revision on edits", () => {
  assert.equal(workspaceTools.length, 7);
  for (const t of workspaceTools)
    assert.deepEqual(t.securitySchemes[0].scopes, ["weos.full"]);
  const id = "c7f8db83-0470-4205-bd3a-c4fbdcf7ed14";
  assert.equal(
    parseWorkspace("weos_create_baobei", { name: "Test", owner_id: id }),
    null,
  );
  assert.equal(
    parseWorkspace("weos_update_baobei", { id, name: "Test" }),
    null,
  );
  assert.equal(parseWorkspace("weos_delete_note", { id }), null);
  assert.ok(
    parseWorkspace("weos_update_baobei", { id, name: "Test", revision: 1 }),
  );
});
