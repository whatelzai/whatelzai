import * as weosMcp from "../lib/weos-mcp";
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { createRequire } from "node:module";
import ts from "typescript";
import { isOwnerUser, isAdminRequest } from "../lib/admin-policy";
import * as mcpHost from "../lib/mcp-host";
import * as aiAccess from "../lib/auth/ai-access";
import { domainRoute } from "../lib/domain-routing";

const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const appOwner = { id: OWNER, role: "superadmin" };
const nodeRequire = createRequire(import.meta.url);
// Execute the actual server modules with controlled network/session dependencies.
function load(
  file: string,
  mocks: Record<string, unknown>,
  owner: string | undefined = OWNER,
) {
  const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  const code = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const testModule = {
    exports: {} as Record<string, (...args: unknown[]) => unknown>,
  };
  vm.runInNewContext(
    code,
    {
      module: testModule,
      exports: testModule.exports,
      require: (name: string) =>
        name === "@/lib/mcp-host"
          ? mcpHost
          : name in mocks
            ? mocks[name]
            : nodeRequire(name),
      Buffer,
      process: {
        env: {
          WHATELZ_OWNER_USER_ID: owner,
          WHATELZ_MCP_OWNER_EMAIL: "owner@example.test",
        },
      },
      URL,
      Headers,
      Response,
      Request,
      console,
    },
    { filename: file },
  );
  return testModule.exports;
}
function database(results: Record<string, { data: unknown; error?: unknown }>) {
  const calls: { table: string; key: string; value: unknown }[] = [];
  const insertedIds = new Set<string>();
  return {
    calls,
    insertedIds,
    client: {
      from(table: string) {
        const builder: Record<string, unknown> = {};
        for (const method of [
          "select",
          "eq",
          "is",
          "update",
          "upsert",
          "order",
          "limit",
        ])
          builder[method] = (key: string, value: unknown) => {
            calls.push({ table, key, value });
            return builder;
          };
        let duplicate = false;
        builder.insert = (row: { id: string }) => {
          calls.push({ table, key: "insert", value: row });
          duplicate = insertedIds.has(row.id);
          insertedIds.add(row.id);
          return builder;
        };
        builder.range = async () => results[table];
        builder.maybeSingle = async () => results[table];
        builder.single = async () =>
          duplicate ? { data: null, error: { code: "23505" } } : results[table];
        return builder;
      },
    },
  };
}
class MockResponse extends Response {
  cookies = { getAll: () => [], set: () => {} };
  static next() {
    return new MockResponse(null);
  }
  static rewrite(url: URL) {
    return new MockResponse(null, {
      headers: { "x-test-rewrite": url.toString() },
    });
  }
  static redirect(url: URL, status = 307) {
    return new MockResponse(null, {
      status,
      headers: { location: url.toString() },
    });
  }
  static json(body: unknown, init?: ResponseInit) {
    return new MockResponse(JSON.stringify(body), {
      ...init,
      headers: { "content-type": "application/json", ...init?.headers },
    });
  }
}
function ownerPolicy(owner: string | undefined) {
  return {
    isOwnerUser: (user: Parameters<typeof isOwnerUser>[0]) =>
      isOwnerUser(user, owner ?? ""),
    isAdminRequest,
  };
}
test("only the configured stable owner with a privileged stored role is authorized", () => {
  for (const role of ["admin", "superadmin"]) {
    assert.equal(isOwnerUser({ id: OWNER, role }, OWNER), true);
    assert.equal(isOwnerUser({ id: OTHER, role }, OWNER), false);
  }
  for (const role of ["unauthorized", "member", "manager", ""])
    assert.equal(isOwnerUser({ id: OWNER, role }, OWNER), false);
  for (const config of ["", "not-a-uuid", "owner@example.test", ` ${OWNER}`])
    assert.equal(isOwnerUser(appOwner, config), false);
  assert.equal(isOwnerUser(null, OWNER), false);
  assert.equal(
    isOwnerUser(
      { id: OTHER, role: "superadmin", ...{ user_metadata: { owner: OWNER } } },
      OWNER,
    ),
    false,
  );
});
test("API gates recognize admin paths on every host without classifying member paths as admin", () => {
  for (const path of [
    "/admin",
    "/admin/team",
    "/api/admin",
    "/api/admin/tokens",
  ])
    assert.equal(isAdminRequest("public", path), true);
  assert.equal(isAdminRequest("admin", "/team"), true);
  for (const path of [
    "/team",
    "/leads",
    "/calendar",
    "/administrator",
    "/api/administrator",
  ])
    assert.equal(isAdminRequest("app", path), false);
});
async function proxyResult({
  host = "admin.whatelz.ai",
  path = "/team",
  method = "GET",
  signedIn = true,
  owner = OWNER as string | undefined,
  account = appOwner as typeof appOwner | null,
  error = null as unknown,
  confirmed = true,
  assigned = true,
  assignmentError = false,
} = {}) {
  const db = database({ users: { data: account, error } });
  const exports = load(
    "proxy.ts",
    {
      "@supabase/ssr": {
        createServerClient: () => ({
          auth: {
            getUser: async () => ({
              data: {
                user: signedIn
                  ? {
                      id: "auth-provider-id",
                      email_confirmed_at: confirmed ? "2026-10-19" : null,
                      user_metadata: { role: "superadmin", id: OWNER },
                    }
                  : null,
              },
            }),
          },
        }),
      },
      "next/server": { NextResponse: MockResponse },
      "@/lib/weos-mcp": weosMcp,
      "@/lib/auth/redirect": { authCookieOptions: () => ({}) },
      "@/lib/admin-policy": ownerPolicy(owner),
      "@/lib/supabase-server": { supabaseAdmin: db.client },
      "@/lib/domain-routing": { domainRoute },
      "@/lib/weos-role-server": { storedWeosRole: async () => "torch" },
      "@/lib/team-assignment": {
        hasTeamAssignment: async () => {
          if (assignmentError) throw Error("Assignment unavailable");
          return assigned;
        },
      },
    },
    owner,
  );
  const request = {
    url: `https://${host}${path}`,
    headers: new Headers({ host }),
    nextUrl: new URL(`https://${host}${path}`),
    method,
    cookies: { getAll: () => [], get: () => undefined, set: () => {} },
  };
  return {
    response: (await exports.default(request)) as Response,
    calls: db.calls,
  };
}
test("proxy denies other admins on GET, HEAD, RSC-style POST and direct preview admin paths", async () => {
  for (const method of ["GET", "HEAD", "POST"]) {
    const { response } = await proxyResult({
      method,
      account: { id: OTHER, role: "superadmin" },
    });
    assert.equal(response.status, 403);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  }
  assert.equal(
    (
      await proxyResult({
        host: "preview.vercel.app",
        path: "/admin/team",
        account: { id: OTHER, role: "admin" },
      })
    ).response.status,
    403,
  );
});
test("proxy fails closed for missing owner config, demotion, unverified sessions and lookup errors", async () => {
  assert.equal((await proxyResult({ owner: "" })).response.status, 403);
  assert.equal(
    (await proxyResult({ account: { id: OWNER, role: "unauthorized" } }))
      .response.status,
    403,
  );
  assert.equal((await proxyResult({ account: null })).response.status, 403);
  assert.equal(
    (await proxyResult({ error: { message: "lookup failed" } })).response
      .status,
    403,
  );
  assert.equal((await proxyResult({ confirmed: false })).response.status, 307);
  assert.equal((await proxyResult({ signedIn: false })).response.status, 307);
});
test("owner session is mapped through supabase_auth_user_id before admin rewrite", async () => {
  const { response, calls } = await proxyResult();
  assert.equal(response.status, 200);
  assert.equal(
    response.headers.get("x-test-rewrite"),
    "https://admin.whatelz.ai/admin/team",
  );
  assert.ok(
    calls.some(
      (c) =>
        c.key === "supabase_auth_user_id" && c.value === "auth-provider-id",
    ),
  );
});
test("app never serves admin APIs, even for the owner", async () => {
  for (const host of ["whatelz.ai", "app.whatelz.ai", "admin.whatelz.ai"])
    for (const method of ["GET", "POST"]) {
      assert.equal(
        (
          await proxyResult({
            host,
            path: "/api/admin/tokens",
            method,
            signedIn: false,
          })
        ).response.status,
        host === "app.whatelz.ai" ? 404 : 401,
      );
      assert.equal(
        (
          await proxyResult({
            host,
            path: "/api/admin/tokens",
            method,
            account: { id: OTHER, role: "admin" },
          })
        ).response.status,
        host === "app.whatelz.ai" ? 404 : 403,
      );
      assert.equal(
        (await proxyResult({ host, path: "/api/admin/tokens", method }))
          .response.status,
        host === "app.whatelz.ai" ? 404 : 200,
      );
    }
});
test("member login and shared app navigation do not require ownership", async () => {
  for (const path of ["/team", "/leads", "/calendar"])
    assert.equal(
      (
        await proxyResult({
          host: "app.whatelz.ai",
          path,
          account: { id: OTHER, role: "unauthorized" },
        })
      ).response.status,
      200,
    );
  for (const path of ["/auth/google", "/auth/callback", "/sign-in"])
    assert.equal(
      (await proxyResult({ path, signedIn: false })).response.status,
      200,
    );
});
test("session API wrapper independently denies foreign admins without invoking the handler", async () => {
  for (const account of [
    appOwner,
    { id: OTHER, role: "admin" },
    { id: OWNER, role: "unauthorized" },
    null,
  ]) {
    const db = database({ users: { data: account } });
    const exports = load("lib/auth/withAuth.ts", {
      "next/server": { NextResponse: MockResponse },
      "@/lib/auth/server": {
        auth: async () => ({ userId: account?.id ?? null }),
      },
      "./tokens": {},
      "./scopes": {},
      "./audit": {},
      "@/lib/rate-limit": {},
      "@/lib/admin-policy": ownerPolicy(OWNER),
      "@/lib/supabase-server": { supabaseAdmin: db.client },
    });
    let invoked = false;
    const wrapped = exports.withSessionAdmin(async () => {
      invoked = true;
      return new Response("ok");
    }) as (req: Request) => Promise<Response>;
    const response = await wrapped(
      new Request("https://whatelz.ai/api/admin/tokens"),
    );
    assert.equal(
      response.status,
      account === appOwner ? 200 : account ? 403 : 401,
    );
    assert.equal(invoked, account === appOwner);
  }
});
test("Server Action helper independently checks verified auth mapping and owner role", async () => {
  for (const account of [
    appOwner,
    { id: OTHER, role: "superadmin" },
    { id: OWNER, role: "unauthorized" },
  ]) {
    const db = database({ users: { data: account } });
    const exports = load("lib/users.ts", {
      "server-only": {},
      react: { cache: (fn: unknown) => fn },
      "./admin-policy": ownerPolicy(OWNER),
      "./supabase-server": { supabaseAdmin: db.client },
      "./supabase/auth-server": {
        getVerifiedAuthUser: async () => ({ id: "verified-auth-id" }),
      },
    });
    if (account === appOwner) await exports.requireAdmin();
    else
      await assert.rejects(
        async () => exports.requireAdmin(),
        /Owner access required/,
      );
    assert.ok(
      db.calls.some(
        (c) =>
          c.key === "supabase_auth_user_id" && c.value === "verified-auth-id",
      ),
    );
  }
});
test("active MCP credentials require current owner binding, stored privilege and expiry", async () => {
  const baseToken = {
    id: "token",
    user_id: OWNER,
    expires_at: null,
    scopes: ["blog:read"],
  };
  for (const [token, account, allowed] of [
    [baseToken, appOwner, true],
    [{ ...baseToken, user_id: OTHER }, { id: OTHER, role: "admin" }, false],
    [baseToken, { id: OWNER, role: "unauthorized" }, false],
    [{ ...baseToken, expires_at: "2020-01-01" }, appOwner, false],
    [baseToken, null, false],
  ] as const) {
    const db = database({
      auth_tokens: { data: token },
      users: { data: account },
    });
    const exports = load("lib/auth/tokens.ts", {
      "@/lib/auth/scopes": await import("../lib/auth/scopes"),
      "@/lib/auth/mcp-owner": { isMcpOwner: async () => account === appOwner },
      "@/lib/admin-policy": ownerPolicy(OWNER),
      "@/lib/supabase-server": { supabaseAdmin: db.client },
    });
    assert.equal(
      !!(await exports.findActiveToken("whz_example", "mcp")),
      allowed,
    );
  }
});

