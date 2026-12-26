"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import AdminLink from "@/components/admin/AdminLink";
import { adminUrl } from "@/lib/admin-url";
import {
  ChartNoAxesColumn,
  ChevronDown,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import type { AccessSession } from "@/lib/auth/ai-access";
import { useAdminPreferences } from "@/components/admin/AdminPreferences";

const stamp = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Singapore",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function timestamp(value: string | null, fallback = "Not recorded") {
  return value ? (
    <time dateTime={value} className="tabular-nums">
      {stamp.format(new Date(value))}
    </time>
  ) : (
    fallback
  );
}

const labels = {
  consent: "App name at consent (self-reported)",
  owner: "Label you selected at sign-in",
  metadata: "Hosted app metadata",
  callback: "Return host hint (unverified)",
  stored: "Saved sign-in label (unverified)",
  client: "Reported by client",
  agent: "Client hint at sign-in",
  manual: "API token",
  unknown: "No app name recorded",
};

type Snapshot = { sessions: AccessSession[]; checkedAt: string };

export function AccessDashboard({ snapshot }: { snapshot: Snapshot | null }) {
  const { t } = useAdminPreferences();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [notice, setNotice] = useState("");
  const [selection, setSelection] = useState<AccessSession | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const all = snapshot?.sessions ?? [];
  const active = all.filter((s) => s.status === "Active");
  const views = {
    Active: active,
    Elevated: active.filter((s) => s.elevated),
    Unknown: active.filter((s) => s.source === "unknown"),
    History: all.filter((s) => s.status !== "Active"),
  };
  const [filter, setFilter] = useState<keyof typeof views>("Active");
  const rows = views[filter];
  const refresh = () => start(() => router.refresh());

  async function revoke() {
    if (!selection || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        "/api/admin/tokens/" + selection.id + "/revoke",
        { method: "POST", redirect: "error" },
      );
      if (!response.ok || !(await response.json()).ok) throw Error();
      dialog.current?.close();
      setNotice(
        "Revoked session " +
          selection.id.slice(0, 8) +
          ". Other sessions are unchanged.",
      );
      refresh();
    } catch {
      setError(
        "Could not confirm revocation. Refresh the list to check its status.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="text-zinc-900">
      <header className="flex items-center justify-between gap-1 pt-2 flex-wrap">
        <h1 className="access-heading">{t("AI access")}</h1>
        <AdminLink
          prefetch={false}
          href={adminUrl("/admin/profile/ai-access?tab=usage")}
          className="ml-auto flex min-h-11 items-center gap-1.5 rounded-xl bg-yellow-300 px-3 text-sm font-semibold"
        >
          <ChartNoAxesColumn size={17} aria-hidden />
          {t("Usage")}
        </AdminLink>
        <button
          type="button"
          className="flex items-center gap-2 rounded-lg px-3 text-sm hover:underline disabled:opacity-50"
          disabled={busy || pending}
          onClick={() => {
            setNotice("");
            refresh();
          }}
        >
          <RefreshCw
            aria-hidden
            size={16}
            className={pending ? "animate-spin" : ""}
          />
          {pending ? "Refreshing…" : "Refresh"}
        </button>
      </header>
      {!snapshot ? (
        <p className="py-6" role="alert">
          Unable to load sessions. Refresh to try again.
        </p>
      ) : (
        <>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-zinc-600">
            Each sign-in or API token is a separate session. Check the dates and
            permissions before revoking access. App names can be self-reported.
          </p>
          <div
            role="group"
            aria-label="Filter sessions"
            className="my-5 grid grid-cols-4 border-b border-zinc-200"
          >
            {(Object.keys(views) as (keyof typeof views)[]).map((key) => (
              <button
                key={key}
                aria-pressed={filter === key}
                type="button"
                onClick={() => setFilter(key)}
                className={
                  "-mb-px border-b-2 py-3 text-left " +
                  (filter === key
                    ? "border-yellow-400"
                    : "border-transparent text-zinc-600 hover:underline")
                }
              >
                <span className="block text-xs sm:text-sm">{key}</span>
                <span className="mt-1 block text-2xl font-semibold tabular-nums">
                  {views[key].length}
                </span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 className="font-semibold">
              {
                {
                  Active: "Active sessions",
                  Elevated: "Elevated permissions",
                  Unknown: "Unidentified apps",
                  History: "Expired and revoked",
                }[filter]
              }
            </h2>
            <p className="text-xs text-zinc-600">
              Checked {timestamp(snapshot.checkedAt)} SGT
            </p>
          </div>
          {filter === "Unknown" && (
            <p className="mt-2 text-sm text-zinc-600">
              These sessions have no recognisable app name. Compare the sign-in
              time with your activity. A new sign-in records the return host.
            </p>
          )}
          {filter === "Elevated" && (
            <p className="mt-2 text-sm text-zinc-600">
              These sessions have full owner access or extra permissions such as
              deleting content or publishing posts.
            </p>
          )}
          <div role="status" className="text-sm empty:hidden py-3">
            {notice}
          </div>
          <div
            className="mt-3 divide-y divide-zinc-200 border-y border-zinc-200"
            aria-busy={pending}
          >
            {rows.length === 0 && (
              <p className="py-8 text-sm text-zinc-600">
                {
                  {
                    Active: "No active sessions.",
                    Elevated: "No active sessions with elevated permissions.",
                    Unknown: "No unidentified apps.",
                    History: "No expired or revoked sessions.",
                  }[filter]
                }
              </p>
            )}
            {rows.map((s) => (
              <details key={s.id} className="group">
                <summary className="grid cursor-pointer list-none grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 py-4 sm:grid-cols-[minmax(0,1fr)_11rem_11rem_auto] [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0">
                    <span className="block font-semibold [overflow-wrap:anywhere]">
                      <bdi>{s.title}</bdi>{" "}
                      <span className="ml-1 text-xs font-normal text-zinc-600">
                        #{s.id.slice(0, 8)}
                      </span>
                    </span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-zinc-600">
                      {s.elevated && (
                        <ShieldAlert
                          size={15}
                          aria-label="Elevated permissions"
                          className="text-amber-600"
                        />
                      )}
                      {s.workspace} · {s.access}
                      {s.status !== "Active"
                        ? " · " + s.status
                        : s.idle && (
                            <span className="font-medium text-zinc-900">
                              · Idle 90+ days
                            </span>
                          )}
                    </span>
                    {s.oauth && (
                      <span className="block text-xs text-zinc-600 [overflow-wrap:anywhere]">
                        {s.source === "unknown" && s.writeHint
                          ? `Last recorded write from ${s.writeHint} (unverified)`
                          : s.callback || labels[s.source]}
                      </span>
                    )}
                  </span>
                  <span className="col-start-1 row-start-2 flex flex-wrap gap-x-2 text-[13px] sm:col-auto sm:row-auto sm:block">
                    <span className="block w-16 text-xs text-zinc-600 sm:mb-1">
                      {s.oauth ? "Signed in" : "Issued"}
                    </span>
                    {timestamp(s.started)}
                  </span>
                  <span className="col-start-1 row-start-3 flex flex-wrap gap-x-2 text-[13px] sm:col-auto sm:row-auto sm:block">
                    <span className="block w-16 text-xs text-zinc-600 sm:mb-1">
                      Last used
                    </span>
                    {timestamp(s.used)}
                  </span>
                  <ChevronDown
                    size={18}
                    aria-hidden
                    className="col-start-2 row-start-1 group-open:rotate-180 sm:col-auto sm:row-auto"
                  />
                </summary>
                <div className="mb-4 rounded-xl bg-zinc-50 px-4 py-3 text-sm">
                  <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 [overflow-wrap:anywhere]">
                    <dt className="text-zinc-600">Source</dt>
                    <dd>{labels[s.source]}</dd>
                    {s.consentName && s.consentName !== s.title && (
                      <>
                        <dt className="text-zinc-600">App at consent</dt>
                        <dd>
                          <bdi>{s.consentName}</bdi>
                        </dd>
                      </>
                    )}
                    {s.registration && (
                      <>
                        <dt className="text-zinc-600">Registration</dt>
                        <dd>
                          {s.registration === "CIMD"
                            ? "Hosted metadata (CIMD)"
                            : s.registration === "DCR"
                              ? "Dynamic registration (DCR)"
                              : "Local app"}
                        </dd>
                      </>
                    )}
                    {s.oauth && (
                      <>
                        <dt className="text-zinc-600">Return host</dt>
                        <dd>{s.callback ?? "Not recorded"}</dd>
                      </>
                    )}
                    {s.metadata && (
                      <>
                        <dt className="text-zinc-600">App metadata</dt>
                        <dd>{s.metadata}</dd>
                      </>
                    )}
                    {s.reported && (
                      <>
                        <dt className="text-zinc-600">Client report</dt>
                        <dd>{s.reported} (unverified)</dd>
                      </>
                    )}
                    {s.writeHint && (
                      <>
                        <dt className="text-zinc-600">Last write client</dt>
                        <dd>{s.writeHint} (unverified)</dd>
                      </>
                    )}
                    <dt className="text-zinc-600">
                      {s.revoked ? "Revoked" : "Expires"}
                    </dt>
                    <dd>
                      {timestamp(s.revoked ?? s.expires, "No automatic expiry")}
                    </dd>
                    <dt className="text-zinc-600">Permissions</dt>
                    <dd>
                      {s.permissions}
                      {!s.scopes.includes("*") && (
                        <details className="text-xs text-zinc-600">
                          <summary className="cursor-pointer content-center">
                            Technical scopes
                          </summary>
                          {s.scopes.join(", ")}
                        </details>
                      )}
                    </dd>
                  </dl>
                  {s.status === "Active" && (
                    <div className="mt-4 flex justify-end">
                      <button
                        type="button"
                        disabled={pending || busy}
                        className="rounded-lg border border-red-400 px-4 font-medium hover:underline disabled:opacity-50"
                        onClick={() => {
                          setError("");
                          setSelection(s);
                          dialog.current?.showModal();
                        }}
                      >
                        Revoke session
                      </button>
                    </div>
                  )}
                </div>
              </details>
            ))}
          </div>
          <p className="mt-4 text-xs leading-relaxed text-zinc-600">
            All times are Singapore time. Active means access is still valid.
            Last used includes authenticated MCP and API requests, even if the
            app was running in the background.
          </p>
        </>
      )}
      <dialog
        ref={dialog}
        aria-labelledby="confirm-revoke"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
        className="m-auto w-[min(92vw,420px)] rounded-2xl border border-zinc-200 bg-white p-6 text-zinc-900 backdrop:bg-black/40"
      >
        <h2 className="text-xl font-semibold" id="confirm-revoke">
          Revoke this session?
        </h2>
        {selection && (
          <p className="my-3 text-sm leading-relaxed [overflow-wrap:anywhere]">
            <bdi>{selection.title}</bdi> (#{selection.id.slice(0, 8)}) started{" "}
            {timestamp(selection.started)} SGT. This blocks future requests
            using that credential, including any copies. Other sessions will
            stay connected.
          </p>
        )}
        {error && (
          <p role="alert" className="my-3 text-sm">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            className="rounded-lg px-4 hover:underline"
            onClick={() => dialog.current?.close()}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            className="rounded-lg bg-red-700 px-4 text-white"
            onClick={revoke}
          >
            {busy ? "Revoking…" : "Confirm revoke"}
          </button>
        </div>
      </dialog>
    </section>
  );
}
