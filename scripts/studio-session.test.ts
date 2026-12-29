import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import { NextResponse } from "next/server";
import ts from "typescript";
import { safeAuthRedirect } from "../lib/auth/redirect";
import { siteSurface } from "../lib/domain-routing";
import { eventMediaAdminHost } from "../lib/event-admin/media-policy";

const admin = "https://admin.whatelz.ai";
const auth = "https://example.supabase.co";
const scope =
  "https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file";

function fixture() {
  const config = {
    owner: "owner",
    token: "temporary",
    authUrl: auth + "/auth/v1/authorize",
    user: {
      id: "auth-user",
      email_confirmed_at: "2026-01-01",
      identities: [{ id: "12345", user_id: "auth-user", provider: "google" }],
    },
    info: { sub: "12345", scope: "openid " + scope, expires_in: "1234" },
    status: 200,
  };
  let calls = 0;
  const attempts: {
    provider: string;
    options: {
      redirectTo: string;
      scopes: string;
      queryParams: Record<string, string>;
    };
  }[] = [];
  const mocks: Record<string, unknown> = {
    "server-only": {},
    "next/server": { NextResponse },
    "@/lib/auth/redirect": { safeAuthRedirect },
    "@/lib/domain-routing": { siteSurface },
    "@/lib/event-admin/media-policy": { eventMediaAdminHost },
    "@/lib/daily/server": {
      dailyOwner: async () => {
        if (!config.owner) throw Error();
        return config.owner;
      },
    },
    "@/lib/supabase/auth-server": {
      getVerifiedAuthUser: async () => config.user,
      createAuthClient: async () => ({
        auth: {
          getSession: async () => ({
            data: { session: { provider_token: config.token } },
          }),
          signInWithOAuth: async (options: (typeof attempts)[number]) => {
            attempts.push(options);
            return { data: { url: config.authUrl } };
          },
        },
      }),
    },
  };
  function load<T>(file: string) {
    const exports = {} as T;
    const source = readFileSync(new URL("../" + file, import.meta.url), "utf8");
    vm.runInNewContext(
      ts.transpile(source, {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      }),
      {
        exports,
        URL,
        Response,
        AbortSignal,
        process: {
          env: {
            WHATELZ_OWNER_USER_ID: "owner",
            NEXT_PUBLIC_SUPABASE_URL: auth,
          },
        },
        require: (name: string) => mocks[name],
        fetch: async (url: string, init: RequestInit) => {
          calls++;
          assert.equal(url, "https://oauth2.googleapis.com/tokeninfo");
          assert.equal(init.method, "POST");
          assert.equal(
            new Headers(init.headers).get("authorization"),
            "Bearer temporary",
          );
          assert.equal(init.redirect, "error");
          assert.equal(init.cache, "no-store");
          return Response.json(config.info, { status: config.status });
        },
      },
    );
    return exports;
  }
  const session = load<typeof import("../lib/studio/session")>(
    "lib/studio/session.ts",
  );
  mocks["@/lib/studio/session"] = session;
  const { POST } = load<typeof import("../app/api/studio/connect/route")>(
    "app/api/studio/connect/route.ts",
  );
  return {
    config,
    attempts,
    calls: () => calls,
    POST,
    token: session.studioDriveToken,
  };
}

function connect(
  origin = admin,
  host = admin,
  type = "application/x-www-form-urlencoded",
) {
  return new Request(host + "/api/studio/connect?next=https://example.org", {
    method: "POST",
    headers: { origin, "Content-Type": type },
    body: "next=https://example.org",
  });
}

test("only owner form posts start temporary Drive access on the Admin origin", async () => {
  const { config, attempts, POST } = fixture();
  for (const req of [
    connect("https://example.org"),
    connect("https://whatelz.ai", "https://whatelz.ai"),
    connect(admin, admin, "application/json"),
  ]) {
    assert.equal((await POST(req)).status, 403);
  }
  config.owner = "";
  assert.equal((await POST(connect())).status, 403);
  assert.equal(attempts.length, 0);
  config.owner = "owner";
  const response = await POST(connect());
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.get("location"), config.authUrl);
  const { provider, options } = attempts[0];
  assert.equal(provider, "google");
  assert.equal(options.scopes, scope);
  assert.equal(options.queryParams.access_type, "online");
  assert.equal(options.queryParams.prompt, "consent");
  const callback = new URL(options.redirectTo);
  assert.equal(callback.origin, admin);
  assert.equal(callback.pathname, "/auth/callback");
  assert.equal(callback.searchParams.get("next"), admin + "/marketing");
  config.authUrl = "https://example.org/auth/v1/authorize";
  assert.equal((await POST(connect())).status, 503);
});

test("wrong application users and mismatched linked identities cannot initiate a bearer check", async () => {
  const { token, config, calls } = fixture();
  assert.equal(await token("different owner"), null);
  config.owner = "other";
  assert.equal(await token("owner"), null);
  config.owner = "owner";
  config.user.id = "other";
  assert.equal(await token("owner"), null);
  config.user.id = "auth-user";
  config.token = "";
  assert.equal(await token("owner"), null);
  assert.equal(calls(), 0);
});

test("Google must confirm the signed-in owner's subject, both Drive scopes and remaining access", async () => {
  const { token, config, calls } = fixture();
  assert.equal(await token("owner"), "temporary");
  assert.equal(calls(), 1);
  const original = config.info;
  for (const patch of [
    { sub: "someone-else" },
    { expires_in: "0" },
    { scope: "openid email" },
    { scope: scope.split(" ")[0] },
    { scope: scope.split(" ")[1] },
  ]) {
    config.info = { ...original, ...patch };
    assert.equal(await token("owner"), null);
  }
  config.info = original;
  config.status = 401;
  assert.equal(await token("owner"), null);
});
