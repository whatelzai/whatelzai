import { z } from "zod";
import type { GuideCatalogue } from "./catalogue";

export const planId = "weos-guide-plan-v1";
export const productsId = "weos-guide-products-v1";
export type View = "host" | "overview" | "products";
export type Language = "en" | "zh";
export const topics = ["plan", "basket", "products", "questions"] as const;
export type Topic = (typeof topics)[number];

const str = z.string().trim().min(1);
const translated = z.object({ en: str, zh: str });
const marketKeys = z.object({ SG: str, MY: str });
const copy = z.object({ title: str, body: str });
const productFields = z.object({
  skus: marketKeys,
  pack: translated,
  usage: translated,
  art: z.enum(["liquid", "pads", "wash"]),
  quantity: z.number().int().min(0).max(99),
  sources: z.object({
    SG: z
      .string()
      .regex(/^https:\/\/www\.amway\.sg\/pdpcontent\/SG\/[\w-]+_en\.html$/),
    MY: z
      .string()
      .regex(/^https:\/\/www\.amway\.my\/pdpcontent\/MYBN\/[\w-]+_en\.html$/),
  }),
});
export type Passage = Record<Language, z.infer<typeof copy>>;
export type ProductCard = Passage & z.infer<typeof productFields>;
const sections = ["intro", "customer", "abo", "limits", "pv", "bv"] as const;
export type GuideContent = {
  plan: Record<(typeof sections)[number], Passage> | null;
  questions: Passage[];
  products: ProductCard[];
  prompts: Partial<Record<Topic, Passage>>;
  productPrompts: Record<string, Passage>;
};

const entry = copy.extend({
  collection_id: z.enum([planId, productsId]),
  metadata: z.object({
    audience: z.enum(["friend", "host"]),
    topic: str,
    zh: copy,
  }),
});

// Only allow explicitly reviewed fields into the client. A product-only
// presentation has no plan, business FAQ, host prompts or point values.
export function readGuide(rows: unknown[], view: View): GuideContent {
  const plan: Partial<NonNullable<GuideContent["plan"]>> = {};
  const guide: GuideContent = {
    plan: null,
    questions: [],
    products: [],
    prompts: {},
    productPrompts: {},
  };
  for (const raw of rows) {
    const result = entry.safeParse(raw);
    if (!result.success) continue;
    const {
      collection_id,
      metadata: { topic, zh, audience },
      title,
      body,
    } = result.data;
    const passage = { en: { title, body }, zh };
    if (audience === "host") {
      if (view !== "host") continue;
      if (collection_id === planId) {
        const key = topics.find((k) => topic === "host-" + k);
        if (key) guide.prompts[key] = passage;
      } else if (/^prompt-\d+$/.test(topic)) {
        const skus = z
          .object({ metadata: z.object({ skus: marketKeys }) })
          .safeParse(raw);
        if (skus.success)
          for (const sku of Object.values(skus.data.metadata.skus))
            guide.productPrompts[sku] = passage;
      }
    } else if (collection_id === productsId && /^product-\d+$/.test(topic)) {
      const parsed = z.object({ metadata: productFields }).safeParse(raw);
      if (parsed.success)
        guide.products.push({ ...passage, ...parsed.data.metadata });
    } else if (collection_id === planId && view !== "products") {
      const section = sections.find((s) => s === topic);
      if (section) plan[section] = passage;
      if (/^question-\d+$/.test(topic)) guide.questions.push(passage);
    }
  }
  if (sections.every((s) => plan[s]))
    guide.plan = plan as NonNullable<GuideContent["plan"]>;
  return guide;
}

export function forDisplay(
  catalogue: GuideCatalogue,
  view: View,
): GuideCatalogue {
  if (view !== "products") return catalogue;
  const retail = ({ edition, items }: GuideCatalogue["SG"]) => ({
    edition,
    items: items.map((item) => ({ ...item, pv: null, bv: null })),
  });
  return { SG: retail(catalogue.SG), MY: retail(catalogue.MY) };
}
