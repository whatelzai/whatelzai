import { test } from "node:test";
import assert from "node:assert/strict";
import {
  guideMarket,
  totals,
  type GuideProduct,
} from "../lib/session-guide/catalogue";

const source = {
  id: "sg-one",
  market: "SG",
  edition_date: "2026-10-01",
  verified_count: 1,
  notes: "internal",
  source_url: "https://example.test/private",
} as const;
const product: GuideProduct = {
  sku: "012345",
  name: "Liquid",
  brand: "Sample",
  category: "Home",
  pack: "1 L",
  rp: 19.5,
  pv: 7.1,
  bv: 14.2,
};
const row = {
  ...product,
  source_id: source.id,
  ap: 12,
  raw_values: { wholesale: 12 },
  rp_status: "assigned",
  pv_status: "assigned",
  bv_status: "assigned",
  rp_max: null,
  pv_max: null,
  bv_max: null,
} as const;
test("session projection keeps the edition but omits the internal price, notes and source fields", () => {
  assert.deepEqual(guideMarket("SG", source, [row]), {
    edition: source.edition_date,
    items: [product],
  });
});
test("a mixed, incomplete or duplicate snapshot never reaches the presentation", () => {
  const pair = { ...source, verified_count: 2 };
  for (const result of [
    guideMarket("MY", source, [row]),
    guideMarket("SG", source, [{ ...row, source_id: "old" }]),
    guideMarket("SG", pair, [row]),
    guideMarket("SG", pair, [row, row]),
  ])
    assert.deepEqual(result, { edition: "", items: [] });
});
test("same SKU in different markets keeps the local price and points", () => {
  const sg = guideMarket("SG", source, [row]);
  const my = guideMarket("MY", { ...source, id: "my-one", market: "MY" }, [
    { ...row, source_id: "my-one", rp: 43.8, pv: 9.5, bv: 35 },
  ]);
  const q = { [product.sku]: 2 };
  assert.deepEqual(totals(sg.items, q), { rp: 39, pv: 14.2, bv: 28.4 });
  assert.deepEqual(totals(my.items, q), { rp: 87.6, pv: 19, bv: 70 });
  assert.equal(totals([...sg.items, ...my.items], q), null);
});
test("only explicit assigned values count, including published zero", () => {
  const { items } = guideMarket("SG", source, [
    {
      ...row,
      rp_status: "range",
      rp_max: 50,
      pv_status: "unknown",
      pv: null,
      bv_status: "not_applicable",
      bv: null,
    },
  ]);
  assert.deepEqual(items, [{ ...product, rp: null, pv: null, bv: null }]);
  assert.equal(totals(items, { [product.sku]: 1 }), null);
  const zero = { rp: 0, pv: 0, bv: 0 };
  assert.deepEqual(totals(items, { [product.sku]: 0 }), zero);
  assert.deepEqual(
    totals([{ ...product, ...zero }], { [product.sku]: 1 }),
    zero,
  );
  assert.deepEqual(totals([], {}), zero);
});
test("basket uses hundredths before multiplying and adding", () => {
  const other = { ...product, sku: "012346", rp: 0.29, pv: 0.11, bv: 0.1 };
  assert.deepEqual(totals([product, other], { "012345": 2, "012346": 3 }), {
    rp: 39.87,
    pv: 14.53,
    bv: 28.7,
  });
});
test("reject invalid quantities, missing SKUs, ambiguous points and overflow", () => {
  for (const q of [-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER])
    assert.equal(totals([product], { [product.sku]: q }), null);
  assert.equal(totals([product], { missing: 1 }), null);
  assert.equal(totals([product], { constructor: 1 }), null);
  for (const price of [null, Infinity, NaN, -1, 1.111])
    assert.equal(
      totals([{ ...product, rp: price }], { [product.sku]: 1 }),
      null,
    );
  assert.equal(totals([{ ...product, bv: null }], { [product.sku]: 1 }), null);
});
