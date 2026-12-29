import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  GuideCatalogue,
  GuideProduct,
} from "../lib/session-guide/catalogue";
import {
  forDisplay,
  planId,
  productsId,
  readGuide,
} from "../lib/session-guide/content";
import {
  calculable,
  example,
  guideDraft,
  maxRows,
  money,
  readSession,
  sessionLink,
  topicLabels,
} from "../lib/session-guide/session";

const skus = { SG: "001", MY: "801" };
const sources = {
  SG: "https://www.amway.sg/pdpcontent/SG/example_en.html",
  MY: "https://www.amway.my/pdpcontent/MYBN/example_en.html",
};

function entry(topic: string, collection_id = planId, audience = "friend") {
  return {
    collection_id,
    title: topic,
    body: "English copy",
    metadata: {
      audience,
      topic,
      zh: { title: "中文标题", body: "中文内容" },
      internal: "unreviewed metadata",
    },
  };
}

const product = entry("product-1", productsId);
const card = {
  ...product,
  metadata: {
    ...product.metadata,
    skus,
    sources,
    art: "liquid",
    quantity: 2,
    pack: { en: "1 L", zh: "1 升" },
    usage: { en: "Example", zh: "示例" },
    rp: 9000,
    ap: 8000,
  },
};
const prompt = entry("prompt-1", productsId, "host");
const rows = [
  ...["intro", "customer", "abo", "limits", "pv", "bv", "question-1"].map(
    (topic) => entry(topic),
  ),
  entry("host-plan", planId, "host"),
  { ...prompt, metadata: { ...prompt.metadata, skus } },
  card,
];
const overview = readGuide(rows, "overview");

const item: GuideProduct = {
  sku: skus.SG,
  name: "Sample",
  brand: "Example",
  category: "Home",
  pack: "1 L",
  rp: 1.15,
  pv: 2.5,
  bv: 3,
};
const catalogue: GuideCatalogue = {
  SG: {
    edition: "2025-01-02",
    items: [item, { ...item, sku: "002", pv: null }],
  },
  MY: {
    edition: "2025-02-03",
    items: [{ ...item, sku: skus.MY, rp: 10, pv: 3, bv: 8 }],
  },
};

test("host cues stay with the host and product-only view carries no plan or questions", () => {
  const host = readGuide(rows, "host");
  assert.equal(host.prompts.plan?.en.title, "host-plan");
  for (const sku of Object.values(skus))
    assert.equal(host.productPrompts[sku].en.title, "prompt-1");
  assert.equal(overview.plan?.intro.zh.body, "中文内容");
  assert.equal(overview.questions[0].en.title, "question-1");
  assert.equal(overview.products.length, 1);
  const products = readGuide(rows, "products");
  assert.deepEqual(products, {
    plan: null,
    questions: [],
    products: overview.products,
    prompts: {},
    productPrompts: {},
  });
  for (const view of [overview, products]) {
    assert.doesNotMatch(
      JSON.stringify(view),
      /host-plan|prompt-1|unreviewed|9000|8000/,
    );
  }
});

test("unknown, misplaced and incomplete entries do not become display copy", () => {
  const bad = [
    null,
    {},
    entry("intro", "unrelated"),
    entry("question-1", planId, "unknown"),
    entry("question-2", productsId),
    entry("host-plan"),
    entry("question-x"),
    { ...entry("question-3"), body: "  " },
    product,
    { ...card, metadata: { ...card.metadata, quantity: 100 } },
    { ...card, metadata: { ...card.metadata, zh: {} } },
  ];
  assert.deepEqual(readGuide(bad, "host"), readGuide([], "host"));
  assert.equal(readGuide(rows.slice(1), "overview").plan, null);
});

test("a product requires both matching official market pages and no external or redirected links", () => {
  assert.deepEqual(overview.products[0].sources, sources);
  for (const invalid of [
    { SG: "https://example.test/pdpcontent/SG/example_en.html" },
    { MY: "https://www.amway.my.example.test/pdpcontent/MYBN/example_en.html" },
    { SG: sources.MY },
    { MY: sources.SG },
    { SG: sources.SG + "?next=https://example.test" },
    { MY: "http://www.amway.my/pdpcontent/MYBN/example_en.html" },
    { SG: "javascript:void(0)" },
  ]) {
    const row = {
      ...card,
      metadata: { ...card.metadata, sources: { ...sources, ...invalid } },
    };
    assert.deepEqual(readGuide([row], "products").products, []);
  }
});

test("retail-only mode removes every point value and ignores business tabs and baskets", () => {
  const retail = forDisplay(catalogue, "products");
  for (const market of ["SG", "MY"] as const) {
    assert.deepEqual(
      retail[market].items,
      catalogue[market].items.map((p) => ({ ...p, pv: null, bv: null })),
    );
    assert.equal(calculable(retail[market].items[0]), false);
    assert.equal(calculable(catalogue[market].items[0]), true);
  }
  const state = readSession(
    { view: "host", topic: "basket", sku: skus.MY, SG: "001:3", MY: "801:1" },
    "en",
    retail,
    overview,
    "products",
  );
  assert.equal(state.topic, "products");
  assert.equal(state.sku, null);
  assert.deepEqual(state.baskets, { SG: {}, MY: {} });
});