test("AI session listing and revocation are owner scoped and require a same-origin POST", async () => {
  const id = "33333333-3333-4333-8333-333333333333";
  const origin = "https://admin.whatelz.ai";
  const sessions = { data: [] as unknown, count: 0 };
  const db = database({ auth_tokens: sessions });
  let user: typeof appOwner | null = appOwner;
  const server = load("lib/auth/ai-access-server.ts", {
    "server-only": {},
    "@/lib/users": { ensureUserRow: async () => user },
    "./mcp-owner": { isMcpOwner: async () => user === appOwner },
    "./ai-access": aiAccess,
    "@/lib/supabase-server": { supabaseAdmin: db.client },
  });
  const events: { actorId: string; resourceId: string; action: string }[] = [];
  const route = load("app/api/admin/tokens/[id]/revoke/route.ts", {
    "next/server": { NextResponse: MockResponse },
    "@/lib/auth/ai-access-server": server,
    "@/lib/supabase-server": { supabaseAdmin: db.client },
    "@/lib/auth/audit": {
      recordAudit: (event: (typeof events)[number]) => events.push(event),
    },
    "@/lib/rate-limit": { getClientIp: () => "127.0.0.1" },
  });
  const revoke = async (from: string, target = id) => {
    const response = (await route.POST(
      new Request(origin + "/api/admin/tokens/" + target + "/revoke", {
        method: "POST",
        headers: from ? { origin: from } : {},
      }),
      { params: Promise.resolve({ id: target }) },
    )) as Response;
    return response.status;
  };
  for (user of [null, { ...appOwner, id: OTHER }]) {
    assert.equal(await server.accessOwner(), null);
    assert.equal(await revoke(origin), 403);
  }
  user = appOwner;
  assert.equal(await revoke(""), 403);
  assert.equal(await revoke("https://example.test"), 403);
  assert.equal(await revoke(origin, "bad-id"), 400);
  assert.equal(db.calls.length, 0);
  await server.loadSessions(await server.accessOwner());
  assert.ok(db.calls.some((c) => c.key === "user_id" && c.value === OWNER));
  assert.ok(db.calls.every((c) => !String(c.key).includes("token_hash")));
  db.calls.length = 0;
  sessions.data = { id, name: "Fixture" };
  assert.equal(await revoke(origin), 200);
  assert.ok(db.calls.some((c) => c.key === "user_id" && c.value === OWNER));
  assert.ok(db.calls.some((c) => c.key === "id" && c.value === id));
  assert.ok(db.calls.some((c) => c.key === "revoked_at" && c.value === null));
  sessions.data = null;
  assert.equal(await revoke(origin), 404);
  assert.equal(events.length, 1);
  assert.equal(events[0].action, "tokens:revoke");
  assert.equal(events[0].actorId, OWNER);
  assert.equal(events[0].resourceId, id);
});

