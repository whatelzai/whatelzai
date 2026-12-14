import test from "node:test";
import assert from "node:assert/strict";
import { resolveDocument, callbackMatches, isDocumentId } from "../lib/cimd";
const id = "https://chatgpt.com/oauth/client.json";
const uri = "https://chatgpt.com/connector_platform_oauth_redirect";
const doc = {
  client_name: "ChatGPT",
  client_id: id,
  redirect_uris: [uri],
  token_endpoint_auth_method: "none",
};
test("load exact public metadata without redirect or credentials", async () => {
  let options: RequestInit | undefined;
  const client = await resolveDocument(id, async (_, init) => {
    options = init;
    return Response.json(doc);
  });
  assert.deepEqual(client, {
    client_id: id,
    client_name: "ChatGPT",
    redirect_uris: [uri],
  });
  assert.equal(options?.redirect, "error");
  assert.equal(options?.credentials, "omit");
  assert.equal(isDocumentId("dcr-id"), false);
  assert.equal(callbackMatches([uri], uri + "2"), false);
  assert.ok(
    callbackMatches(
      ["http://127.0.0.1/callback"],
      "http://127.0.0.1:8900/callback",
    ),
  );
  assert.ok(
    !callbackMatches(
      ["http://127.0.0.1/callback"],
      "http://127.0.0.1:8900/other",
    ),
  );
});
test("untrusted document URLs never trigger requests", async () => {
  let hits = 0;
  for (const url of [
    "https://127.0.0.1/client",
    "http://chatgpt.com/oauth/client.json",
    id + "#x",
    "https://user@chatgpt.com/client",
    "https://chatgpt.com.example.org/client",
    id + "?q=1",
  ]) {
    assert.ok(isDocumentId(url));
    assert.equal(
      await resolveDocument(url, async () => {
        hits++;
        return Response.json(doc);
      }),
      null,
    );
  }
  assert.equal(hits, 0);
});
test("reject mismatches, unsupported clients and unsafe responses", async () => {
  for (const patch of [
    { client_id: id + "2" },
    { redirect_uris: [] },
    { redirect_uris: ["javascript:alert(1)"] },
    { client_name: "" },
    { token_endpoint_auth_method: "client_secret_basic" },
    { extra: "x".repeat(17000) },
  ]) {
    assert.equal(
      await resolveDocument(id, async () =>
        Response.json({ ...doc, ...patch }),
      ),
      null,
    );
  }
  assert.equal(
    await resolveDocument(id, async () => Response.redirect(uri)),
    null,
  );
  assert.equal(
    await resolveDocument(id, async () => {
      throw Error();
    }),
    null,
  );
});
test("Codex may use an ephemeral port on either declared callback", async () => {
  const redirect_uris = [
    "http://127.0.0.1/callback",
    "http://localhost/callback",
  ];
  const client = await resolveDocument(id, async () =>
    Response.json({ ...doc, redirect_uris }),
  );
  assert.ok(client);
  assert.ok(
    callbackMatches(client.redirect_uris, "http://localhost:32123/callback"),
  );
  assert.ok(
    !callbackMatches(
      client.redirect_uris,
      "http://localhost.example.org:32123/callback",
    ),
  );
});
