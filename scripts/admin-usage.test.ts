import test from "node:test";
import assert from "node:assert/strict";
import {
  summarizeUsage,
  usageWindow,
  type UsageSession,
  type UsageRow,
} from "../lib/admin-usage";
import { usageAttempt, usageEvent, actionSucceeded } from "../lib/mcp-usage";
import { resolveCall } from "../lib/mcp-compact";

const day = 86400000;
const now = Date.parse("2027-01-01T16:30:00Z");
const iso = (t: number) => new Date(t).toISOString();
const starts = { mcp_usage: now - 100 * day, admin_visit: now - 35 * day };
const session: UsageSession = {
  id: "private-session-id",
  status: "Active",
  title: "Muse",
  source: "owner",
  started: iso(now - 100 * day),
  scopes: ["testimonials:read", "docs:write", "reports:read"],
  reported: null,
};
function row(
  action: string,
  at = now - 1,
  ok = true,
  ms = 200,
  audit = false,
): UsageRow {
  return {
    resource_type: "mcp_usage",
    action,
    token_id: session.id,
    created_at: iso(at),
    payload: { ok, ms, client: "Codex", audit },
  };
}
test("usage events retain only known actions, coarse client hints and metrics", () => {
  const params = {
    name: "write",
    arguments: {
      action: "testimonials.set_keywords",
      arguments: { id: "sensitive", keywords: ["sensitive"] },
      audit: true,
    },
  };
  const a = usageAttempt(params)!;
  assert.deepEqual(a, { action: "testimonials.update", audit: true });
  const metric = usageEvent(
    { user_id: "owner", id: "session" },
    a,
    "Muse client sensitive",
    false,
    37,
  );
  assert.deepEqual(metric, {
    actorType: "user",
    actorId: "owner",
    tokenId: "session",
    resourceType: "mcp_usage",
    action: "testimonials.update",
    payload: { ok: false, ms: 37, audit: true, client: "Muse" },
  });
  assert.equal(
    usageAttempt({ name: "read", arguments: { action: "sensitive" } }),
    null,
  );
  assert.equal(usageAttempt({ name: "constructor" }), null);
  assert.equal(
    usageAttempt({ name: "read_doc", _meta: { "whatelz.ai/purpose": "audit" } })
      ?.audit,
    true,
  );
  assert.equal(
    usageAttempt({ name: "read_doc", arguments: { audit: true } })?.audit,
    false,
  );
  for (const name of ["describe_tools", "discover"])
    assert.equal(usageAttempt({ name })?.audit, true);
  assert.deepEqual(
    resolveCall(
      {
        name: "read",
        arguments: { action: "read_doc", arguments: {}, audit: true },
      },
      [{ name: "read_doc", description: "", inputSchema: {} }],
      new Set(),
      () => true,
    ),
    { name: "read_doc", args: {} },
  );
  for (const data of [
    { error: "conflict" },
    { ok: false },
    { isError: true },
    { success: false },
  ])
    assert.equal(actionSucceeded(data), false);
  assert.equal(actionSucceeded([]), true);
});
test("SGT calendar periods are inclusive of today and cross year boundaries", () => {
  assert.equal(iso(usageWindow("30", now).from), "2026-12-03T16:00:00.000Z");
  assert.equal(iso(usageWindow("90", now).from), "2026-10-04T16:00:00.000Z");
  assert.deepEqual(usageWindow("month", now), {
    from: Date.parse("2026-11-30T16:00Z"),
    until: Date.parse("2026-12-31T16:00Z"),
  });
});
test("collapse aliases and split audits, sessions, failures and settled visits without exposing raw events", () => {
  const first = now - 31 * 60000;
  const rows = [
    row("testimonials.list_all", first, true, 100),
    row("testimonials.list_public", now - 2, false),
    { ...row("testimonials.list"), token_id: null },
    row("reports.list", now - 2, true, 100, true),
    row("discover"),
    row("describe_tools"),
    { ...row("Home"), resource_type: "admin_visit", payload: null },
    { ...row("Home"), resource_type: "mcp_verb" },
    row("future_tool"),
    row("reports.list", now - 93 * day),
  ];
  const report = summarizeUsage(rows, [session], starts, now, "30");
  assert.equal(report.visits.calls, 1);
  assert.equal(report.actions.calls, 3);
  assert.equal(report.actions.days, 2);
  assert.equal(report.actions.failed, 1);
  assert.equal(report.actions.mean, 167);
  assert.equal(report.actions.last, now - 1);
  assert.equal(report.audits.calls, 3);
  assert.equal(report.actions.items[0].name, "testimonials.list");
  assert.deepEqual(
    report.actions.items[0].clients.map((c) => [c.label, c.calls, c.failed]),
    [
      ["Muse", 2, 1],
      ["Codex", 1, 0],
    ],
  );
  assert.equal(JSON.stringify(report).includes(session.id), false);
  assert.ok(!report.actions.items.some((i) => i.name === "read_doc"));
  assert.equal(
    report.actions.items.find((i) => i.name === "reports.list")?.signal,
    "Review · 90d",
  );
  assert.equal(
    report.visits.items.find((i) => i.name === "Calendar")?.signal,
    "Review · 30d",
  );
});
test("no early retirement signals for new grants, incomplete tracking, protected tools or recent use", () => {
  const rows = [
    row("reports.list", now - 20 * day),
    row("testimonials.list", now - 40 * day),
  ];
  const actions = summarizeUsage(rows, [session], starts, now, "30").actions
    .items;
  const signal = (name: string) => actions.find((i) => i.name === name)?.signal;
  assert.equal(signal("set_doc_status"), "Keep for safety");
  assert.equal(signal("delete_doc"), "Keep for safety");
  assert.equal(signal("reports.list"), null);
  assert.equal(signal("testimonials.list"), "Review · 30d");
  assert.equal(signal("update_section"), "Review · 90d");
  for (const [sessions, start] of [
    [[session], null],
    [[session], now - 5 * day],
    [[{ ...session, started: iso(now - day) }], now - 100 * day],
  ] as const) {
    const view = summarizeUsage(
      [],
      [...sessions],
      { mcp_usage: start, admin_visit: null },
      now,
      "30",
    );
    assert.ok(!view.actions.items.some((r) => r.signal?.startsWith("Review")));
  }
  assert.throws(() =>
    summarizeUsage(
      [{ ...row("update_section"), payload: null }],
      [session],
      starts,
      now,
      "30",
    ),
  );
});
test("repeated failed attempts trigger investigation, not adoption or retirement", () => {
  const rows = [
    row("reports.list", now - day, false),
    row("reports.list", now - 3 * day, false),
  ];
  const result = summarizeUsage(rows, [session], starts, now, "30");
  assert.equal(result.actions.failed, 2);
  assert.equal(result.actions.items[0].signal, "Review · errors");
});
test("a specific assistant label takes priority over a generic vendor", () => {
  const event = row("reports.list");
  const result = summarizeUsage(
    [{ ...event, payload: { ...event.payload!, client: "OpenAI" } }],
    [{ ...session, source: "stored", title: "ChatGPT" }],
    starts,
    now,
    "30",
  );
  assert.equal(result.actions.items[0].clients[0].label, "ChatGPT");
});
