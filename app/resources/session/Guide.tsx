"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  LockKeyhole,
  NotebookPen,
  Presentation,
  Store,
  UserRound,
} from "lucide-react";
import type { GuideCatalogue, Market } from "@/lib/session-guide/catalogue";
import {
  topics,
  type GuideContent,
  type View,
  type Topic,
  type Language,
} from "@/lib/session-guide/content";
import {
  sessionLink,
  topicLabels,
  type Session,
} from "@/lib/session-guide/session";
import { Catalogue } from "./Catalogue";

type Props = {
  view: View;
  initial: Session;
  content: GuideContent;
  catalogue: GuideCatalogue;
};

export default function Guide({ view, initial, content, catalogue }: Props) {
  const [session, set] = useState(initial);
  const [leaving, leave] = useState(false);
  const exit = useRef<HTMLDialogElement>(null);
  const { topic, lang, sku, market } = session;
  const text = (en: string, zh: string) => (lang === "zh" ? zh : en);
  const labels = topicLabels(lang);
  const host = view === "host",
    productsOnly = view === "products";
  const prompt = content.prompts[topic];
  const ask = sku ? content.productPrompts[sku]?.[lang].body : null;

  function change(patch: Partial<Session>) {
    set((prev) => ({ ...prev, ...patch }));
    window.scrollTo(0, 0);
  }
  function go(next: Topic) {
    change({ topic: next, sku: null });
  }
  function switchMarket(next: Market) {
    if (next === market) return;
    const card = content.products.find((item) => item.skus[market] === sku);
    change({ market: next, sku: card?.skus[next] ?? null });
  }
  function openView(next: View) {
    // Full navigation drops the old RSC payload and host UI from this entry.
    leave(true);
    const url = new URL(sessionLink(session, next), window.location.origin);
    if (productsOnly) {
      url.searchParams.delete("SG");
      url.searchParams.delete("MY");
    }
    window.location.replace(url.href);
  }
  function close() {
    exit.current?.showModal();
  }
  function wrapUp() {
    window.location.assign(sessionLink(session, "hhh"));
  }
  const nextButton = (key: Topic, label: string) => (
    <button className="primary" onClick={() => go(key)}>
      {label}
      <ArrowRight className="icon" aria-hidden />
    </button>
  );
  const plan = content.plan;
  const unavailable = (
    <p className="empty">
      {text(
        "This guide is unavailable. Please try again later.",
        "指南暂时无法使用，请稍后再试。",
      )}
    </p>
  );

  return (
    <div
      lang={lang === "zh" ? "zh-Hans" : "en"}
      className={"sessionGuide " + (host ? "member" : "present")}
    >
      <header className="top">
        <div className="wrap">
          <div className="bar">
            <div className="brand">
              {host ? (
                <Link
                  prefetch={false}
                  href="/resources"
                  aria-label={text("Back to Resources", "返回资源")}
                >
                  <ChevronLeft className="icon" aria-hidden />
                  <span className="mark" />
                  weOS
                </Link>
              ) : (
                <>
                  <span className="mark" />
                  weOS
                </>
              )}
              <small>
                {host
                  ? text("Resources / Session guide", "资源 / 会面指南")
                  : productsOnly
                    ? text("Amway products", "安利产品")
                    : text("Amway overview", "安利介绍")}
              </small>
            </div>
            <div className="tools">
              <div
                role="group"
                className="switch"
                aria-label={text("Market", "市场")}
              >
                {(["SG", "MY"] as const).map((m) => (
                  <button
                    key={m}
                    onClick={() => switchMarket(m)}
                    aria-pressed={market === m}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <button
                onClick={() =>
                  set({ ...session, lang: lang === "zh" ? "en" : "zh" })
                }
              >
                {text("中文", "EN")}
              </button>
              {!host && (
                <button className="exit" onClick={close}>
                  {text("Exit", "退出")}
                </button>
              )}
            </div>
          </div>
          {!productsOnly && (
            <nav className="tabs" aria-label={text("Topics", "主题")}>
              {topics.map((k) => (
                <button
                  key={k}
                  aria-current={k === topic ? "page" : undefined}
                  onClick={() => go(k)}
                >
                  {labels[k]}
                </button>
              ))}
            </nav>
          )}
        </div>
      </header>
      <div className="wrap area">
        <main className="stage" key={topic}>
          {topic === "plan" &&
            (plan ? (
              <>
                <h1>{plan.intro[lang].title}</h1>
                <p className="lead">{plan.intro[lang].body}</p>
                <div className="panel">
                  <div className="art" aria-hidden />
                  {(["customer", "abo"] as const).map((key) => {
                    const Icon = key === "customer" ? UserRound : Store;
                    return (
                      <div key={key} className="planitem">
                        <Icon className="icon" aria-hidden />
                        <div>
                          <h2>{plan[key][lang].title}</h2>
                          <p>{plan[key][lang].body}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <p className="terms">{plan.limits[lang].body}</p>
                <div className="action">
                  {nextButton(
                    "basket",
                    text("Try a PV / BV example", "试算 PV / BV"),
                  )}
                  <button
                    onClick={() =>
                      host ? go("products") : openView("products")
                    }
                  >
                    {text("Just products", "只看产品")}
                  </button>
                </div>
              </>
            ) : (
              unavailable
            ))}
          {(topic === "products" || topic === "basket") && (
            <>
              <Catalogue
                key={market}
                session={session}
                catalogue={catalogue}
                content={content}
                select={(sku) => change({ sku })}
                update={(basket) =>
                  set({
                    ...session,
                    baskets: { ...session.baskets, [market]: basket },
                  })
                }
              />
              {topic === "basket" && (
                <>
                  {plan && (
                    <div className="explain">
                      {(["pv", "bv"] as const).map((k) => (
                        <p key={k}>
                          <b>{plan[k][lang].title}</b> · {plan[k][lang].body}
                        </p>
                      ))}
                    </div>
                  )}
                  <div className="action">
                    {nextButton(
                      "products",
                      text("Explore products", "了解产品"),
                    )}
                    <button onClick={() => go("questions")}>
                      {labels.questions}
                    </button>
                  </div>
                </>
              )}
              {topic === "products" && !productsOnly && (
                <div className="action">
                  {nextButton(
                    "questions",
                    text("Questions to consider", "想问什么"),
                  )}
                </div>
              )}
            </>
          )}
          {topic === "questions" && (
            <>
              <h1>{text("What’s still unclear?", "还有什么想了解？")}</h1>
              <p className="lead">
                {text(
                  "Take a moment to ask about anything that matters to you.",
                  "可以从你最在意的事情聊起。",
                )}
              </p>
              {content.questions.length ? (
                <div className="panel">
                  {content.questions.map((q, i) => (
                    <div key={i} className="planitem">
                      <span>{i + 1}.</span>
                      <div>
                        <h2>{q[lang].title}</h2>
                        <p>{q[lang].body}</p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                unavailable
              )}
              <div className="action">
                {nextButton("plan", text("Back to the plan", "返回制度介绍"))}
                <button onClick={host ? wrapUp : close}>
                  {text("Finish", "结束")}
                </button>
              </div>
            </>
          )}
          {!productsOnly && <Sources lang={lang} market={market} />}
          {host && (
            <button className="extra" onClick={wrapUp}>
              <NotebookPen className="icon" aria-hidden />
              {text("Wrap up & draft HHH", "整理会后会")}
            </button>
          )}
        </main>
        {host && (
          <aside>
            <div className="line">
              <LockKeyhole className="icon" aria-hidden />
              {text("Host guide", "主持提示")}
            </div>
            {prompt && (
              <>
                <blockquote>
                  {ask ? "“" + ask + "”" : prompt[lang].title}
                </blockquote>
                <p>{prompt[lang].body}</p>
              </>
            )}
            <button
              className="show"
              disabled={leaving}
              onClick={() =>
                openView(topic === "products" ? "products" : "overview")
              }
            >
              <Presentation className="icon" aria-hidden />
              {leaving
                ? text("Opening…", "打开中…")
                : topic === "products"
                  ? text("Show products", "只展示产品")
                  : text("Show friend", "展示给朋友")}
            </button>
            <button className="finish" onClick={wrapUp}>
              <NotebookPen className="icon" aria-hidden />
              {text("Wrap up", "整理会后会")}
            </button>
          </aside>
        )}
      </div>
      {!host && (
        <dialog ref={exit} className="dialog" aria-labelledby="exit-heading">
          <h2 id="exit-heading">{text("End presentation?", "结束展示？")}</h2>
          <p>
            {text(
              "Hand the device back before returning to the host guide.",
              "请先把设备交还给主持人，再返回主持提示。",
            )}
          </p>
          <div className="action">
            <button onClick={() => exit.current?.close()}>
              {text("Keep showing", "继续展示")}
            </button>
            <button
              className="primary"
              disabled={leaving}
              onClick={() => openView("host")}
            >
              <ArrowLeft className="icon" aria-hidden />
              {leaving
                ? text("Opening…", "打开中…")
                : text("Back to host", "返回主持页")}
            </button>
          </div>
        </dialog>
      )}
    </div>
  );
}

function Sources({ lang, market }: { lang: Language; market: Market }) {
  const base =
    market === "SG"
      ? "https://www.amway.sg/roc-sec"
      : "https://www.amway.my/policy-terms/roc-sec";
  const zh = lang === "zh";
  return (
    <details>
      <summary>{zh ? "资料与说明" : "Sources & limits"}</summary>
      <p className="caption">
        {zh
          ? "决定前请核对当地最新价单、制度与产品标签。这里仅供演示，无法下单。"
          : "Check the latest local price list, plan and product label before deciding. This guide cannot place orders."}
      </p>
      <a
        target="_blank"
        rel="noopener noreferrer"
        href="https://support.msb.amway.com/hc/en-us/articles/27112356422804-Definitions-of-PV-and-BV"
      >
        {zh ? "安利对 PV 和 BV 的定义" : "How Amway defines PV and BV"} ↗
      </a>
      <a target="_blank" rel="noopener noreferrer" href={base + "8"}>
        {zh ? "安利讲解守则" : "Amway presentation rules"} · {market} ↗
      </a>
      <a target="_blank" rel="noopener noreferrer" href={base + "5"}>
        {zh ? "推荐人责任" : "Sponsor responsibilities"} · {market} ↗
      </a>
    </details>
  );
}