test("one-click OAuth consent binds the signed-in owner to the permissions shown", async (t) => {
  const client = await import("../lib/auth/oauth-client");
  const scopes = await import("../lib/auth/scopes");
  const secret = "consent-fixture";
  const host = "admin.whatelz.ai";
  const origin = "https://" + host;
  const url = origin + "/oauth/authorize";
  let redirect_uri = "https://example.test/private-callback?key=private-value";
  const chat = "https://chatgpt.com/connector/oauth/test-fixture";
  const client_id = client.registerClient(secret, "Notes & Co", [
    redirect_uri,
    chat,
  ]);
  const { createHash, randomBytes } = await import("node:crypto");
  const db = database({
    system_config: { data: { value: secret } },
    users: { data: appOwner },
    auth_tokens: { data: { id: "issued-token" } },
  });
  let owner = true;
  let userId = OWNER;
  const audits: { action: string; payload: Record<string, unknown> }[] = [];
  const shared = {
    "next/server": await import("next/server"),
    "@/lib/auth/ai-access": aiAccess,
    "@/lib/supabase-server": { supabaseAdmin: db.client },
    "@/lib/auth/mcp-owner": { isMcpOwner: async () => owner },
    "@/lib/auth/scopes": scopes,
  };
  const route = load("app/api/oauth/authorize/route.ts", {
    ...shared,
    "@/lib/auth/oauth-client": client,
    "@/lib/auth/oauth-consent": await import("../lib/auth/oauth-consent"),
    "@/lib/cimd": await import("../lib/cimd"),
    "@/lib/auth/server": { auth: async () => ({ userId }) },
    "@/lib/users": {
      ensureUserRow: async () => ({
        ...appOwner,
        id: userId,
        email: "owner@example.test",
      }),
    },
  });
  const token = load("app/api/oauth/token/route.ts", {
    ...shared,
    "@/lib/auth/tokens": {
      generateToken: () => "test",
      hashToken: () => "hash",
    },
    "@/lib/auth/audit": {
      recordAudit: (event: (typeof audits)[number]) => audits.push(event),
    },
    "@/lib/rate-limit": { getClientIp: () => "127.0.0.1" },
  });
  const get = (scope?: string, verifier = "v".repeat(43)) => {
    const query = new URLSearchParams({
      client_id,
      redirect_uri,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
      response_type: "code",
      state: "test&state",
    });
    if (scope !== undefined) query.set("scope", scope);
    return route.GET(
      new Request(url + "?" + query, { headers: { host } }),
    ) as Promise<Response>;
  };
  const post = (form: Record<string, string>, from = origin) =>
    route.POST(
      new Request(url, {
        method: "POST",
        headers: { host, origin: from },
        body: new URLSearchParams(form),
      }),
    ) as Promise<Response>;
  const readConsent = (html: string) => {
    const value = html.match(/name="consent"\s+value="([^"]+)"/)?.[1];
    assert.ok(value);
    return value;
  };
  for (const [requested, expected] of [
    [undefined, scopes.mcpAccess(scopes.SAFE_DEFAULT_SCOPES).scopes],
    ["*", scopes.mcpAccess(scopes.SAFE_DEFAULT_SCOPES).scopes],
    ["* docs:read newsletter:send docs:read", ["docs:read"]],
    ["docs:read docs:write tokens:manage", ["docs:read", "docs:write"]],
  ] as const) {
    if (requested?.includes("docs:read")) redirect_uri = chat;
    const code_verifier = randomBytes(32).toString("base64url");
    const page = await get(requested, code_verifier);
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /Notes &amp; Co/);
    assert.match(html, /owner@example\.test/);
    assert.equal(html.match(/<button\b/g)?.length, 1);
    assert.match(html, />\s*Authorize\s*<\/button>/);
    assert.match(html, /<a\b[^>]*>\s*Cancel\s*<\/a>/);
    assert.doesNotMatch(
      html,
      /type="checkbox"|<script\b|docs:read|tokens:manage/,
    );
    assert.match(html, /Detect automatically/);
    const manual = requested === "*";
    const result = await post(
      manual
        ? { consent: readConsent(html), provider: "Grok Bot" }
        : { consent: readConsent(html) },
    );
    assert.equal(result.status, 303);
    const callback = new URL(result.headers.get("location")!);
    assert.equal(callback.origin, new URL(redirect_uri).origin);
    assert.equal(callback.pathname, new URL(redirect_uri).pathname);
    if (redirect_uri !== chat)
      assert.equal(callback.searchParams.get("key"), "private-value");
    assert.equal(callback.searchParams.get("state"), "test&state");
    const code = callback.searchParams.get("code");
    assert.ok(code);
    const exchange = () =>
      token.POST(
        new Request(origin + "/oauth/token", {
          method: "POST",
          headers: { host },
          body: new URLSearchParams({
            code,
            code_verifier,
            client_id,
            redirect_uri,
            client_name: "Untrusted replacement",
            provider: "Untrusted replacement",
          }),
        }),
      ) as Promise<Response>;
    const issued = await exchange();
    assert.equal(issued.status, 200);
    assert.deepEqual(
      (await issued.json()).scope.split(" ").sort(),
      [...expected].sort(),
    );
    const audit = audits.at(-1)!;
    assert.equal(audit.action, "tokens:issue:oauth");
    assert.equal(audit.payload.app, "Notes & Co");
    assert.equal(audit.payload.registration, "DCR");
    assert.equal(audit.payload.provider, manual ? "Grok Bot" : "Notes & Co");
    assert.equal(audit.payload.providerSource, manual ? "owner" : "consent");
    const issuedRow = db.calls
      .filter((c) => c.key === "insert" && c.table === "auth_tokens")
      .at(-1)?.value as { name: string };
    assert.equal(
      scopes.mcpAccess((issuedRow as unknown as { scopes: string[] }).scopes)
        .workspace,
      redirect_uri === chat ? "Personal + NM Business" : "NM Business only",
    );
    assert.ok(issuedRow.name.endsWith(" · " + audit.payload.provider));
    assert.doesNotMatch(
      issuedRow.name,
      /private-callback|private-value|Untrusted replacement/,
    );
    assert.equal(audit.payload.callbackHost, new URL(redirect_uri).host);
    assert.equal(audit.payload.metadataHost, null);
    assert.doesNotMatch(
      JSON.stringify(audit),
      /private-callback|private-value|Untrusted replacement/,
    );
    assert.ok(!JSON.stringify(audit).includes(client_id));
    const replay = await exchange();
    assert.equal(replay.status, 400);
    assert.deepEqual(await replay.json(), { error: "invalid_grant" });
    assert.equal(audits.length, db.insertedIds.size);
  }
  assert.equal(db.insertedIds.size, 4);
  for (const id of db.insertedIds)
    assert.match(id, /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/);
  for (const invalid of ["unrecognized", "newsletter:send tokens:manage"]) {
    const page = await get(invalid);
    assert.doesNotMatch(await page.text(), /name="consent"|<button\b/);
  }
  const html = await (await get("docs:read")).text();
  assert.match(html, /View documents/);
  assert.doesNotMatch(html, /Edit documents|Delete documents/);
  const consent = readConsent(html);
  const changed = (consent[0] === "a" ? "b" : "a") + consent.slice(1);
  for (const denied of [
    await post({}),
    await post({ consent: changed }),
    await post({ consent, scope: "newsletter:send" }),
    await post({ consent, scope_owner: "*" }),
    await post({ consent, provider: "arbitrary name" }),
    await post({ consent }, "https://example.test"),
  ]) {
    assert.equal(denied.status, 400);
    assert.equal(denied.headers.has("location"), false);
  }
  userId = OTHER;
  assert.equal((await post({ consent })).status, 400);
  userId = OWNER;
  const later = Date.now() + 11 * 60_000;
  const clock = t.mock.method(Date, "now", () => later);
  assert.equal((await post({ consent })).status, 400);
  clock.mock.restore();
  owner = false;
  assert.doesNotMatch(await (await get()).text(), /name="consent"/);
  assert.equal((await post({ consent })).headers.has("location"), false);
});

