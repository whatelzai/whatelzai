import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as community from "../lib/public-events/community";
import * as catalog from "../lib/public-events/catalog";
import * as input from "../lib/event-quote-input";
import * as mcp from "../lib/nm-mcp";

const session = "00400000-1000-4000-8000-000000000003";
const legacy = "00000001-1000-4000-8000-000000000004";
const active = {
  published: true,
  type: "training",
  date: "2026-11-12",
  name: "Workshop",
  metadata: { event_id: "ELZ-EVT-0004" },
};
const tables: Record<string, Record<string, unknown>[]> = {
  service_events: [
    { id: "run", slug: "session-" + session, name: "Stale event name" },
    { id: "training", slug: "workshop", name: "Old name" },
    { id: legacy, slug: "hackathon", name: "Hackathon 2025" },
    { id: "hidden", slug: "private", name: "Secret event" },
    {
      id: "unlisted",
      slug: "session-11111111-1111-1111-1111-111111111111",
      name: "Secret event",
    },
    { id: "unpublished", slug: "blocked", name: "Secret event" },
  ],
  events: [
    {
      ...active,
      id: session,
      date: "2027-01-09",
      metadata: {
        event_id: "EVT-003",
        event_key: "EVT-003",
        public_visibility: "unlisted",
        notes: "Secret",
      },
    },
    { ...active, id: "event-record", legacy_service_event_id: "training" },
    {
      ...active,
      id: "private-record",
      legacy_service_event_id: "hidden",
      metadata: { public_visibility: "unlisted" },
    },
    {
      ...active,
      id: "11111111-1111-1111-1111-111111111111",
      metadata: { event_id: "ELZ-EVT-0020", public_visibility: "unlisted" },
    },
    {
      ...active,
      id: "draft-record",
      published: false,
      legacy_service_event_id: "unpublished",
    },
    {
      ...active,
      id: "historical-record",
      type: "hackathon",
      legacy_service_event_id: legacy,
      metadata: {},
    },
  ],
};

