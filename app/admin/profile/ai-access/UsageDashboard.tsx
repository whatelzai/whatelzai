"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, ChevronDown, RefreshCw } from "lucide-react";
import AdminLink from "@/components/admin/AdminLink";
import { adminUrl } from "@/lib/admin-url";
import type { UsageSnapshot, UsageGroup, UsagePeriod } from "@/lib/admin-usage";

const tabs = {
  actions: "MCP actions",
  visits: "Admin visits",
  audits: "Audits",
};
const format = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Singapore",
  day: "numeric",
  month: "short",
  year: "numeric",
});
const stamp = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Singapore",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
function rate(n: number, calls: number) {
  return calls ? ((100 * n) / calls).toFixed(1).replace(/\.0$/, "") + "%" : "—";
}
type Item = UsageSnapshot["actions"]["items"][number];
function Row({
  item,
  visit,
  max,
}: {
  item: Item;
  visit: boolean;
  max: number;
}) {
  const line = (
    <>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2">
          <b className="text-sm font-semibold [overflow-wrap:anywhere]">
            {item.name}
          </b>
          {item.signal && (
            <span
              className={
                item.signal.startsWith("Review")
                  ? "rounded bg-yellow-100 px-1.5 text-xs"
                  : "text-xs text-zinc-500"
              }
            >
              {item.signal}
            </span>
          )}
        </div>
        {item.last && (
          <div className="mt-1 text-xs text-zinc-600">
            {item.days} active {item.days === 1 ? "day" : "days"} · Last{" "}
            {stamp.format(item.last)}
            {item.failed > 0 && " · " + item.failed + " failed"}
          </div>
        )}
        {item.calls > 0 && (
          <div className="mt-2 h-1 rounded-full bg-zinc-100" aria-hidden>
            <div
              className="h-full min-w-1 rounded-full bg-yellow-400"
              style={{ width: (100 * item.calls) / max + "%" }}
            />
          </div>
        )}
      </div>
      <b className="min-w-8 text-right text-base tabular-nums">{item.calls}</b>
    </>
  );
  if (visit || !item.calls)
    return <div className="flex items-center gap-3 py-3">{line}</div>;
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-center gap-3 py-4 [&::-webkit-details-marker]:hidden">
        {line}
        <ChevronDown aria-hidden size={16} className="group-open:rotate-180" />
      </summary>
      <div className="pb-4 text-sm tabular-nums">
        <p>
          {rate(item.calls - item.failed, item.calls)} succeeded ·{" "}
          {rate(item.failed, item.calls)} failed · {item.mean} ms avg.
        </p>
        {item.clients.map((c) => (
          <div
            key={c.label}
            className="mt-2 flex flex-wrap items-baseline justify-between gap-x-2 text-xs text-zinc-600"
          >
            <span>{c.label}</span>
            <span>
              {c.calls} {c.calls === 1 ? "call" : "calls"} · {c.failed} failed ·{" "}
              {c.mean} ms avg.
            </span>
          </div>
        ))}
      </div>
    </details>
  );
}
export function UsageDashboard({
  reports,
}: {
  reports: Record<UsagePeriod, UsageSnapshot> | null;
}) {
  const [period, setPeriod] = useState<UsagePeriod>("30");
  const [group, setGroup] = useState<UsageGroup>("actions");
  const [pending, start] = useTransition();
  const router = useRouter();
  const report = reports?.[period];
  const data = report?.[group];
  const covered =
    report && data && data.since !== null && data.since < report.until;
  const used = data?.items.filter((i) => i.calls) ?? [];
  const idle = data?.items.filter((i) => !i.calls) ?? [];
  const reviews =
    reports?.["90"][group].items.filter((i) =>
      i.signal?.startsWith("Review"),
    ) ?? [];
  const visit = group === "visits";
  return (
    <section className="text-zinc-900" aria-busy={pending}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <AdminLink
          href={adminUrl("/admin/profile/ai-access")}
          className="flex min-h-11 items-center gap-1 text-sm"
        >
          <ArrowLeft size={16} aria-hidden /> Sessions
        </AdminLink>
        <button
          type="button"
          disabled={pending}
          onClick={() => start(() => router.refresh())}
          className="flex items-center gap-2 text-sm"
        >
          <RefreshCw
            aria-hidden
            size={15}
            className={pending ? "animate-spin" : ""}
          />{" "}
          {pending ? "Refreshing…" : "Refresh"}
        </button>
      </div>
      <div className="my-3 flex flex-wrap items-center justify-between gap-2">
        <h1 className="access-heading">Usage</h1>
        <select
          className="min-h-11 rounded-xl border border-zinc-200 bg-white px-3 text-sm"
          aria-label="Usage period"
          value={period}
          onChange={(e) => setPeriod(e.target.value as UsagePeriod)}
        >
          <option value="30">Last 30 days</option>
          <option value="90">Last 90 days</option>
          <option value="month">Last month</option>
        </select>
      </div>
      {!report || !data ? (
        <p role="alert">Usage could not be loaded. Refresh to try again.</p>
      ) : (
        <>
          <div
            role="group"
            aria-label="Usage type"
            className="flex border-b border-zinc-200"
          >
            {(Object.keys(tabs) as UsageGroup[]).map((key) => (
              <button
                type="button"
                key={key}
                aria-pressed={group === key}
                onClick={() => setGroup(key)}
                className={
                  "-mb-px flex-1 border-b-[3px] text-sm " +
                  (group === key
                    ? "border-yellow-400 font-semibold"
                    : "border-transparent text-zinc-600")
                }
              >
                {tabs[key]}
              </button>
            ))}
          </div>
          <div key={group + period}>
            <dl className="my-5 grid grid-cols-3 gap-2 tabular-nums">
              {[
                [visit ? "Visits" : "Calls", data.calls],
                ["Active days", data.days],
                visit
                  ? ["Features", used.length]
                  : ["Success", rate(data.calls - data.failed, data.calls)],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs text-zinc-600">{label}</dt>
                  <dd className="mt-1 text-2xl font-semibold">
                    {covered ? value : "—"}
                  </dd>
                </div>
              ))}
            </dl>
            <div className="text-xs leading-relaxed text-zinc-600">
              <p>
                {format.format(report.from)} – {format.format(report.until - 1)}{" "}
                SGT
              </p>
              {data.since === null ? (
                <p>
                  Tracking starts with the first recorded{" "}
                  {visit ? "visit" : "MCP call"}.
                </p>
              ) : (
                data.since > report.from && (
                  <p>
                    Tracking began {format.format(data.since)}. Earlier activity
                    is unknown.
                  </p>
                )
              )}
              <p>
                {visit
                  ? "A visit counts after two visible seconds. Quick returns within 30 seconds count once."
                  : group === "audits"
                    ? "Tool discovery and calls marked as audits appear here."
                    : "Includes reads and writes. Discovery and marked audits are counted separately."}
              </p>
            </div>
            {group !== "audits" && (
              <details className="my-5 border-l-4 border-yellow-400 pl-3 text-sm">
                <summary className="cursor-pointer py-3 font-semibold">
                  Monthly review{" "}
                  {reviews.length > 0 && " · " + reviews.length + " flagged"}
                </summary>
                <p className="mb-1 text-xs font-semibold tracking-wide">
                  SIMPLIFY · CONSISTENCY · ENERGY
                </p>
                <p lang="zh-Hans">
                  复杂的东西简单做，简单的东西重复做，重复的东西喜欢做。
                </p>
                <p className="my-3">
                  What can I simplify? What’s worth repeating? What deserves my
                  best energy next month?
                </p>
                <p className="text-xs leading-relaxed text-zinc-600">
                  As of {format.format(report.now)}, review items idle for 30
                  days. After 90 days, consider retiring them.{" "}
                  {visit
                    ? ""
                    : "Check actions with only failed calls in the past 30 days. Keep recovery tools. "}
                  Nothing is removed automatically.
                </p>
                {reviews.map((i) => (
                  <p
                    key={i.name}
                    className="mt-2 flex flex-wrap justify-between gap-x-2 text-xs [overflow-wrap:anywhere]"
                  >
                    <b>{i.name}</b>
                    {i.signal}
                  </p>
                ))}
              </details>
            )}
            <div className="mt-4 divide-y divide-zinc-200 border-y border-zinc-200">
              {used.length ? (
                used.map((item) => (
                  <Row
                    key={item.name}
                    item={item}
                    visit={visit}
                    max={used[0].calls}
                  />
                ))
              ) : (
                <p className="py-5 text-sm">
                  {covered
                    ? visit
                      ? "No visits recorded in this period."
                      : "No calls recorded in this period."
                    : "No tracking data for this period."}
                </p>
              )}
            </div>
            {covered && idle.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer py-4 font-medium">
                  No recorded {visit ? "visits" : "calls"} · {idle.length}
                </summary>
                <div className="divide-y divide-zinc-200">
                  {idle.map((item) => (
                    <Row key={item.name} item={item} visit={visit} max={1} />
                  ))}
                </div>
              </details>
            )}
            {!visit && used.length > 0 && (
              <p className="mt-4 text-xs leading-relaxed text-zinc-600">
                Expand a row for assistant, failures and average server time.
                Assistant names are estimates. Unmarked audits count as regular
                calls.
              </p>
            )}
          </div>
        </>
      )}
    </section>
  );
}
