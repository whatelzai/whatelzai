import {
  totals,
  type GuideCatalogue,
  type GuideProduct,
  type Market,
} from "./catalogue";
import {
  topics,
  type Topic,
  type View,
  type Language,
  type GuideContent,
} from "./content";

export type SessionParams = Partial<
  Record<
    "view" | "topic" | "market" | "lang" | "sku" | "SG" | "MY" | "guide",
    string | string[]
  >
>;
export type Basket = Record<string, number>;
export type Session = {
  market: Market;
  lang: Language;
  topic: Topic;
  sku: string | null;
  baskets: Record<Market, Basket>;
};
export const maxRows = 12;
export function calculable(p: GuideProduct) {
  return p.rp !== null && p.pv !== null && p.bv !== null;
}

export function example(
  market: Market,
  catalogue: GuideCatalogue,
  content: GuideContent,
): Basket {
  const items = catalogue[market].items;
  return Object.fromEntries(
    content.products.flatMap((card) => {
      const item = items.find((p) => p.sku === card.skus[market]);
      return item && calculable(item) ? [[item.sku, card.quantity]] : [];
    }),
  );
}

export function readSession(
  q: SessionParams,
  language: Language,
  catalogue: GuideCatalogue,
  content: GuideContent,
  view: View,
): Session {
  const market = q.market === "MY" ? "MY" : "SG";
  const lang = q.lang === "zh" || q.lang === "en" ? q.lang : language;
  const topic =
    view === "products"
      ? "products"
      : (topics.find((k) => k === q.topic) ?? "plan");
  const sku =
    topic === "products"
      ? (catalogue[market].items.find((p) => p.sku === q.sku)?.sku ?? null)
      : null;
  function basket(m: Market): Basket {
    if (view === "products") return {};
    const encoded = q[m];
    if (typeof encoded !== "string") return example(m, catalogue, content);
    const values = encoded
      .split(",")
      .slice(0, maxRows)
      .flatMap((v) => {
        const parts = v.split(":");
        if (parts.length !== 2) return [];
        const [key, count] = parts;
        const p = catalogue[m].items.find((item) => item.sku === key);
        return p && calculable(p) && /^\d{1,2}$/.test(count)
          ? [[p.sku, Number(count)]]
          : [];
      });
    return Object.fromEntries(values);
  }
  return {
    market,
    lang,
    topic,
    sku,
    baskets: { SG: basket("SG"), MY: basket("MY") },
  };
}

// Only catalogue identifiers and public UI choices cross this boundary.
// Never carry a person, event, private text or supplied price in a URL.
export function sessionLink(state: Session, to: View | "hhh") {
  const { topic, market, lang, sku, baskets } = state;
  const params = new URLSearchParams({ topic, market, lang });
  if (topic === "products" && sku) params.set("sku", sku);
  for (const m of ["SG", "MY"] as const) {
    if (
      to === "products" ||
      (to === "hhh" && (topic !== "basket" || m !== market))
    )
      continue;
    const pairs = Object.entries(baskets[m]).map(([key, n]) => key + ":" + n);
    params.set(m, pairs.join(","));
  }
  if (to === "hhh") {
    params.set("kind", "HHH");
    params.set("guide", "1");
    return "/briefings/new?" + params;
  }
  if (to !== "host") params.set("view", to);
  return "/resources/session?" + params;
}

export function topicLabels(lang: Language) {
  return lang === "zh"
    ? {
        plan: "安利制度",
        basket: "PV / BV",
        products: "产品",
        questions: "提问",
      }
    : {
        plan: "Amway plan",
        basket: "PV / BV",
        products: "Products",
        questions: "Questions",
      };
}
export function money(value: number, market: Market) {
  return (market === "SG" ? "S$" : "RM ") + value.toFixed(2);
}

export function guideDraft(
  q: SessionParams,
  catalogue: GuideCatalogue,
  content: GuideContent,
) {
  const { market, lang, topic, sku, baskets } = readSession(
    q,
    "en",
    catalogue,
    content,
    "host",
  );
  const { items, edition } = catalogue[market];
  const card = content.products.find((p) => p.skus[market] === sku);
  const product = items.find((p) => p.sku === sku);
  const title =
    (card?.[lang].title ?? product?.name ?? topicLabels(lang)[topic]).slice(
      0,
      165,
    ) +
    " · " +
    market;
  let reflections =
    card?.sources[market] ?? (product ? "SKU " + product.sku : "");
  if (topic === "basket" && edition) {
    const sum = totals(items, baskets[market]);
    if (sum && Object.values(baskets[market]).some((n) => n > 0)) {
      reflections =
        (lang === "zh" ? "购物篮示例" : "Example basket") +
        " · " +
        edition +
        "\n" +
        money(sum.rp, market) +
        " · " +
        sum.pv +
        " PV · " +
        sum.bv +
        " BV";
    }
  }
  return { title, reflections, visibility: "private" as const, lang };
}
