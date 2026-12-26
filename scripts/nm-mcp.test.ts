import { test } from "node:test";
import assert from "node:assert/strict";
import {
  feedbackSummary,
  publicQuote,
  reportInput,
  destinations,
} from "../lib/nm-mcp";
import { mcpAccess } from "../lib/auth/scopes";
test("MCP returns public excerpts only", () => {
  const row = {
    status: "approved",
    published: true,
    quote: "Good",
    admin_note: "private",
    author_email: "private",
    completion_token: "private",
    created_by_clerk_id: "private",
    improvement_note: "private",
  };
  assert.equal(JSON.stringify(publicQuote(row)), '{"quote":"Good"}');
  assert.equal(publicQuote({ ...row, status: "pending" }), null);
  assert.equal(publicQuote({ ...row, published: false }), null);
});
test("business reports cannot select or overwrite an existing card", () => {
  const body = { title: "Week 1", body_markdown: "Summary" };
  assert.ok(reportInput.safeParse(body).success);
  for (const key of ["key", "id", "source", "meta"])
    assert.ok(!reportInput.safeParse({ ...body, [key]: "other" }).success);
  assert.deepEqual(
    mcpAccess([
      "dashboard:write",
      "quiz:*",
      "newsletter:*",
      "services:*",
      "offers:read",
    ]).scopes,
    ["reports:write"],
  );
  assert.deepEqual(mcpAccess(["events:read"]).scopes, ["events:read"]);
});
test("ratings exclude test or unlinked data and suppress small groups", () => {
  const valid = { rating: 4, registration: { is_test: false } };
  assert.equal(feedbackSummary([valid]).averageRating, null);
  assert.deepEqual(
    feedbackSummary([
      valid,
      valid,
      valid,
      { rating: 1, registration: null },
      { rating: 1, registration: { is_test: true } },
    ]),
    { responses: 3, rated: 3, averageRating: 4 },
  );
});
test("each account has both destinations", () => {
  for (const account of ["elz.ming", "whatelz.ai", "kingstonshuo"])
    for (const platform of ["instagram", "threads"])
      assert.ok(destinations.some((d) => d === platform + ":" + account));
});

import { acceptsQuote, quoteInput } from "../lib/event-quote-input";
import { communitySessions } from "../lib/public-events/community";
import type { CatalogEvent } from "../lib/public-events/catalog";
test("event testimonials require consent and nonempty public text", () => {
  const input = { author_name: "J", quote: "A memorable evening." };
  assert.equal(quoteInput.safeParse(input).success, false);
  assert.deepEqual(
    quoteInput.parse({ ...input, consent: "yes", published: true }),
    { ...input, consent: "yes" },
  );
});
test("allow ended public community sessions only with matching attribution", () => {
  const session = communitySessions(0).find((s) => !s.cancelled)!;
  const now = Date.parse(session.endsAt);
  const e = {
    id: session.id,
    key: session.id,
    date: session.date,
    endsAt: session.endsAt,
    listed: false,
  } as CatalogEvent;
  assert.ok(acceptsQuote(e, now));
  assert.ok(!acceptsQuote(e, now - 1));
  assert.ok(!acceptsQuote({ ...e, cancelled: true }, now));
  assert.ok(!acceptsQuote({ ...e, key: "wrong" }, now));
  assert.ok(!acceptsQuote({ ...e, id: "private" }, now));
  assert.ok(acceptsQuote({ ...e, id: "public", listed: true }, now));
});
test("old profile scopes are retired", () => {
  assert.deepEqual(
    mcpAccess([
      "sections:read",
      "sections:write",
      "hackathons:read",
      "events:read",
    ]).scopes,
    ["events:read"],
  );
});