test("OAuth code redemption rechecks the current owner before issuing credentials", async () => {
  const crypto = nodeRequire("node:crypto") as typeof import("node:crypto");
  const secret = "test-only-signing-secret";
  const verifier = "test-only-pkce-verifier";
  const challenge = crypto
    .createHash("sha256")
    .update(verifier)
    .digest("base64url");
  for (const account of [
    appOwner,
    { id: OTHER, role: "superadmin" },
    { id: OWNER, role: "unauthorized" },
    null,
  ]) {
    const db = database({
      users: { data: account },
      system_config: { data: { value: secret } },
      auth_tokens: { data: { id: "issued-token" } },
    });
    const exports = load("app/api/oauth/token/route.ts", {
      "@/lib/auth/ai-access": aiAccess,
      "@/lib/auth/mcp-owner": { isMcpOwner: async () => account === appOwner },
      "next/server": { NextResponse: MockResponse },
      "@/lib/admin-policy": ownerPolicy(OWNER),
      "@/lib/supabase-server": { supabaseAdmin: db.client },
      "@/lib/auth/tokens": {
        generateToken: () => "whz_test_only",
        hashToken: () => "hash",
      },
      "@/lib/auth/audit": { recordAudit: async () => {} },
      "@/lib/rate-limit": { getClientIp: () => "127.0.0.1" },
      "@/lib/auth/scopes": await import("../lib/auth/scopes"),
    });
    const payload = `${challenge}.S256.${Math.floor(Date.now() / 1000)}.${account?.id ?? OWNER}`;
    const sig = crypto
      .createHmac("sha256", secret)
      .update(payload)
      .digest("hex")
      .slice(0, 32);
    const code = `${Buffer.from(payload).toString("base64url")}.${sig}`;
    const response = (await exports.POST(
      new Request("https://admin.whatelz.ai/api/oauth/token", {
        headers: { host: "admin.whatelz.ai" },
        method: "POST",
        body: new URLSearchParams({ code, code_verifier: verifier }),
      }),
    )) as Response;
    assert.equal(response.status, account === appOwner ? 400 : 401);
    assert.equal(
      db.calls.some((c) => c.table === "auth_tokens"),
      false,
    );
  }
});

