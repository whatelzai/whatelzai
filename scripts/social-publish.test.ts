import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { z } from "zod";
test("prepared Instagram container binds owner and destination; manual drafts make no request", async () => {
  const source = readFileSync(
    new URL("../lib/social/publish.ts", import.meta.url),
    "utf8",
  );
  const testModule = { exports: {} as typeof import("../lib/social/publish") };
  const calls: string[] = [];
  const mocks: Record<string, unknown> = {
    "server-only": {},
    "../nm-mcp": await import("../lib/nm-mcp"),
    zod: { z },
    "@/lib/daily/crypto": {
      encryptSecret: (s: string) => s,
      decryptSecret: (s: string) => s,
    },
    "./server": {
      instagramPublisher: async () => ({ id: "123", token: "test" }),
    },
  };
  vm.runInNewContext(
    ts.transpile(source, {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    }),
    {
      module: testModule,
      exports: testModule.exports,
      require: (key: string) => mocks[key],
      URLSearchParams,
      AbortSignal,
      fetch: async (url: string) => {
        calls.push(url);
        return Response.json({ id: "456" });
      },
    },
  );
  const { preparePost, publishPost } = testModule.exports;
  await preparePost("owner", { destination: "xiaohongshu", text: "draft" });
  await assert.rejects(
    preparePost("owner", {
      destination: "instagram:elz.ming",
      text: "caption",
    }),
  );
  for (const handle of ["kingstonshuo", "whatelz.ai"]) {
    const preview = await preparePost("owner", {
      destination: "threads:" + handle,
      text: "draft",
    });
    assert.ok("manual" in preview && preview.manual);
  }
  assert.equal(calls.length, 0);
  const draft = await preparePost("owner", {
    destination: "instagram:elz.ming",
    text: "caption",
    imageUrl: "https://example.com/image.jpg",
  });
  assert.ok("ticket" in draft);
  await assert.rejects(publishPost("other", { ticket: draft.ticket }));
  assert.equal(calls.length, 1);
  assert.equal(
    (await publishPost("owner", { ticket: draft.ticket })).postId,
    "456",
  );
  assert.deepEqual(calls, [
    "https://graph.instagram.com/v25.0/123/media",
    "https://graph.instagram.com/v25.0/123/media_publish",
  ]);
});