function setup(database = tables) {
  const requested: string[] = [];
  const mocks: Record<string, unknown> = {
    "server-only": {},
    "./testimonials": {},
    "./public-events/community": community,
    "./public-events/catalog": catalog,
    "./public-events/catalog-server": {
      publicEventNow: () => Date.parse("2027-01-10T00:00:00+08:00"),
    },
    "./event-quote-input": input,
    "./nm-mcp": mcp,
    "./supabase-server": {
      supabaseAdmin: {
        from: (table: string) => ({
          select: () => ({
            in: (field: string, ids: string[]) => {
              requested.push(...ids);
              return {
                data: database[table].filter((row) =>
                  ids.includes(String(row[field])),
                ),
              };
            },
          }),
        }),
      },
    },
  };
  const exports = {} as typeof import("../lib/event-quotes");
  const code = ts.transpileModule(readFileSync("lib/event-quotes.ts", "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  vm.runInNewContext(code, { exports, require: (name: string) => mocks[name] });
  return { list: exports.publicQuotesWithEvents, requested };
}

const row = (key: string | null) => ({
  id: "quote-" + key,
  quote: "Public quote",
  service_event_id: key,
  author_email: "Secret",
  admin_note: "Secret",
  published: true,
  status: "approved",
});
test("public testimonials resolve both event ID schemes and legacy attribution keys", async () => {
  const { list } = setup();
  const rows = ["training", "run", legacy].map(row);
  for (const [key, code, title] of [
    ["run", "EVT-003", community.communityById("EVT-003", 0)!.title],
    ["training", "ELZ-EVT-0004", "Workshop"],
    [legacy, legacy, "Hackathon 2025"],
  ]) {
    const actual = await list(rows, code);
    assert.equal(actual.length, 1);
    assert.equal(actual[0].event_id, code);
    assert.equal(actual[0].event_title, title);
    assert.equal(actual[0].service_event_id, key);
    assert.deepEqual(await list(rows, key), actual);
    assert.deepEqual(await list(rows, undefined, "quote-" + key), actual);
    assert.equal((await list(rows, code, "wrong-id")).length, 0);
    assert.doesNotMatch(
      JSON.stringify(actual),
      /Secret|Stale|record|author_email|notes/,
    );
  }
  assert.equal((await list(rows, "EVT-002")).length, 0);
});
test("never resolve unapproved quotes or disclose nonpublic event names or IDs", async () => {
  const { list, requested } = setup();
  const rows = [
    { ...row("no-look-up"), published: false },
    { ...row("pending"), status: "pending" },
    row("hidden"),
    row("unlisted"),
    row("unpublished"),
    row(null),
  ];
  const actual = await list(rows);
  assert.equal(actual.length, 4);
  assert.ok(
    actual.every(
      (q) =>
        q.event_id === null &&
        q.event_title === null &&
        q.service_event_id === null,
    ),
  );
  assert.doesNotMatch(JSON.stringify(actual), /Secret|author_email|pending/);
  assert.ok(
    !requested.includes("no-look-up") && !requested.includes("pending"),
  );
  assert.equal((await list(rows, "hidden")).length, 0);
});
const canonicalId = "11111111-1000-4000-8000-111111111111";
const duplicate = {
  ...active,
  id: "private-row",
  legacy_service_event_id: legacy,
  published: false,
  name: "Secret original",
  metadata: { status: "duplicate", superseded_by: canonicalId },
};
const canonical = {
  ...active,
  id: canonicalId,
  type: "talk",
  name: "Published talk",
  metadata: {
    event_id: "ELZ-EVT-0007",
    public_visibility: "listed",
    notes: "Secret",
  },
};
test("same-day superseded public talk resolves by both service key and canonical code", async () => {
  const { list } = setup({
    service_events: tables.service_events,
    events: [duplicate, canonical],
  });
  const actual = await list([row(legacy)], canonical.metadata.event_id);
  assert.equal(actual.length, 1);
  assert.equal(actual[0].event_title, "Published talk");
  assert.equal(actual[0].event_id, "ELZ-EVT-0007");
  assert.deepEqual(await list([row(legacy)], legacy), actual);
  assert.doesNotMatch(JSON.stringify(actual), /11111111|Secret|private-row/);
});
test("use the legacy service key when a listed replacement has only a UUID", async () => {
  const { list } = setup({
    ...tables,
    events: [
      duplicate,
      {
        ...canonical,
        metadata: { ...canonical.metadata, event_id: canonicalId },
      },
    ],
  });
  const actual = await list([row(legacy)], legacy);
  assert.equal(actual[0].event_id, legacy);
  assert.equal(actual[0].event_title, "Published talk");
  assert.doesNotMatch(JSON.stringify(actual), /11111111|Secret|private-row/);
});
test("duplicate resolution rejects private, chained, missing or mismatched canonical records", async () => {
  for (const change of [
    { date: "2026-11-13" },
    { published: false },
    { metadata: {} },
    { metadata: { ...canonical.metadata, public_visibility: "unlisted" } },
    { metadata: { ...canonical.metadata, status: "cancelled" } },
    {
      metadata: {
        ...canonical.metadata,
        status: "duplicate",
        superseded_by: session,
      },
    },
  ]) {
    const { list, requested } = setup({
      service_events: tables.service_events,
      events: [duplicate, { ...canonical, ...change }],
    });
    const actual = await list([row(legacy)]);
    assert.equal(actual[0].event_id, null);
    assert.equal(actual[0].event_title, null);
    assert.equal(actual[0].service_event_id, null);
    assert.equal(requested.includes(session), false);
  }
  for (const metadata of [
    { status: "draft", superseded_by: canonicalId },
    { status: "duplicate", superseded_by: "broken" },
  ]) {
    const { list, requested } = setup({
      service_events: tables.service_events,
      events: [{ ...duplicate, metadata }, canonical],
    });
    assert.equal((await list([row(legacy)], legacy)).length, 0);
    assert.deepEqual(requested, [legacy, legacy]);
  }
});
