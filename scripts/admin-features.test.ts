import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as features from "../lib/admin-features";
import { adminChatOriginAllowed } from "../lib/admin-chat/model";

test("visits group equivalent paths without IDs, queries or fragments", () => {
  for (const [path, expected] of [
    ["/", "Home"],
    ["/today", "Today"],
    ["/network-marketing/app/leads/name?contact=private", "Leads"],
    ["/ai-business/events/123", "Events"],
    ["/events", "Events"],
    ["/testimonials/templates/abc", "Testimonials"],
    ["/personal/reels?reelAccount=private", "Reel bank"],
    ["/profile/ai-access#usage", "AI Access"],
  ] as const) {
    assert.equal(features.adminFeature(path), expected);
    assert.equal(features.adminFeature("/admin" + path), expected);
  }
  for (const path of [
    "/unknown",
    "/preview/abc",
    "/admin/events/not/a/route",
    "/personal/secret",
    "/api/admin/feature-visit",
  ])
    assert.equal(features.adminFeature(path), null);
});

test("only authenticated owner visits from Admin produce a metadata-only event", async () => {
  const { outputText } = ts.transpileModule(
    readFileSync("app/api/admin/feature-visit/route.ts", "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  );
  let signedIn = false;
  const writes: unknown[] = [];
  const mocks: Record<string, unknown> = {
    "@/lib/admin-features": features,
    "@/lib/admin-chat/model": { adminChatOriginAllowed },
    "@/lib/daily/server": {
      dailyOwner: async () => {
        if (!signedIn) throw Error();
        return "owner";
      },
    },
    "@/lib/auth/audit": {
      recordAudit: async (row: unknown) => writes.push({ ...(row as object) }),
    },
  };
  const bindings = {} as { POST: (req: Request) => Promise<Response> };
  vm.runInNewContext(outputText, {
    exports: bindings,
    Response,
    process: { env: {} },
    require: (name: string) => mocks[name],
  });
  const origin = "https://admin.whatelz.ai";
  const post = (body: string, from = origin) =>
    bindings.POST(
      new Request(origin + "/api/admin/feature-visit", {
        method: "POST",
        body,
        headers: { origin: from },
      }),
    );
  assert.equal((await post("Calendar")).status, 403);
  signedIn = true;
  assert.equal((await post("Calendar", "https://app.whatelz.ai")).status, 403);
  assert.equal((await post("/events/private")).status, 400);
  assert.equal((await post("Calendar")).status, 204);
  assert.deepEqual(writes, [
    {
      actorType: "user",
      actorId: "owner",
      action: "Calendar",
      resourceType: "admin_visit",
    },
  ]);
});