test("legacy MCP rejects unbound secrets and narrow credentials; owner full-scope tokens work", async () => {
  const file = "app/api/mcp/function/route.ts";
  const imports = ts.preProcessFile(
    readFileSync(new URL(`../${file}`, import.meta.url), "utf8"),
  ).importedFiles;
  const mocks: Record<string, unknown> = Object.fromEntries(
    imports.map((i) => [i.fileName, {}]),
  );
  for (const [bearer, credential, expected] of [
    ["old-shared-secret", null, 401],
    ["whz_scoped", { scopes: ["blog:read"] }, 401],
    ["whz_owner", { id: "legacy", scopes: ["*"] }, 200],
  ] as const) {
    const touches: string[] = [];
    const exports = load(file, {
      ...mocks,
      "next/server": {
        NextResponse: MockResponse,
        after: (task: () => void) => task(),
      },
      "@/lib/auth/tokens": {
        findActiveToken: async () => credential,
        touchTokenUsage: (id: string) => touches.push(id),
      },
      "@/lib/auth/scopes": await import("../lib/auth/scopes"),
    });
    const response = (await exports.POST(
      new Request("https://admin.whatelz.ai/api/mcp/function", {
        method: "POST",
        headers: {
          host: "admin.whatelz.ai",
          Authorization: `Bearer ${bearer}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
      }),
    )) as Response;
    assert.equal(response.status, expected);
    assert.deepEqual(touches, expected === 200 ? ["legacy"] : []);
  }
});

test("unassigned app users see a pending page and cannot execute page actions", async () => {
  for (const path of ["/", "/leads", "/calendar", "/profile", "/resources"]) {
    const { response } = await proxyResult({
      host: "app.whatelz.ai",
      path,
      assigned: false,
    });
    assert.equal(response.status, 307);
    assert.equal(
      response.headers.get("location"),
      "https://app.whatelz.ai/pending-assignment",
    );
  }
  for (const path of ["/leads", "/pending-assignment"])
    assert.equal(
      (
        await proxyResult({
          host: "app.whatelz.ai",
          path,
          method: "POST",
          assigned: false,
        })
      ).response.status,
      403,
    );
  assert.equal(
    (
      await proxyResult({
        host: "app.whatelz.ai",
        path: "/pending-assignment",
        assigned: false,
      })
    ).response.status,
    200,
  );
  assert.equal(
    (
      await proxyResult({
        host: "app.whatelz.ai",
        path: "/leads",
        assignmentError: true,
      })
    ).response.status,
    503,
  );
});

test("Admin and weOS MCP use isolated handlers and skip browser redirects", async () => {
  for (const path of [
    "/mcp",
    "/api/mcp/whatelz",
    "/api/mcp/function",
    "/.well-known/mcp",
    "/.well-known/oauth-protected-resource/mcp",
    "/api/oauth/token",
  ]) {
    for (const host of [
      "whatelz.ai",
      "www.whatelz.ai",
      "app.whatelz.ai",
      "preview.vercel.app",
      "admin.whatelz.ai.example.org",
    ]) {
      const { response } = await proxyResult({
        host,
        path,
        method: "POST",
        signedIn: false,
      });
      const op = host === "app.whatelz.ai" && weosMcp.operation(path);
      if (op) {
        assert.equal(
          response.headers.get("x-test-rewrite"),
          "https://app.whatelz.ai/api/weos-mcp/" + op,
        );
      } else assert.equal(response.status, 404);
      assert.equal(response.headers.has("location"), false);
    }
    const { response } = await proxyResult({ path, signedIn: false });
    assert.equal(response.status, 200);
    assert.equal(response.headers.has("location"), false);
  }
});

test("compact MCP uses the same scopes, handlers and audit identity as direct calls", async () => {
  const file = "app/mcp/route.ts";
  const imports = ts.preProcessFile(
    readFileSync(new URL("../" + file, import.meta.url), "utf8"),
  ).importedFiles;
  const mocks = Object.fromEntries(imports.map((i) => [i.fileName, {}]));
  const scopes = ["docs:read"];
  const audit: string[] = [];
  const usage: { action: string; payload: { ok: boolean; audit: boolean } }[] =
    [];
  const hints: unknown[] = [];
  let writes = 0;
  const mutations: unknown[][] = [];
  const record =
    (op: string) =>
    async (...args: unknown[]) => {
      mutations.push([op, ...args]);
      return {
        published: true,
        status: "approved",
        quote: "quote",
        author_email: "private",
      };
    };
  const actions = await import("../lib/mcp-actions");
  const { z } = await import("zod");

  const route = load(file, {
    ...mocks,
    zod: await import("zod"),
    "@/lib/mcp-actions": actions,
    "@/lib/studio/incoming": {
      incomingSchema: z.strictObject({}),
      lookupSchema: z.strictObject({}),
    },
    "@/lib/mcp-usage": await import("../lib/mcp-usage"),
    "@/lib/event-quotes": {
      publicQuotesWithEvents: async (
        rows: unknown[],
        eventId?: string,
        id?: string,
      ) => {
        const { publicQuote } = await import("../lib/nm-mcp");
        return !eventId && (!id || id === "example")
          ? rows.map(publicQuote).filter(Boolean)
          : [];
      },
    },
    "@/lib/testimonials": {
      listPublicTestimonials: async () => [
        {
          published: true,
          status: "approved",
          quote: "public",
          author_email: "private",
        },
        { published: false, status: "pending", quote: "private" },
      ],
      setTestimonialHeadline: record("headline"),
      setTestimonialKeywords: record("keywords"),
      setTestimonialFeatured: record("featured"),
    },
    "@/lib/nm-mcp": await import("../lib/nm-mcp"),
    "@/lib/mcp-compact": await import("../lib/mcp-compact"),
    "@/lib/auth/scopes": await import("../lib/auth/scopes"),
    "@/lib/auth/ai-access": aiAccess,
    "next/server": {
      NextResponse: MockResponse,
      after: (task: () => void) => task(),
    },
    "@/lib/auth/tokens": {
      findActiveToken: async () => ({ scopes, id: "test", user_id: OWNER }),
      touchTokenUsage: async () => {},
    },
    "@/lib/rate-limit": {
      getClientIp: () => "",
      checkTokenRateLimit: () => ({ allowed: true }),
    },
    "@/lib/auth/audit": {
      recordAudit: (
        event: (typeof usage)[number] & { resourceType: string },
      ) =>
        event.resourceType === "mcp_usage"
          ? usage.push(event)
          : event.action === "mcp:client"
            ? hints.push(event)
            : audit.push(event.action),
    },
    "@/lib/website-docs": {
      VALID_SLUGS: ["TEST"],
      listDocs: async () => ["TEST"],
      appendSection: async () => ++writes,
      patchSection: record("patch"),
      renameSection: record("rename"),
      moveSection: record("move"),
      trashDoc: record("trash"),
      restoreDoc: record("restore"),
    },
  });
  async function request(method: string, params: unknown) {
    const res = (await route.POST(
      new Request("https://admin.whatelz.ai/mcp", {
        method: "POST",
        headers: { host: "admin.whatelz.ai", authorization: "Bearer test" },
        body: JSON.stringify({ id: 1, jsonrpc: "2.0", method, params }),
      }),
    )) as Response;
    return res.json();
  }
  const call = (name: string, args: unknown = {}) =>
    request("tools/call", { name, arguments: args });
  const content = (response: { result: { content: { text: string }[] } }) =>
    JSON.parse(response.result.content[0].text);
  for (const name of ["Claude Code/1.2.3 private-details", "unmatched", null])
    await request("initialize", { clientInfo: { name } });
  assert.deepEqual(JSON.parse(JSON.stringify(hints)), [
    {
      tokenId: "test",
      actorType: "token",
      actorId: "test",
      action: "mcp:client",
      payload: { app: "Claude Code" },
    },
  ]);
  const list = await request("tools/list", {});
  assert.deepEqual(
    list.result.tools.map((t: { name: string }) => t.name),
    ["discover", "read", "write"],
  );
  assert.deepEqual(content(await call("discover")).write, []);
  assert.deepEqual(
    content(await call("read", { action: "list_docs", arguments: {} })),
    content(await call("list_docs")),
  );
  const args = {
    action: "append_section",
    arguments: { doc_slug: "TEST", heading: "a", content: "b" },
  };
  assert.equal((await call("write", args)).error.code, -32001);
  assert.equal(writes, 0);
  assert.deepEqual(
    usage.map((e) => [e.action, e.payload.ok, e.payload.audit]),
    [
      ["discover", true, true],
      ["list_docs", true, false],
      ["list_docs", true, false],
      ["append_section", false, false],
    ],
  );
  await call("read", { action: "list_docs", arguments: {}, audit: true });
  assert.equal(usage.at(-1)?.payload.audit, true);
  assert.equal(usage.at(-1)?.payload.ok, true);
  scopes.push("*");
  for (const action of [
    "append_section",
    "social_prepare_post",
    "delete_doc",
    "newsletter.send_issue",
    "constructor",
    "describe_tools",
    "__proto__",
  ]) {
    assert.equal((await call("read", { ...args, action })).error.code, -32602);
  }
  assert.equal(
    (await call("write", { action: "list_docs", arguments: {} })).error.code,
    -32602,
  );
  assert.equal(
    (await call("write", { action: "append_section" })).error.code,
    -32602,
  );
  assert.equal(
    (await call("discover", { query: "newsletter", limit: 9 })).error.code,
    -32602,
  );
  assert.equal(
    content(await call("discover", { query: "events", limit: 1 })).matches
      .length,
    1,
  );
  assert.equal(
    content(await call("discover", { action: "append_section" })).group,
    "write",
  );
  assert.equal(writes, 0);
  await call("write", args);
  assert.equal(writes, 1);
  assert.deepEqual(audit, ["append_section"]);
  const groups = content(await call("discover"));
  const full = content(await call("describe_tools")).tools;
  for (const name of [
    "landing.list_sections",
    "landing.get_section",
    "landing.update_section",
    "hackathons.list",
    "service_events.list",
  ])
    assert.ok(!full.some((t: { name: string }) => t.name === name));
  assert.deepEqual(
    [...groups.read, ...groups.write].sort(),
    Object.keys(actions.TOOL_SCOPES).sort(),
  );
  for (const alias of [
    "patch_section",
    "rename_section",
    "move_section",
    "restore_doc",
    "trash_doc",
    "testimonials.get",
    "testimonials.list_public",
    "testimonials.list_all",
    "testimonials.set_headline",
    "testimonials.set_keywords",
    "testimonials.set_featured",
  ]) {
    assert.ok(!full.some((t: { name: string }) => t.name === alias));
    assert.ok(
      full.some(
        (t: { name: string }) => t.name === actions.canonicalAction(alias),
      ),
    );
  }
  const write = (action: string, input: unknown) =>
    call("write", { action, arguments: input });
  const doc = { doc_slug: "TEST" };
  const section = { ...doc, heading: "a", expected_version: 2 };
  for (const listAction of [
    "testimonials.list",
    "testimonials.list_all",
    "testimonials.list_public",
  ]) {
    assert.deepEqual(
      content(await call("read", { action: listAction, arguments: {} })),
      [{ quote: "public" }],
    );
    assert.deepEqual(content(await call(listAction)), [{ quote: "public" }]);
  }
  assert.deepEqual(
    content(await call("testimonials.list", { id: "example" })),
    [{ quote: "public" }],
  );
  assert.deepEqual(content(await call("testimonials.get", { id: "example" })), {
    quote: "public",
  });
  assert.equal(
    content(
      await call("read", {
        action: "testimonials.get",
        arguments: { id: "hidden" },
      }),
    ),
    null,
  );
  assert.equal((await call("testimonials.get")).error.code, -32602);
  for (const [action, input] of [
    ["update_section", { ...section, new_heading: "b", new_position: 1 }],
    ["update_section", { ...doc, heading: "a", content: "b" }],
    ["patch_section", { ...section, new_position: 1 }],
    ["set_doc_status", { ...doc, status: "deleted" }],
    ["trash_doc", { ...doc, status: "active" }],
    ["testimonials.update", { id: "a", featured: true, headline: "b" }],
    ["testimonials.update", { id: "a", featured: "false" }],
    ["testimonials.set_featured", { id: "a", headline: "b" }],
  ] as const)
    assert.equal((await write(action, input)).error.code, -32602);
  assert.equal(mutations.length, 0);
  await call("update_section", {
    ...section,
    content: "text",
    captured_by: "test",
  });
  await write("rename_section", { ...section, new_heading: "b" });
  await call("move_section", { ...section, new_position: 0 });
  await write("set_doc_status", { ...doc, status: "trashed" });
  await call("restore_doc", doc);
  assert.deepEqual(mutations, [
    ["patch", "TEST", "a", "text", 2, "test"],
    ["rename", "TEST", "a", "b", 2],
    ["move", "TEST", "a", 0, 2],
    ["trash", "TEST"],
    ["restore", "TEST"],
  ]);
  assert.deepEqual(
    usage.slice(-5).map((e) => e.action),
    [
      "update_section",
      "update_section",
      "update_section",
      "set_doc_status",
      "set_doc_status",
    ],
  );
  assert.deepEqual(audit.slice(-5), [
    "update_section",
    "rename_section",
    "move_section",
    "set_doc_status",
    "restore_doc",
  ]);
  mutations.length = 0;
  const change = "testimonials.update";
  const updateSchema = async () =>
    JSON.stringify(
      content(await call("discover", { action: change })).inputSchema,
    );
  scopes.splice(0, scopes.length, "testimonials:feature");
  assert.match(await updateSchema(), /featured/);
  assert.doesNotMatch(await updateSchema(), /headline|keywords/);
  assert.equal(
    (await write(change, { id: "ID", headline: "text" })).error.code,
    -32001,
  );
  assert.equal(
    (await call("testimonials.set_keywords", { id: "ID", keywords: [] })).error
      .code,
    -32001,
  );
  assert.equal(
    (await write(change, { id: "ID", featured: false, headline: "text" })).error
      .code,
    -32602,
  );
  assert.deepEqual(
    content(await write(change, { id: "ID", featured: false })),
    { quote: "quote" },
  );
  scopes.splice(0, scopes.length, "testimonials:write");
  assert.doesNotMatch(await updateSchema(), /featured/);
  assert.match(await updateSchema(), /headline/);
  assert.equal(
    (await write(change, { id: "ID", featured: true })).error.code,
    -32001,
  );
  assert.equal(
    (await call("testimonials.set_featured", { id: "ID", featured: false }))
      .error.code,
    -32001,
  );
  await write(change, { id: "ID", keywords: ["patient"] });
  await call("testimonials.set_headline", { id: "ID", headline: "" });
  assert.deepEqual(mutations, [
    ["featured", "ID", false],
    ["keywords", "ID", ["patient"]],
    ["headline", "ID", ""],
  ]);
  const policy = await import("../lib/auth/scopes");
  scopes.splice(0, scopes.length, ...policy.mcpAccess(["*"]).scopes);
  await request("initialize", { clientInfo: { name: "ChatGPT" } });
  assert.equal((await call("list_docs")).error.code, -32001);
  assert.equal(
    (await call("read", { action: "list_docs", arguments: {} })).error.code,
    -32001,
  );
  assert.equal((await call("write", args)).error.code, -32001);
  assert.equal(writes, 1);
  assert.ok(!content(await call("discover")).read.includes("list_docs"));
  assert.ok(
    !content(await call("describe_tools")).tools.some(
      (tool: { name: string }) => tool.name === "list_docs",
    ),
  );

  assert.deepEqual(
    [...groups.read, ...groups.write, "describe_tools"].sort(),
    full.map((t: { name: string }) => t.name).sort(),
  );
  assert.ok(
    JSON.stringify(list.result.tools).length < JSON.stringify(full).length / 10,
  );
});

test("Whatelz MCP needs the verified configured mailbox and the same privileged owner", async () => {
  const account = { ...appOwner, supabase_auth_user_id: "verified-id" };
  const verified = {
    id: "verified-id",
    email: "Owner@EXAMPLE.test",
    email_confirmed_at: "2026-01-01",
  };
  for (const [owner, user, ok] of [
    [account, verified, true],
    [{ ...account, id: OTHER }, verified, false],
    [{ ...account, role: "member" }, verified, false],
    [account, { ...verified, id: "foreign" }, false],
    [account, { ...verified, email: "other@example.test" }, false],
    [account, { ...verified, email_confirmed_at: null }, false],
    [account, { ...verified, banned_until: "2999-01-01" }, false],
    [account, null, false],
  ] as const) {
    const mod = load("lib/auth/mcp-owner.ts", {
      "@/lib/admin-policy": ownerPolicy(OWNER),
      "@/lib/supabase-server": {
        supabaseAdmin: {
          auth: { admin: { getUserById: async () => ({ data: { user } }) } },
        },
      },
    });
    assert.equal(await mod.isMcpOwner(owner), ok);
  }
});
