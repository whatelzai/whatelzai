import { test } from "node:test";
import assert from "node:assert/strict";
import { describeSession, type SessionRecord } from "../lib/auth/ai-access";

const now = Date.UTC(2026, 11, 14);
const base: SessionRecord = {
  id: "session",
  name: "oauth-scoped-2026-08-01-56ccf2",
  scopes: ["docs:read"],
  created_at: "2026-08-01T00:00:00Z",
  last_used_at: null,
  expires_at: null,
  revoked_at: null,
  issue: [],
  clients: [],
  writes: [],
};

test("a past write is a hint and never identifies an unknown grant", () => {
  const view = describeSession(
    { ...base, writes: [{ user_agent: "claude-code/1.0 private-data" }] },
    now,
  );
  assert.equal(view.writeHint, "Claude Code");
  assert.equal(view.title, "Unknown app");
  assert.equal(view.source, "unknown");
  assert.doesNotMatch(JSON.stringify(view), /private-data/);
});

test("missing metadata is never used as proof of identity or activity", () => {
  const view = describeSession(base, now);
  assert.equal(view.source, "unknown");
  assert.equal(view.title, "Unknown app");
  assert.equal(view.used, null);
  assert.equal(view.access, "No MCP permissions");
  assert.equal(view.idle, true);
  assert.equal(view.status, "Active");
  assert.equal(
    describeSession({ ...base, name: "Internal CLI" }, now).source,
    "manual",
  );
});

test("client reports cannot overwrite consent details or expose raw metadata", () => {
  const view = describeSession(
    {
      ...base,
      issue: [
        {
          user_agent: "Agent secret",
          payload: {
            app: "My\u202e App",
            callbackHost: "chatgpt.com",
            metadataHost: "https://bad.example/secret",
            redirect_uri: "secret",
          },
        },
      ],
      clients: [{ payload: { app: "Codex/1.0 secret" } }],
    },
    now,
  );
  assert.equal(view.source, "consent");
  assert.equal(view.title, "My App");
  assert.equal(view.reported, "Codex");
  assert.equal(view.callback, "chatgpt.com");
  assert.equal(view.metadata, null);
  assert.doesNotMatch(JSON.stringify(view), /secret|redirect_uri|user_agent/);
});

test("only recognisable hints are offered for old sessions", () => {
  const view = (agent: string) =>
    describeSession(
      { ...base, issue: [{ user_agent: agent, payload: null }] },
      now,
    );
  assert.equal(view("python-httpx").source, "unknown");
  assert.equal(view("Muse/1").source, "agent");
  assert.equal(view("OpenAI").title, "OpenAI");
  assert.equal(
    describeSession({ ...base, clients: [{ payload: { app: "Claude" } }] }, now)
      .source,
    "client",
  );
});

test("a stored sign-in label survives missing audits and cannot turn a generic name into a known app", () => {
  const view = describeSession(
    { ...base, name: base.name + " · Grok Bot" },
    now,
  );
  assert.equal(view.title, "Grok Bot");
  assert.equal(view.source, "stored");
  assert.equal(view.oauth, true);
  const generic = {
    ...base,
    issue: [
      {
        user_agent: null,
        payload: { app: "MCP client", callbackHost: "claude.ai.example.test" },
      },
    ],
  };
  assert.equal(describeSession(generic, now).source, "unknown");
  assert.equal(
    describeSession(
      { ...generic, clients: [{ payload: { app: "Claude" } }] },
      now,
    ).title,
    "Claude",
  );
});

test("hosted metadata, return hints and owner labels have distinct sources", () => {
  const view = (payload: unknown) =>
    describeSession({ ...base, issue: [{ user_agent: null, payload }] }, now);
  const codex = view({
    metadataHost: "chatgpt.com",
    app: "Codex",
    registration: "CIMD",
  });
  assert.equal(codex.title, "Codex");
  assert.equal(codex.source, "metadata");
  assert.equal(codex.registration, "CIMD");
  const muse = view({ callbackHost: "agent.meta.ai", app: "MCP client" });
  assert.equal(muse.title, "Muse");
  assert.equal(muse.source, "callback");
  const cursor = {
    app: "Cursor",
    callbackHost: "www.cursor.com",
    registration: "DCR",
  };
  assert.equal(view(cursor).title, "Cursor");
  const labelled = view({ ...cursor, ownerLabel: "Grok Bot" });
  assert.equal(labelled.title, "Grok Bot");
  assert.equal(labelled.source, "owner");
  assert.equal(labelled.consentName, "Cursor");
  assert.equal(labelled.callback, "www.cursor.com");
  assert.equal(view({ app: "Google" }).title, "Google");
  assert.equal(
    view({ app: "Muse", metadataHost: "claude.ai" }).title,
    "Claude",
  );
  assert.equal(view({ app: "Local application" }).source, "unknown");
});

test("revocation takes precedence, expiry is inclusive and only effective MCP access appears", () => {
  const old = {
    ...base,
    expires_at: new Date(now).toISOString(),
    scopes: ["blog:*"],
  };
  const view = describeSession(old, now);
  assert.equal(view.status, "Expired");
  assert.equal(view.elevated, false);
  assert.equal(view.permissions, "No MCP permissions.");
  const manual = describeSession({ ...old, name: "Admin CLI" }, now);
  assert.equal(manual.elevated, true);
  assert.match(manual.permissions, /elevated Admin API permissions/);
  assert.deepEqual(manual.scopes, []);
  assert.equal(
    describeSession({ ...old, revoked_at: old.created_at }, now).status,
    "Revoked",
  );
  assert.equal(
    describeSession({ ...base, scopes: ["*"] }, now).access,
    "Read and write",
  );
  assert.equal(
    describeSession(
      { ...base, last_used_at: new Date(now - 1).toISOString() },
      now,
    ).idle,
    false,
  );
});

test("idle starts at 90 days since last use or creation for unused sessions", () => {
  const cutoff = now - 90 * 86_400_000;
  for (const field of ["last_used_at", "created_at"] as const) {
    const session = { ...base, [field]: new Date(cutoff).toISOString() };
    assert.equal(describeSession(session, now - 1).idle, false, field);
    assert.equal(describeSession(session, now).idle, true, field);
  }
});
