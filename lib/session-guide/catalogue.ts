import type { CatalogueSource, Listing, Market } from "../catalogue/model";

export type { Market };
type Metric = "rp" | "pv" | "bv";
type Label = "sku" | "name" | "brand" | "category" | "pack";
export type GuideProduct = Pick<Listing, Label | Metric>;
export type GuideCatalogue = Record<
  Market,
  { edition: string; items: GuideProduct[] }
>;

type Source = Pick<
  CatalogueSource,
  "id" | "market" | "edition_date" | "verified_count"
>;
type Row = Pick<
  Listing,
  "source_id" | Label | Metric | `${Metric}_status` | `${Metric}_max`
>;

// The catalogue stores all three numbers as numeric(12,2). Do not
// silently turn a missing value, a range or a third decimal into a price.
function exact(value: number | null): value is number {
  return (
    value !== null &&
    value >= 0 &&
    Number.isSafeInteger(Math.round(value * 100)) &&
    Math.round(value * 100) / 100 === value
  );
}

function assigned(row: Row, metric: Metric) {
  const value = row[metric];
  return row[`${metric}_status`] === "assigned" &&
    row[`${metric}_max`] === null &&
    exact(value)
    ? value
    : null;
}

// Explicit projection is the boundary between the internal catalogue and
// the presentation. Never spread a database row into a client component.
export function guideMarket(
  market: Market,
  source: Source,
  rows: Row[],
): GuideCatalogue[Market] {
  if (
    source.market !== market ||
    !rows.length ||
    rows.length !== source.verified_count ||
    rows.some((r) => r.source_id !== source.id) ||
    new Set(rows.map((r) => r.sku)).size !== rows.length
  )
    return { edition: "", items: [] };
  return {
    edition: source.edition_date,
    items: rows.map((r) => ({
      sku: r.sku,
      name: r.name,
      brand: r.brand,
      category: r.category,
      pack: r.pack,
      rp: assigned(r, "rp"),
      pv: assigned(r, "pv"),
      bv: assigned(r, "bv"),
    })),
  };
}

export function totals(
  items: GuideProduct[],
  quantities: Record<string, number>,
): Record<Metric, number> | null {
  const bySku = new Map(items.map((p) => [p.sku, p]));
  if (bySku.size !== items.length) return null;
  const sums = { rp: 0, pv: 0, bv: 0 };
  for (const [sku, qty] of Object.entries(quantities)) {
    const item = bySku.get(sku);
    if (!item || !Number.isSafeInteger(qty) || qty < 0) return null;
    if (qty === 0) continue;
    for (const metric of ["rp", "pv", "bv"] as const) {
      const value = item[metric];
      if (!exact(value)) return null;
      sums[metric] += Math.round(value * 100) * qty;
      if (!Number.isSafeInteger(sums[metric])) return null;
    }
  }
  return { rp: sums.rp / 100, pv: sums.pv / 100, bv: sums.bv / 100 };
}
