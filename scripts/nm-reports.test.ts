import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import * as zod from "zod";
import * as model from "../lib/nm-mcp";

const stamp = "2026-12-26T17:06:26.085940+00:00";
const id = "1c004034-bebe-403b-8ef4-2336fb072eeb";
const record = { id, created_at: stamp, updated_at: stamp, title: "Review" };
const payload = {
  title: record.title,
  body_markdown: "Summary",
  idempotency_key: "weekly-2026-52",
};
const moduleContent = ts.transpileModule(
  readFileSync("lib/nm-reports.ts", "utf8"),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;
function load(from: () => unknown) {
  const imports: Record<string, unknown> = {
    "server-only": {},
    "./supabase-server": { supabaseAdmin: { from } },
    "./nm-mcp": model,
    "node:crypto": crypto,
    zod,
  };
  const api = {} as typeof import("../lib/nm-reports");
  vm.runInNewContext(moduleContent, {
    exports: api,
    require: (key: string) => imports[key],
  });
  return api;
}
test("retries use an insert protected by the unique card key, never overwrite", async () => {
  type Insert = Omit<typeof payload, "idempotency_key"> & {
    key: string;
    source: string;
  };
  const stored = new Map<string, Insert>();
  const { writeReport } = load(() => {
    let inserted: Insert;
    const where: Record<string, string> = {};
    const query = {
      insert(row: typeof inserted) {
        inserted = row;
        return query;
      },
      select: () => query,
      eq(key: string, value: string) {
        where[key] = value;
        return query;
      },
      single() {
        if (inserted) {
          assert.deepEqual(Object.keys(inserted).sort(), [
            "body_markdown",
            "key",
            "source",
            "title",
          ]);
          assert.equal(inserted.source, model.reportSource);
          assert.match(inserted.key, /^nm-report-/);
          assert.ok(!inserted.key.includes(payload.idempotency_key));
          if (stored.has(inserted.key)) return { error: { code: "23505" } };
          stored.set(inserted.key, inserted);
          return { data: record };
        }
        assert.equal(where.source, model.reportSource);
        return { data: { ...record, ...stored.get(where.key) } };
      },
    };
    return query;
  });
  const [a, b] = await Promise.all([
    writeReport(payload),
    writeReport(payload),
  ]);
  assert.deepEqual({ ...a }, { ...b });
  await assert.rejects(
    writeReport({ ...payload, body_markdown: "Edited" }),
    /different report/,
  );
  await assert.rejects(
    writeReport({ ...payload, title: "Changed" }),
    /different report/,
  );
  for (const key of [" ", "a".repeat(129)])
    await assert.rejects(writeReport({ ...payload, idempotency_key: key }));
  assert.equal(stored.size, 1);
  await writeReport({ ...payload, idempotency_key: undefined });
  await writeReport({ ...payload, idempotency_key: undefined });
  assert.equal(stored.size, 3);
});
test("legacy list and paginated reads stay report-only with microsecond and UUID tie-break", async () => {
  const before: string[] = [];
  const { readReports } = load(() => {
    const orders: string[] = [];
    const q = {
      select: (value: string) => {
        assert.equal(value, "id,title,body_markdown,created_at,updated_at");
        return q;
      },
      eq: (key: string, value: string) => {
        assert.deepEqual([key, value], ["source", model.reportSource]);
        return q;
      },
      like: (key: string, value: string) => {
        assert.deepEqual([key, value], ["key", "nm-report-%"]);
        return q;
      },
      order: (key: string, options: { ascending: boolean }) => {
        assert.equal(options.ascending, false);
        orders.push(key);
        return q;
      },
      or: (filter: string) => {
        before.push(filter);
        return q;
      },
      limit: (size: number) => {
        assert.deepEqual(orders, ["created_at", "id"]);
        assert.ok(size === 21 || size === 2);
        return { data: before.length ? [] : [record, record] };
      },
    };
    return q;
  });
  assert.ok(Array.isArray(await readReports({})));
  const first = await readReports({ limit: 1 });
  assert.ok(!Array.isArray(first));
  assert.equal(first.reports.length, 1);
  assert.equal(first.next_cursor, stamp + "~" + id);
  const last = await readReports({ cursor: first.next_cursor });
  assert.ok(!Array.isArray(last));
  assert.equal(last.next_cursor, null);
  for (const args of [
    { limit: 0 },
    { limit: 21 },
    { cursor: "bad" },
    { cursor: stamp + "~" + id + ",true" },
    { cursor: "valid.or." + stamp + "~" + id },
    { source: "other" },
  ])
    await assert.rejects(readReports(args));
  assert.deepEqual(before, [
    `created_at.lt.${stamp},and(created_at.eq.${stamp},id.lt.${id})`,
  ]);
});
