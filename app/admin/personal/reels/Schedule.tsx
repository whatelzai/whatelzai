"use client";

import { useEffect, useState } from "react";
import { Music2, RefreshCw, Upload, ArrowUpRight } from "lucide-react";
import type { Job, ReelAccount } from "@/lib/reels/model";
import s from "./schedule.module.css";

export type ConnectionResult = {
  account: ReelAccount;
  outcome: "success" | "error";
};
type Queue = {
  enabled: boolean;
  configured: boolean;
  canConnect: boolean;
  managed: boolean;
  expiresAt: string | null;
  jobs: Job[];
};
type Entry = { file: File; caption: string; path?: string };
type Track = { id: string; title: string; artist: string };
type MetaCheck = {
  followers: number;
  mode: "trial" | "regular";
  tracks: Track[];
};
const accounts = [
  "whatelz.ai",
  "kingstonshuo",
  "elz.ming",
] as const satisfies readonly ReelAccount[];
const roles = {
  "whatelz.ai": "Main · AI & community",
  kingstonshuo: "Chinese community",
  "elz.ming": "Personal",
} as const;
const publishingRule =
  "WhatELZ rechecks followers before posting. Accounts with 200 or more followers use Trial Reels. Below 200, they use regular Reels.";
const endpoint = "/api/reel-bank/schedule";
const hour = 3_600_000;
const singaporeOffset = 8 * hour;
const limit = 168;
const singapore = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Singapore",
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function defaultStart(account: ReelAccount) {
  if (account === "elz.ming") return "";
  // datetime-local represents a wall time, independent of the device zone.
  return new Date((Math.floor(Date.now() / hour) + 1) * hour + singaporeOffset)
    .toISOString()
    .slice(0, 16);
}
function when(value: string | number) {
  return singapore.format(new Date(value));
}
function audience(followers?: number | null, mode?: MetaCheck["mode"] | null) {
  const count =
    followers == null
      ? ""
      : followers.toLocaleString("en-SG") +
        (followers === 1 ? " follower" : " followers");
  const label =
    mode === "trial"
      ? "Trial Reels"
      : mode === "regular"
        ? "Regular Reels"
        : "";
  return [count, label].filter(Boolean).join(" · ");
}
function errorText(e: unknown) {
  return e instanceof Error
    ? e.message
    : "Request failed. Refresh the queue before retrying.";
}

async function request<T>(
  account: ReelAccount,
  body?: object,
  preview?: string,
): Promise<T> {
  const query = new URLSearchParams({ account });
  if (preview) query.set("preview", preview);
  const res = await fetch(body ? endpoint : endpoint + "?" + query, {
    cache: "no-store",
    ...(body && {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, account }),
    }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data)
    throw Error(
      data?.error ||
        "Could not reach the Reel bank. Refresh the queue before retrying.",
    );
  return data;
}

export default function Schedule({
  active,
  initialAccount,
  connection,
}: {
  active: boolean;
  initialAccount?: ReelAccount;
  connection?: ConnectionResult;
}) {
  const [target, setTarget] = useState<{
    account: ReelAccount;
    outcome?: ConnectionResult["outcome"];
  }>(connection ?? { account: initialAccount ?? "whatelz.ai" });
  return (
    <Destination
      key={target.account}
      account={target.account}
      change={(account) => setTarget({ account })}
      connectionError={target.outcome === "error"}
      active={active}
    />
  );
}

