import { useState } from "react";
import {
  ArrowLeft,
  ChevronRight,
  Package,
  Search,
  Plus,
  X,
} from "lucide-react";
import {
  totals,
  type GuideCatalogue,
  type GuideProduct,
} from "@/lib/session-guide/catalogue";
import {
  calculable,
  example,
  maxRows,
  money,
  type Basket,
  type Session,
} from "@/lib/session-guide/session";
import type { GuideContent, ProductCard } from "@/lib/session-guide/content";

type Props = {
  session: Session;
  catalogue: GuideCatalogue;
  content: GuideContent;
  select: (sku: string | null) => void;
  update: (basket: Basket) => void;
};
function Picture({ card }: { card?: ProductCard }) {
  return card ? (
    <span className={"thumb " + card.art} aria-hidden />
  ) : (
    <Package className="thumb" strokeWidth={1} aria-hidden />
  );
}
export function Catalogue({
  session,
  catalogue,
  content,
  select,
  update,
}: Props) {
  const [query, search] = useState("");
  const [limit, show] = useState(6);
  const { sku, market, lang, topic } = session;
  const basket = session.baskets[market];
  const { items, edition } = catalogue[market];
  const text = (en: string, zh: string) => (lang === "zh" ? zh : en);
  const price = (item: GuideProduct) =>
    item.rp === null ? text("Check price", "待核价") : money(item.rp, market);
  const date = edition
    ? new Date(edition + "T00:00:00Z").toLocaleDateString(
        lang === "zh" ? "zh-CN" : "en-GB",
        { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" },
      )
    : "";
  const dateLabel = (
    <p className="caption edition">
      {market} · {text("Example prices from ", "示例价单日期 ")}
      {date}
    </p>
  );
  const cards = content.products;
  const cardFor = (item: GuideProduct) =>
    cards.find((p) => p.skus[market] === item.sku);
  const name = (item: GuideProduct) => cardFor(item)?.[lang].title ?? item.name;
  const pack = (item: GuideProduct) =>
    cardFor(item)?.pack[lang] ??
    [item.brand, item.pack].filter(Boolean).join(" · ");
  const current = items.find((p) => p.sku === sku);
  const points = topic === "basket";
  if (!edition || !items.length)
    return (
      <p className="empty">
        {text("The ", "")}
        {market}
        {text(
          " list is unavailable. Try the other market or reload later.",
          " 目录暂时无法使用，请切换市场或稍后重新加载。",
        )}
      </p>
    );
  if (!points && current) {
    const card = cardFor(current);
    return (
      <div className="productDetail">
        <button className="back" onClick={() => select(null)}>
          <ArrowLeft className="icon" aria-hidden />
          {text("All products", "所有产品")}
        </button>
        <div className="showcase">
          <Picture card={card} />
          <div>
            <small>
              {market} · {current.sku}
            </small>
            <h1>{name(current)}</h1>
            <p>{pack(current)}</p>
            <strong>{price(current)}</strong>
          </div>
        </div>
        <div className="facts">
          {card ? (
            <>
              <div>
                <h2>{text("What it does", "产品用途")}</h2>
                <p>{card[lang].body}</p>
              </div>
              <div>
                <h2>{text("How to use it", "使用方法")}</h2>
                <p>{card.usage[lang]}</p>
              </div>
              <a
                href={card.sources[market]}
                target="_blank"
                rel="noopener noreferrer"
              >
                {text("Amway product guide", "安利产品说明")} ↗
              </a>
            </>
          ) : (
            <p>
              {text(
                "Catalogue listing only. Check the local product label for directions.",
                "仅有目录资料。使用方法请参考当地产品标签。",
              )}
            </p>
          )}
          <p className="caption">
            {text("Retail example from ", "零售价示例来自 ")}
            {date} ·{" "}
            {text(
              "Check the current label and price.",
              "请核对最新标签和售价。",
            )}
          </p>
        </div>
      </div>
    );
  }
  const q = query.trim().toLowerCase();
  const matches = q
    ? items.filter((item) =>
        [
          item.name,
          item.brand,
          item.category,
          item.sku,
          item.pack,
          cardFor(item)?.zh.title,
          cardFor(item)?.pack.zh,
          cardFor(item)?.en.title,
        ]
          .join(" ")
          .toLowerCase()
          .includes(q),
      )
    : [];
  const keys = Object.keys(basket);
  const selected = keys.flatMap((key) => items.filter((p) => p.sku === key));
  const sum = points ? totals(items, basket) : null;
  function adjust(item: GuideProduct, delta: number) {
    const quantity = (basket[item.sku] ?? 0) + delta;
    if (quantity >= 0 && quantity <= 99)
      update({ ...basket, [item.sku]: quantity });
  }
  function result(item: GuideProduct) {
    const used = keys.includes(item.sku);
    const full = keys.length >= maxRows && !used;
    const ok = calculable(item);
    const disabled = points && (!ok || full || basket[item.sku] === 99);
    return (
      <button
        type="button"
        className="row"
        key={item.sku}
        disabled={disabled}
        onClick={() => {
          if (!points) {
            select(item.sku);
            return;
          }
          adjust(item, 1);
          search("");
          show(6);
        }}
      >
        <Picture card={cardFor(item)} />
        <span className="copy">
          <strong>{name(item)}</strong>
          <small>
            {[pack(item), q ? item.sku : ""].filter(Boolean).join(" · ")}
          </small>
          {points && (
            <small>
              {!ok
                ? text("No exact price or points", "价格或点数不完整")
                : full
                  ? text("Basket full", "购物篮已满")
                  : item.pv + " PV · " + item.bv + " BV"}
            </small>
          )}
        </span>
        <span className="price">{price(item)}</span>
        {points ? (
          <Plus className="icon" aria-hidden />
        ) : (
          <ChevronRight className="icon" aria-hidden />
        )}
      </button>
    );
  }
  const placeholder = points
    ? text("Add by name or SKU", "按名称或编号添加产品")
    : text("Search by product or SKU", "搜索产品或编号");
  const lookup = (
    <>
      <label className="lookup">
        <Search aria-hidden size={19} />
        <input
          type="search"
          value={query}
          autoComplete="off"
          maxLength={100}
          aria-label={placeholder}
          placeholder={placeholder}
          onChange={(e) => {
            search(e.target.value);
            show(6);
          }}
        />
      </label>
      {q && (
        <div className="results">
          {matches.length ? (
            matches.slice(0, limit).map(result)
          ) : (
            <p>{text("No matching products.", "未找到相关产品。")}</p>
          )}
          {matches.length > limit && (
            <button className="more clean" onClick={() => show(limit + 12)}>
              {text("Show more", "显示更多")}
            </button>
          )}
        </div>
      )}
    </>
  );
  if (!points)
    return (
      <>
        <h1>{text("Product knowledge", "产品知识")}</h1>
        <p className="lead">
          {text(
            "Pick a guide below or search the full price list.",
            "点选下方的产品指南，或搜索完整价单。",
          )}
        </p>
        {lookup}
        {!q &&
          cards
            .map((card) => items.find((p) => p.sku === card.skus[market]))
            .map((item) => item && result(item))}
        {dateLabel}
      </>
    );
  return (
    <>
      <div className="line">
        <h1>{text("Example basket", "购物篮示例")}</h1>
        <button
          className="clean"
          onClick={() => {
            update(example(market, catalogue, content));
            search("");
          }}
        >
          {text("Reset", "重置")}
        </button>
      </div>
      {dateLabel}
      {sum ? (
        <div className="metric" aria-live="polite" aria-atomic="true">
          <div>
            <small>{text("Retail total", "零售总额")}</small>
            <strong>{money(sum.rp, market)}</strong>
          </div>
          <div>
            <small>PV</small>
            <strong>{sum.pv}</strong>
          </div>
          <div>
            <small>BV</small>
            <strong>{sum.bv}</strong>
          </div>
        </div>
      ) : (
        <p className="empty">
          {text("No exact total available.", "暂时无法精确计算。")}
        </p>
      )}
      {lookup}
      <div>
        {selected.map((item) => {
          const count = basket[item.sku];
          return (
            <div key={item.sku} className="row">
              <Picture card={cardFor(item)} />
              <div className="copy">
                <strong>{name(item)}</strong>
                <small>
                  {price(item)} · {item.pv} PV · {item.bv} BV
                </small>
              </div>
              <div className="stepper">
                {count ? (
                  <button
                    aria-label={text("Remove one ", "减少一件 ") + name(item)}
                    onClick={() => adjust(item, -1)}
                  >
                    −
                  </button>
                ) : (
                  <button
                    aria-label={text("Remove row ", "移除产品 ") + name(item)}
                    onClick={() => {
                      const next = { ...basket };
                      delete next[item.sku];
                      update(next);
                    }}
                  >
                    <X size={15} aria-hidden />
                  </button>
                )}
                <span className="qty">{count}</span>
                <button
                  aria-label={text("Add one ", "增加一件 ") + name(item)}
                  disabled={count >= 99}
                  onClick={() => adjust(item, 1)}
                >
                  +
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
