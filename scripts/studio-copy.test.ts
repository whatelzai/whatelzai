import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { createClient } from "@supabase/supabase-js";
import ts from "typescript";
import { z } from "zod";
import { matchesScope, mcpAccess, mcpGrant } from "../lib/auth/scopes";
import { TOOL_SCOPES, WRITE_VERBS } from "../lib/mcp-actions";

const owner = randomUUID();
const row = {
  id: randomUUID(),
  revision: randomUUID(),
  caption: "一起来跑步吧！",
};

function fixture() {
  const calls: Array<{
    method: string | undefined;
    url: URL;
    body: Record<string, string | boolean>;
  }> = [];
  const db = createClient("https://studio.example.invalid", "test", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        const url = new URL(String(input));
        calls.push({
          method: init?.method,
          url,
          body: JSON.parse(String(init?.body ?? "{}")),
        });
        if (init?.method === "GET") {
          return Response.json(
            Array.from({ length: url.searchParams.has("id") ? 0 : 11 }, () => ({
              id: randomUUID(),
            })),
          );
        }
        return Response.json(calls.length === 1 ? [{ id: row.id }] : []);
      },
    },
  });
  const exports = {} as typeof import("../lib/studio/copy");
  const mocks: Record<string, unknown> = {
    "server-only": {},
    "node:crypto": { randomUUID },
    zod: { z },
    "@/lib/supabase-server": { supabaseAdmin: db },
  };
  vm.runInNewContext(
    ts.transpile(
      readFileSync(new URL("../lib/studio/copy.ts", import.meta.url), "utf8"),
      {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    ),
    {
      exports,
      require: (name: string) => mocks[name],
      process: { env: { WHATELZ_OWNER_USER_ID: owner } },
    },
  );
  return { ...exports, calls };
}

test("Studio actions use ChatGPT-bound dashboard grants only", () => {
  const read = "studio.list_briefs",
    write = "studio.write_copy";
  assert.equal(WRITE_VERBS.has(read), false);
  assert.equal(WRITE_VERBS.has(write), true);
  const uri = "https://chatgpt.com/connector_platform_oauth_redirect";
  for (const [action, scope] of [
    [read, "dashboard:read"],
    [write, "dashboard:write"],
    ["studio.check_incoming", "dashboard:read"],
    ["studio.import_incoming", "dashboard:write"],
  ]) {
    assert.equal(TOOL_SCOPES[action], scope);
    const allowed = (stored: string[]) =>
      matchesScope(scope, mcpAccess(stored).scopes);
    assert.ok(allowed(mcpGrant([scope], uri)));
    assert.ok(!allowed(mcpGrant(["social:prepare", "reels:read"], uri)));
    assert.ok(!allowed([scope, "*"]));
    assert.ok(!allowed(mcpGrant([scope], "https://example.org")));
  }
});

function checkScope(url: URL) {
  assert.equal(url.pathname, "/rest/v1/studio_posts");
  assert.equal(url.searchParams.get("owner_id"), "eq." + owner);
  assert.equal(url.searchParams.get("state"), "eq.draft");
  assert.equal(url.searchParams.get("shared"), "eq.true");
  assert.equal(
    url.searchParams.get("format"),
    "in.(photo,carousel,reel,threads)",
  );
}

test("reads only shared copy fields with a bounded cursor", async () => {
  const { listBriefs, calls } = fixture();
  await assert.rejects(listBriefs("another", {}), /Owner/);
  await assert.rejects(listBriefs(owner, { state: "published" }));
  assert.equal(calls.length, 0);
  const first = await listBriefs(owner, {});
  assert.equal(first.briefs.length, 10);
  assert.equal(first.next_cursor, first.briefs[9].id);
  const second = await listBriefs(owner, { cursor: first.next_cursor });
  assert.equal(second.next_cursor, null);
  for (const { url, method } of calls) {
    checkScope(url);
    assert.equal(method, "GET");
    assert.equal(
      url.searchParams.get("select"),
      "id,revision,account,format,campaign,brief,caption,scheduled_at",
    );
    assert.equal(url.searchParams.get("limit"), "11");
    assert.equal(url.searchParams.get("order"), "id.asc");
  }
  assert.equal(calls[1].url.searchParams.get("id"), "gt." + first.next_cursor);
});

test("caption return is a single guarded update that closes sharing", async () => {
  const { writeCopy, calls } = fixture();
  await assert.rejects(writeCopy("another", row), /Owner/);
  await assert.rejects(writeCopy(owner, { ...row, scheduled_at: null }));
  await assert.rejects(writeCopy(owner, { ...row, caption: "   " }));
  await assert.rejects(writeCopy(owner, { ...row, caption: "x".repeat(2201) }));
  assert.equal(calls.length, 0);
  assert.equal((await writeCopy(owner, row)).state, "draft");
  assert.equal(calls.length, 1);
  const { method, url, body } = calls[0];
  checkScope(url);
  assert.equal(method, "PATCH");
  assert.equal(url.searchParams.get("id"), "eq." + row.id);
  assert.equal(url.searchParams.get("revision"), "eq." + row.revision);
  assert.equal(url.searchParams.get("select"), "id");
  assert.deepEqual(Object.keys(body).sort(), [
    "caption",
    "revision",
    "shared",
    "updated_at",
  ]);
  assert.equal(body.caption, row.caption);
  assert.equal(body.shared, false);
  assert.notEqual(body.revision, row.revision);
  assert.ok(z.uuid().safeParse(body.revision).success);
  await assert.rejects(writeCopy(owner, row), /revision/);
  await assert.rejects(
    writeCopy(owner, { ...row, caption: "x".repeat(501) }),
    /500/,
  );
  assert.equal(
    calls[2].url.searchParams.get("format"),
    "in.(photo,carousel,reel)",
  );
});