function Destination({
  account,
  change,
  connectionError,
  active,
}: {
  account: ReelAccount;
  change: (a: ReelAccount) => void;
  connectionError: boolean;
  active: boolean;
}) {
  const [queue, setQueue] = useState<Queue>();
  const [reload, refresh] = useState(0);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [start, setStart] = useState(() => defaultStart(account));
  const [volume, setVolume] = useState(35);
  const [check, setCheck] = useState<MetaCheck & { checkedAt: number }>();
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState(
    connectionError
      ? "Meta could not complete the connection for @" +
          account +
          ". Check the Instagram account and permissions."
      : "",
  );
  const [selected, select] = useState<string[]>([]);
  const [preview, show] = useState<{ id: string; url: string }>();
  const [filter, setFilter] = useState("all");
  const first = Date.parse(start + "+08:00");
  const timed = Number.isFinite(first);
  const jobs = queue?.jobs ?? [];
  const visible = jobs.filter((j) => filter === "all" || filter === j.state);
  const drafts = visible.filter((j) => j.state === "draft");
  const approvable =
    !!queue?.configured &&
    queue.enabled &&
    !!selected.length &&
    selected.every((id) => drafts.some((j) => j.id === id));

  useEffect(() => {
    if (!active) return;
    let live = true;
    request<Queue>(account)
      .then((data) => {
        if (!live) return;
        setQueue(data);
        select([]);
      })
      .catch((e) => {
        if (live) {
          setQueue(undefined);
          setError(errorText(e));
        }
      });
    return () => {
      live = false;
    };
  }, [active, account, reload]);

  function refreshList() {
    setQueue(undefined);
    setError("");
    select([]);
    show(undefined);
    refresh((n) => n + 1);
  }

  async function run(message: string, action: () => Promise<void>) {
    if (busy) return;
    setError("");
    setNotice("");
    setBusy(message);
    try {
      await action();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy("");
    }
  }

  async function checkMeta() {
    setCheck(undefined);
    const result = await request<MetaCheck>(account, {
      action: "check",
    });
    if (
      !Number.isSafeInteger(result.followers) ||
      result.followers < 0 ||
      !["trial", "regular"].includes(result.mode) ||
      !Array.isArray(result.tracks)
    )
      throw Error(
        "Meta returned incomplete data. Check again before scheduling.",
      );
    setCheck({ ...result, checkedAt: Date.now() });
  }

  function disconnect() {
    if (
      !queue?.managed ||
      !window.confirm(
        "Disconnect @" +
          account +
          " from WhatELZ? This removes the saved connection here. Manage app permissions separately in Meta.",
      )
    )
      return;
    void run("Disconnecting…", async () => {
      try {
        await request(account, { action: "disconnect" });
      } finally {
        setCheck(undefined);
        refreshList();
      }
      setNotice(
        "Removed the saved connection for @" + account + " from WhatELZ.",
      );
    });
  }

  async function openPreview(id: string) {
    show(undefined);
    const { url } = await request<{ url: string }>(account, undefined, id);
    show({ id, url });
  }

  function pick(files: File[]) {
    if (!files.length) return;
    setNotice("");
    select([]);
    if (
      files.length > limit ||
      files.some(
        (f) =>
          !/^[^/\\]+\.mp4$/i.test(f.name) ||
          f.name.length > 255 ||
          !f.size ||
          f.size > 100 * 1024 * 1024,
      )
    ) {
      setError(
        "Choose up to 168 non-empty MP4s. Each must be 100 MiB or smaller with a filename up to 255 characters.",
      );
      return;
    }
    setError("");
    files.sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
    setEntries(files.map((file) => ({ file, caption: "" })));
  }

  async function save() {
    if (!timed || first <= Date.now())
      throw Error("Choose a future start time in Singapore.");
    const taken = jobs.find(
      (j) =>
        [
          "draft",
          "scheduled",
          "preparing",
          "processing",
          "publishing",
        ].includes(j.state) &&
        Date.parse(j.scheduledAt) > first - hour &&
        Date.parse(j.scheduledAt) < first + entries.length * hour,
    );
    if (taken)
      throw Error(
        `A Reel is already planned for ${when(taken.scheduledAt)} SGT. Leave at least one hour between Reels on this account.`,
      );
    const staged = [...entries];
    for (const [index, entry] of staged.entries()) {
      if (entry.path) continue;
      setBusy(`Uploading ${index + 1} of ${entries.length}…`);
      const { file } = entry;
      const { path, url } = await request<{ url: string; path: string }>(
        account,
        { action: "upload", size: file.size },
      );
      const result = await fetch(url, {
        method: "PUT",
        headers: { "Content-Type": "video/mp4" },
        body: file,
      });
      if (!result.ok)
        throw Error("Could not upload " + file.name + ". Retry to resume.");
      staged[index] = { ...entry, path };
      setEntries([...staged]);
    }
    setBusy("Saving drafts…");
    await request(account, {
      action: "draft",
      items: staged.map(({ file, caption, path }, i) => ({
        path,
        filename: file.name,
        caption,
        volume,
        scheduledAt: new Date(first + i * hour).toISOString(),
      })),
    });
    setNotice(
      `Saved ${entries.length} for @${account}. Select drafts below to approve them.`,
    );
    setEntries([]);
    setStart(defaultStart(account));
    setFilter("draft");
    refreshList();
  }

  function commit(action: "approve" | "cancel") {
    const approve = action === "approve";
    if (
      approve &&
      (!approvable ||
        drafts.some(
          (j) =>
            selected.includes(j.id) && Date.parse(j.scheduledAt) <= Date.now(),
        ))
    ) {
      setError(
        "Only future drafts can be scheduled. Cancel expired drafts and choose a new time.",
      );
      return;
    }
    const count = selected.length;
    const label = count === 1 ? "1 Reel" : count + " Reels";
    if (
      !window.confirm(
        approve
          ? `Approve ${label} for automatic posting on @${account} at the selected times with trending music?\n\n${publishingRule}`
          : `Cancel ${label} for @${account}? They will leave the queue.`,
      )
    )
      return;
    void run(approve ? "Scheduling…" : "Cancelling…", async () => {
      try {
        await request(account, { action, ids: selected });
      } finally {
        refreshList();
      }
      setFilter(approve ? "scheduled" : "all");
      setNotice(label + (approve ? " scheduled." : " cancelled."));
    });
  }

  return (
    <fieldset
      className={s.schedule}
      disabled={!!busy}
      aria-label="Instagram schedule"
    >
      <div className={s.roster} role="group" aria-label="Instagram accounts">
        {accounts.map((name) => (
          <div key={name} data-active={name === account}>
            <label>
              <input
                type="radio"
                name="instagram"
                value={name}
                checked={name === account}
                onChange={() => {
                  if (
                    !entries.length ||
                    window.confirm(
                      "Discard this unsaved batch and switch accounts?",
                    )
                  )
                    change(name);
                }}
              />
              <strong>@{name}</strong>
              <span>{roles[name]}</span>
            </label>
            {name === "kingstonshuo" ? (
              <a
                href="https://www.threads.com/"
                target="_blank"
                rel="noopener noreferrer"
              >
                Set up Threads <ArrowUpRight size={14} aria-hidden />
              </a>
            ) : (
              <span>On Threads</span>
            )}
          </div>
        ))}
        <div>
          <strong>@elzinsg</strong>
          <span>Following only</span>
        </div>
      </div>
      <p className={s.note}>
        Threads status is owner-reported. This queue posts only to Instagram.
      </p>
      <div className={s.toolbar}>
        <div className={s.mode}>
          <strong>
            {account === "kingstonshuo"
              ? "Chinese"
              : account === "elz.ming"
                ? "Personal"
                : "English"}{" "}
            Reels
          </strong>
          <p>{publishingRule}</p>
        </div>
        <button
          disabled={!queue?.configured}
          onClick={() => void run("Checking Meta…", checkMeta)}
        >
          <Music2 size={16} />
          Check followers &amp; music
        </button>
      </div>
      {queue && (
        <div className={s.toolbar}>
          <div className={s.mode} role="status">
            <p>
              {queue.configured
                ? queue.managed
                  ? "Meta connection saved"
                  : "Meta access configured"
                : "Meta access needs setup"}
              {queue.managed &&
                queue.expiresAt &&
                Number.isFinite(Date.parse(queue.expiresAt)) &&
                " · Token expiry " + when(queue.expiresAt) + " SGT"}
            </p>
            {(!queue.configured || !queue.enabled) && (
              <p>
                {!queue.enabled && "Automatic publishing is off. "}You can save
                drafts. Scheduling is disabled.
              </p>
            )}
          </div>
          {queue.canConnect && (
            <form
              method="post"
              action="/api/reel-bank/connect"
              onSubmit={(e) => {
                if (
                  entries.length &&
                  !window.confirm(
                    "Discard your unsaved batch and continue to Meta?",
                  )
                )
                  e.preventDefault();
              }}
            >
              <input type="hidden" name="account" value={account} />
              <button type="submit">
                {queue.managed || queue.configured
                  ? "Reconnect Meta"
                  : "Connect Meta"}
                <ArrowUpRight size={15} aria-hidden />
              </button>
            </form>
          )}
          {queue.managed && <button onClick={disconnect}>Disconnect</button>}
        </div>
      )}
      {queue?.configured && check && (
        <div className={s.hint} role="status">
          <strong>
            @{account} · {audience(check.followers, check.mode)}
          </strong>
          <p>Checked {when(check.checkedAt)} SGT</p>
          {check.tracks.length ? (
            <>
              Trending music
              <ol>
                {check.tracks.slice(0, 3).map((t) => (
                  <li key={t.id}>
                    {t.title} · {t.artist}
                  </li>
                ))}
              </ol>
            </>
          ) : (
            "Meta returned no eligible tracks."
          )}
        </div>
      )}

      <section className={s.composer}>
        <div className={s.toolbar}>
          <div className={s.mode}>
            <h2>New batch</h2>
            <p>
              One Reel per hour in filename order. Meta music is selected at
              posting time.
            </p>
          </div>
          {entries.length ? (
            <button
              onClick={() => {
                setEntries([]);
                setError("");
              }}
            >
              Clear batch
            </button>
          ) : (
            <label className={s.pick}>
              <Upload size={16} />
              Choose MP4s
              <input
                type="file"
                multiple
                accept=".mp4,video/mp4"
                onChange={(e) => {
                  pick(Array.from(e.target.files ?? []));
                  e.target.value = "";
                }}
              />
            </label>
          )}
        </div>
        {entries.length === 0 ? (
          <p>Up to 168 finished videos, 100 MiB each.</p>
        ) : (
          <>
            <div className={s.controls}>
              <label className={s.field}>
                First Reel · Singapore time
                <input
                  type="datetime-local"
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                />
              </label>
              <label className={s.field}>
                Music volume · {volume}%
                <input
                  type="range"
                  min={1}
                  max={100}
                  value={volume}
                  onChange={(e) => setVolume(Number(e.target.value))}
                />
              </label>
            </div>
            <div className={s.list}>
              {entries.map((entry, i) => (
                <div className={s.entry} key={i}>
                  <div>
                    <strong>{entry.file.name}</strong>
                    <p>
                      {timed
                        ? when(first + i * hour) + " SGT"
                        : "Choose a start time"}
                    </p>
                  </div>
                  <textarea
                    aria-label={"Caption for " + entry.file.name}
                    maxLength={2200}
                    rows={1}
                    placeholder="Optional caption"
                    value={entry.caption}
                    onChange={(e) =>
                      setEntries(
                        entries.map((item, n) =>
                          n === i ? { ...item, caption: e.target.value } : item,
                        ),
                      )
                    }
                  />
                </div>
              ))}
            </div>
            <div className={s.toolbar}>
              <p className={s.mode}>Drafts need approval before posting.</p>
              <button
                className={s.primary}
                disabled={!timed || !queue}
                onClick={() => void run("Saving…", save)}
              >
                Save {entries.length}{" "}
                {entries.length === 1 ? "draft" : "drafts"}
              </button>
            </div>
          </>
        )}
      </section>
      {(busy || notice) && (
        <p role="status" className={s.hint}>
          {busy || notice}
        </p>
      )}
      {error && (
        <p role="alert" className={s.hint}>
          {error}
        </p>
      )}

      <section>
        <div className={s.toolbar}>
          <h2 className={s.mode}>Queue{queue && " · " + visible.length}</h2>
          <select
            aria-label="Filter queue by state"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              select([]);
              show(undefined);
            }}
          >
            <option value="all">All states</option>
            {[...new Set([...jobs.map((j) => j.state), filter])]
              .filter((f) => f !== "all")
              .map((f) => (
                <option key={f} value={f}>
                  {f[0].toUpperCase() + f.slice(1)}
                </option>
              ))}
          </select>
          <button onClick={refreshList}>
            <RefreshCw size={15} />
            Refresh
          </button>
        </div>
        {visible.length > 0 && (
          <div className={s.toolbar}>
            <p className={s.mode}>
              Singapore time · {selected.length} selected
            </p>
            {selected.length ? (
              <>
                <button onClick={() => select([])}>Clear</button>
                <button onClick={() => commit("cancel")}>
                  Cancel selected
                </button>
                <button
                  className={s.primary}
                  disabled={!approvable}
                  onClick={() => commit("approve")}
                >
                  Approve &amp; schedule
                </button>
              </>
            ) : (
              drafts.length > 0 && (
                <button
                  onClick={() =>
                    select(drafts.slice(0, limit).map((d) => d.id))
                  }
                >
                  Select {Math.min(limit, drafts.length)}{" "}
                  {drafts.length === 1 ? "draft" : "drafts"}
                </button>
              )
            )}
          </div>
        )}
        {!queue ? (
          <p className={s.empty}>
            {error ? "Queue unavailable. Refresh to retry." : "Loading queue…"}
          </p>
        ) : !visible.length ? (
          <p className={s.empty}>
            {jobs.length
              ? "No Reels match this filter."
              : "No Reels queued for @" + account + "."}
          </p>
        ) : (
          <ul className={s.list}>
            {visible.map((job) => {
              const checked = selected.includes(job.id);
              const canSelect = [
                "draft",
                "scheduled",
                "preparing",
                "processing",
              ].includes(job.state);
              return (
                <li key={job.id} data-checked={checked} className={s.job}>
                  <div className={s.identity}>
                    {canSelect && (
                      <label className={s.checkbox}>
                        <input
                          type="checkbox"
                          aria-label={"Select " + job.filename}
                          checked={checked}
                          disabled={!checked && selected.length >= limit}
                          onChange={() =>
                            select(
                              checked
                                ? selected.filter((id) => id !== job.id)
                                : [...selected, job.id],
                            )
                          }
                        />
                      </label>
                    )}
                    <div>
                      <strong>{job.filename}</strong>
                      {job.caption && (
                        <p className={s.caption}>{job.caption}</p>
                      )}
                      {job.message && <p>{job.message}</p>}
                      {job.mediaId && <p>Media ID {job.mediaId}</p>}
                    </div>
                  </div>
                  <div>
                    <strong data-state={job.state}>
                      {job.state[0].toUpperCase() + job.state.slice(1)}
                    </strong>
                    {(job.mode || job.followers != null) && (
                      <p>{audience(job.followers, job.mode)}</p>
                    )}
                    <p>
                      {job.title
                        ? [job.title, job.artist].filter(Boolean).join(" · ")
                        : "Trending music"}{" "}
                      · {job.volume}%
                    </p>
                  </div>
                  <time dateTime={job.scheduledAt}>
                    {when(job.scheduledAt)}
                  </time>
                  <button
                    onClick={() =>
                      preview?.id === job.id
                        ? show(undefined)
                        : void run("Opening preview…", () =>
                            openPreview(job.id),
                          )
                    }
                  >
                    {preview?.id === job.id ? "Close" : "Preview"}
                  </button>
                  {active && preview?.id === job.id && (
                    <div className={s.playback}>
                      <video
                        src={preview.url}
                        controls
                        playsInline
                        preload="metadata"
                        onError={() => {
                          show(undefined);
                          setError(
                            "Preview unavailable. Reopen it for a fresh link.",
                          );
                        }}
                      />
                      <p>Video only. Scheduled music plays on Instagram.</p>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </fieldset>
  );
}
