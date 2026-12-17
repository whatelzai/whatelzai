import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { z } from "zod";
import { accountSchema } from "../lib/reels/model";

class MetaError extends Error {}
const script = new vm.Script(
  ts.transpile(
    readFileSync(new URL("../lib/reels/facebook.ts", import.meta.url), "utf8"),
    { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  ),
);
function fixture(...replies: unknown[]) {
  const env: Record<string, string> = {
    META_REEL_APP_ID: "123",
    META_REEL_APP_SECRET: "secret",
    META_REEL_CONFIG_ID: "456",
  };
  const exports = {} as typeof import("../lib/reels/facebook");
  const calls: { url: URL; init: RequestInit }[] = [];
  const fetch: typeof globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: new URL(String(url)), init });
    const value = replies.shift();
    if (value instanceof Error) throw value;
    return value instanceof Response ? value : Response.json(value);
  };
  const imports: Record<string, unknown> = {
    zod: { z },
    "./meta": { MetaError },
    "./model": { accountSchema },
  };
  script.runInNewContext({
    module: { exports },
    exports,
    process: { env },
    fetch,
    URLSearchParams,
    AbortSignal,
    require: (name: string) => imports[name],
  });
  return { ...exports, env, calls };
}
const callback = "https://admin.whatelz.ai/api/reel-bank/connect";
const short = { access_token: "short-token" };
const long = { access_token: "long-token", expires_in: 5184000 };
const page = {
  instagram_business_account: {
    id: "987654321098765432",
    username: "WHATELZ.AI",
  },
};
const next = (after: string) => ({
  data: [],
  paging: {
    next: "https://evil.invalid/?access_token=secret",
    cursors: { after },
  },
});

test("business login uses a fixed callback, configured permissions and opaque state", async () => {
  const { loginAvailable, loginUrl, env, exchangeAccount, calls } = fixture();
  assert.equal(loginAvailable(), true);
  const url = new URL(loginUrl("abc&code=def"));
  assert.equal(
    url.origin + url.pathname,
    "https://www.facebook.com/v27.0/dialog/oauth",
  );
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    client_id: "123",
    config_id: "456",
    redirect_uri: callback,
    state: "abc&code=def",
    response_type: "code",
  });
  assert.throws(() => loginUrl(""), /state/);
  await assert.rejects(exchangeAccount("whatelz.ai", " "), /Invalid/);
  env.META_REEL_CONFIG_ID = "not a valid ID";
  assert.equal(loginAvailable(), false);
  assert.throws(() => loginUrl("state"), /configured/);
  delete env.META_REEL_APP_SECRET;
  await assert.rejects(exchangeAccount("whatelz.ai", "abc"), /configured/);
  assert.equal(calls.length, 0);
});

test("code is exchanged twice and the long-lived user token resolves the exact linked IG username", async () => {
  const cursor = "opaque&fields=bad#";
  const first = {
    ...next(cursor),
    data: [
      {},
      { instagram_business_account: { id: "987", username: "whatelz.aix" } },
    ],
  };
  const { exchangeAccount, calls } = fixture(short, long, first, {
    data: [page],
  });
  const now = Date.now();
  const { user, token, expiresAt } = await exchangeAccount(
    "whatelz.ai",
    "signed+code",
  );
  assert.equal(user, page.instagram_business_account.id);
  assert.equal(token, long.access_token);
  const issued = Date.parse(expiresAt) - long.expires_in * 1000;
  assert.ok(issued >= now && issued <= Date.now());
  assert.equal(calls.length, 4);
  for (const [i, { url, init }] of calls.entries()) {
    assert.equal(url.origin, "https://graph.facebook.com");
    assert.equal(
      url.pathname,
      "/v27.0/" + (i < 2 ? "oauth/access_token" : "me/accounts"),
    );
    assert.equal(init.redirect, "error");
    assert.equal(init.cache, "no-store");
    assert.ok(init.signal instanceof AbortSignal);
    if (i < 2) {
      assert.equal(init.method, "POST");
      assert.equal(url.search, "");
      assert.deepEqual(Object.fromEntries(init.body as URLSearchParams), {
        client_id: "123",
        client_secret: "secret",
        ...(i === 0
          ? { code: "signed+code", redirect_uri: callback }
          : {
              grant_type: "fb_exchange_token",
              fb_exchange_token: short.access_token,
            }),
      });
    } else {
      assert.equal(init.method, "GET");
      assert.equal(
        new Headers(init.headers).get("authorization"),
        "Bearer long-token",
      );
      assert.deepEqual(Object.fromEntries(url.searchParams), {
        fields: "instagram_business_account{id,username}",
        limit: "100",
        ...(i === 3 ? { after: cursor } : {}),
      });
    }
  }
});

test("a different account, a repeated cursor and excessive pagination all stop without a match", async () => {
  for (const replies of [
    [{ data: [page] }],
    [next("a"), next("a")],
    Array.from({ length: 5 }, (_, i) => next(String(i))),
  ]) {
    const { exchangeAccount, calls } = fixture(short, long, ...replies);
    await assert.rejects(
      exchangeAccount("kingstonshuo", "code"),
      /No matching/,
    );
    assert.equal(calls.length, 2 + replies.length);
  }
});

test("failed exchanges, missing expiry, invalid IDs and network errors cannot disclose secrets", async () => {
  for (const replies of [
    [new Error("secret")],
    [short, { ...long, expires_in: 0 }],
    [short, short],
    [
      short,
      long,
      Response.json({ error: { message: "secret" } }, { status: 400 }),
    ],
    [
      short,
      long,
      {
        data: [
          {
            instagram_business_account: {
              id: "../secret",
              username: "whatelz.ai",
            },
          },
        ],
      },
    ],
  ]) {
    const { exchangeAccount, calls } = fixture(...replies);
    await assert.rejects(
      exchangeAccount("whatelz.ai", "code"),
      (e) =>
        e instanceof MetaError &&
        !/secret|short-token|long-token|code/.test(e.message),
    );
    assert.equal(calls.length, replies.length);
  }
});