test("valid language, market and SKU choices override defaults and unknown values are discarded", () => {
  const state = readSession(
    { market: "MY", topic: "products", lang: "zh", sku: skus.MY },
    "en",
    catalogue,
    overview,
    "host",
  );
  assert.deepEqual(state, {
    market: "MY",
    lang: "zh",
    topic: "products",
    sku: skus.MY,
    baskets: { SG: { "001": 2 }, MY: { "801": 2 } },
  });
  assert.equal(topicLabels(state.lang)[state.topic], "产品");
  assert.equal(money(7.1, state.market), "RM 7.10");
  assert.equal(money(7.1, "SG"), "S$7.10");
  const fallback = readSession(
    { market: "US", lang: ["en", "zh"], topic: "unknown", sku: skus.SG },
    "zh",
    catalogue,
    overview,
    "overview",
  );
  assert.deepEqual(fallback, {
    ...state,
    market: "SG",
    topic: "plan",
    sku: null,
  });
  assert.equal(
    readSession(
      { topic: "products", sku: "missing" },
      "en",
      catalogue,
      overview,
      "host",
    ).sku,
    null,
  );
});

test("only exact, local catalogue entries with bounded whole quantities enter baskets", () => {
  assert.deepEqual(example("SG", catalogue, overview), { "001": 2 });
  assert.deepEqual(
    example("SG", { ...catalogue, SG: { edition: "", items: [] } }, overview),
    {},
  );
  for (const count of ["", "-1", "0.5", "NaN", "100", "2:extra", "2:"]) {
    const state = readSession(
      { SG: "001:" + count + ",002:1,801:1,unknown:1", MY: "801:0" },
      "en",
      catalogue,
      overview,
      "host",
    );
    assert.deepEqual(state.baskets, { SG: {}, MY: { "801": 0 } });
  }
  const list = Array.from({ length: maxRows + 1 }, (_, i) => ({
    ...item,
    sku: String(i),
  }));
  const state = readSession(
    { SG: list.map((p) => p.sku + ":99").join(",") },
    "en",
    { ...catalogue, SG: { ...catalogue.SG, items: list } },
    overview,
    "host",
  );
  assert.equal(Object.keys(state.baskets.SG).length, maxRows);
});

const supplied = {
  lead: "private-id",
  event: "private-event",
  message: "private-text",
  visibility: "team",
  rp: "0.01",
  pv: "9999",
  bv: "9999",
  source: "https://example.test",
  title: "Untrusted",
};
function parse(link: string) {
  const url = new URL(link, "https://example.test");
  return { path: url.pathname, params: Object.fromEntries(url.searchParams) };
}

test("session links round-trip public choices and strip private details", () => {
  const state = readSession(
    { ...supplied, topic: "basket", market: "MY", SG: "001:3", MY: "801:4" },
    "zh",
    catalogue,
    overview,
    "host",
  );
  const link = parse(sessionLink(state, "overview"));
  assert.deepEqual(link, {
    path: "/resources/session",
    params: {
      topic: "basket",
      market: "MY",
      lang: "zh",
      view: "overview",
      SG: "001:3",
      MY: "801:4",
    },
  });
  assert.deepEqual(
    readSession(link.params, "en", catalogue, overview, "overview"),
    state,
  );
  const retail = parse(
    sessionLink({ ...state, topic: "products", sku: skus.MY }, "products"),
  );
  assert.deepEqual(retail.params, {
    topic: "products",
    market: "MY",
    lang: "zh",
    sku: skus.MY,
    view: "products",
  });
});

test("clearing a basket survives switching views and drafting a private HHH", () => {
  const cleared = readSession(
    { topic: "basket", SG: "" },
    "en",
    catalogue,
    overview,
    "host",
  );
  assert.deepEqual(cleared.baskets.SG, {});
  for (const view of ["overview", "host"] as const) {
    const { params } = parse(sessionLink(cleared, view));
    assert.deepEqual(
      readSession(params, "en", catalogue, overview, view),
      cleared,
    );
  }
  const { params } = parse(sessionLink(cleared, "hhh"));
  assert.equal(guideDraft(params, catalogue, overview).reflections, "");
});

test("HHH uses the active basket only, recomputes the total from the catalogue and starts private", () => {
  const state = readSession(
    { ...supplied, topic: "basket", market: "MY", SG: "001:3", MY: "801:4" },
    "zh",
    catalogue,
    overview,
    "host",
  );
  const { path, params } = parse(sessionLink(state, "hhh"));
  assert.equal(path, "/briefings/new");
  assert.deepEqual(params, {
    kind: "HHH",
    guide: "1",
    topic: "basket",
    market: "MY",
    lang: "zh",
    MY: "801:4",
  });
  assert.deepEqual(
    guideDraft({ ...params, ...supplied }, catalogue, overview),
    {
      title: "PV / BV · MY",
      reflections: "购物篮示例 · 2025-02-03\nRM 40.00 · 12 PV · 32 BV",
      visibility: "private",
      lang: "zh",
    },
  );
  for (const SG of ["001:0", "002:2", "unknown:2", ""])
    assert.equal(
      guideDraft({ topic: "basket", SG }, catalogue, overview).reflections,
      "",
    );
});

test("product HHH uses only the reviewed link or catalogue identifier, never query text", () => {
  const state = readSession(
    { ...supplied, topic: "products", sku: skus.SG },
    "en",
    catalogue,
    overview,
    "host",
  );
  const { params } = parse(sessionLink(state, "hhh"));
  assert.deepEqual(params, {
    kind: "HHH",
    guide: "1",
    topic: "products",
    market: "SG",
    lang: "en",
    sku: skus.SG,
  });
  const q = { ...params, ...supplied };
  assert.deepEqual(guideDraft(q, catalogue, overview), {
    title: "product-1 · SG",
    reflections: sources.SG,
    visibility: "private",
    lang: "en",
  });
  assert.equal(
    guideDraft({ ...q, sku: "002" }, catalogue, overview).reflections,
    "SKU 002",
  );
  assert.equal(
    guideDraft({ ...q, sku: "unknown" }, catalogue, overview).reflections,
    "",
  );
  assert.equal(
    guideDraft({ ...q, topic: "questions" }, catalogue, overview).reflections,
    "",
  );
});
