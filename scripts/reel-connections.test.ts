import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { NextRequest, NextResponse } from "next/server";
import * as model from "../lib/reels/model";

const admin = "https://admin.whatelz.ai";
const endpoint = admin + "/api/reel-bank/connect";
const owner = crypto.randomUUID();
const account = "kingstonshuo";
function fixture() {
  const env = {
    WHATELZ_OWNER_USER_ID: owner,
    VERCEL_ENV: "production",
    DAILY_INTEGRATION_KEY: crypto.randomBytes(32).toString("hex"),
  };
  const row: Record<string, string> = {};
  const token = crypto.randomUUID();
  let afterExchange = async () => {};
  const deps: Record<string, unknown> = {
    "node:crypto": crypto,
    "next/server": { NextResponse },
    "@/lib/daily/server": { dailyOwner: async () => owner },
    "./model": model,
    "@/lib/reels/model": model,
    "./facebook": {
      loginAvailable: () => true,
      loginUrl: (state: string) => "https://example.org/?state=" + state,
      exchangeAccount: async () => {
        await afterExchange();
        return {
          user: "123",
          token,
          expiresAt: new Date(Date.now() + 3600000).toISOString(),
        };
      },
    },
    "./meta": {
      configured: () => false,
      metaClient: (
        _acct: string,
        _fetch: unknown,
        grant: { token: string },
      ) => {
        assert.equal(grant.token, token);
        return {};
      },
    },
    "@/lib/supabase-server": {
      supabaseAdmin: {
        from: (table: string) => {
          assert.equal(table, "reel_connections");
          let valid = true;
          let changes = {};
          return {
            upsert: (data: object) => {
              Object.assign(row, data);
              return {};
            },
            update(data: object) {
              changes = data;
              return this;
            },
            eq(key: string, value: string) {
              valid &&= row[key] === value;
              return this;
            },
            gt(key: string, value: string) {
              valid &&= row[key] > value;
              return this;
            },
            select() {
              return this;
            },
            single() {
              return { data: valid ? Object.assign(row, changes) : null };
            },
            maybeSingle() {
              return this.single();
            },
          };
        },
      },
    },
  };
  function load<T>(path: string) {
    const exports = {};
    vm.runInNewContext(
      ts.transpile(readFileSync(path + ".ts", "utf8"), {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      }),
      {
        exports,
        process: { env },
        require: (key: string) => deps[key] ?? {},
        Buffer,
        Response,
        URL,
        fetch: () => {
          throw Error("No network");
        },
      },
    );
    return exports as T;
  }
  deps["@/lib/daily/crypto"] = load("lib/daily/crypto");
  const sessions = load<typeof import("../lib/reels/connections")>(
    "lib/reels/connections",
  );
  deps["@/lib/reels/connections"] = sessions;
  const route = load<typeof import("../app/api/reel-bank/connect/route")>(
    "app/api/reel-bank/connect/route",
  );
  return {
    sessions,
    route,
    row,
    token,
    env,
    interrupt: () => {
      afterExchange = () => sessions.disconnect(owner, account);
    },
  };
}

test("the owner login is bound to the browser, expires and cannot be replayed", async () => {
  const { sessions, row, token } = fixture();
  await assert.rejects(sessions.beginLogin("other", account));
  const { state } = await sessions.beginLogin(owner, account);
  assert.ok(!JSON.stringify(row).includes(state));
  await assert.rejects(sessions.completeLogin(owner, state, "other", "code"));
  await assert.rejects(sessions.completeLogin("other", state, state, "code"));
  row.valid_until = new Date(0).toISOString();
  await assert.rejects(sessions.completeLogin(owner, state, state, "code"));
  const next = await sessions.beginLogin(owner, account);
  assert.equal(
    await sessions.completeLogin(owner, next.state, next.state, "code"),
    account,
  );
  await assert.rejects(
    sessions.completeLogin(owner, next.state, next.state, "code"),
  );
  assert.ok(row.encrypted_access && !row.encrypted_access.includes(token));
  const status = await sessions.connectionStatus(owner, account);
  assert.ok(
    status.managed &&
      status.configured &&
      !JSON.stringify(status).includes(token),
  );
  assert.ok(await sessions.clientFor(owner, account));
  row.account = "elz.ming";
  await assert.rejects(sessions.clientFor(owner, "elz.ming"));
  row.account = account;
  row.expires_at = new Date(0).toISOString();
  assert.equal(await sessions.clientFor(owner, account), null);
  await sessions.disconnect(owner, account);
  assert.equal(row.encrypted_access, null);
});
test("disconnect while exchanging a code prevents late credential writes", async () => {
  const { sessions, row, interrupt } = fixture();
  const { state } = await sessions.beginLogin(owner, account);
  interrupt();
  await assert.rejects(sessions.completeLogin(owner, state, state, "code"));
  assert.equal(row.encrypted_access, null);
});
test("the production callback issues a secure cookie, consumes it and discards the code", async () => {
  const { route, env } = fixture();
  const start = (origin = admin, name = account) =>
    route.POST(
      new Request(endpoint, {
        method: "POST",
        headers: { origin },
        body: new URLSearchParams({ account: name }),
      }),
    );
  assert.equal((await start("https://example.org")).status, 403);
  assert.equal((await start(admin, "elzinsg")).status, 403);
  const login = await start();
  const cookie = login.headers.get("set-cookie")!;
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /Secure/i);
  const state = new URL(login.headers.get("location")!).searchParams.get(
    "state",
  )!;
  const callback = () =>
    route.GET(
      new NextRequest(endpoint + "?state=" + state + "&code=test-only", {
        headers: { cookie: cookie.split(";")[0] },
      }),
    );
  const done = await callback();
  assert.equal(done.status, 303);
  assert.equal(
    done.headers.get("location"),
    admin + "/personal/reels?connection=success&reelAccount=" + account,
  );
  assert.match(done.headers.get("set-cookie")!, /Max-Age=0/i);
  assert.match((await callback()).headers.get("location")!, /connection=error/);
  env.VERCEL_ENV = "preview";
  assert.equal((await start()).status, 403);
});
