"use client";
import { useEffect, useState } from "react";
import {
  CalendarDays,
  ChevronDown,
  Copy,
  Download,
  RotateCcw,
} from "lucide-react";
import { adminUrl } from "@/lib/admin-url";
import { accounts } from "@/lib/reels/model";
import {
  type Asset,
  type Post,
  type StudioStatus,
  labels,
  localSlot,
  instant,
} from "@/lib/studio/model";
import { calendarFile } from "@/lib/studio/plan";
import { api, media, download } from "./client";
import s from "./studio.module.css";

type Props = {
  posts: Post[];
  status?: StudioStatus;
  run: (label: string, fn: () => Promise<void>) => Promise<void>;
  refresh: () => Promise<void>;
  initialId?: string;
  reuse: (items: Asset[], p: Post) => void;
  older: boolean;
  loadOlder: () => Promise<void>;
};
const pointer = (p: Post) => ({ id: p.id, revision: p.revision });
const formatSlot = (p: Post) =>
  p.scheduled_at
    ? localSlot(p.scheduled_at).replace("T", " ") + " SGT"
    : "No time set";
function Review({
  post: p,
  run,
  refresh,
  reuse,
  blocker,
  select,
  selected,
}: Pick<Props, "run" | "refresh" | "reuse"> & {
  post: Post;
  blocker: string | null;
  select: () => void;
  selected: boolean;
}) {
  const [openedAt] = useState(Date.now);
  const [caption, setCaption] = useState(p.caption),
    [slot, setSlot] = useState(localSlot(p.scheduled_at)),
    [shared, setShared] = useState(p.shared);
  const [files, setFiles] = useState<Asset[]>(),
    [message, setMessage] = useState("");
  const draft = p.state === "draft";
  const dirty =
    caption !== p.caption ||
    slot !== localSlot(p.scheduled_at) ||
    shared !== p.shared;
  useEffect(() => {
    let keep = true;
    void media(p.asset_ids)
      .then((rows) => {
        if (keep) setFiles(rows);
      })
      .catch(() => {
        if (keep)
          setMessage("Preview expired or unavailable. Refresh to reopen.");
      });
    return () => {
      keep = false;
    };
  }, [p.asset_ids]);
  async function save() {
    await api("", {
      action: "edit",
      ...pointer(p),
      caption,
      scheduled_at: instant(slot),
      shared,
    });
    await refresh();
  }
  async function cancel() {
    if (
      !window.confirm(
        draft
          ? "Discard this draft? The source files will stay in your library."
          : "Cancel this scheduled post?",
      )
    )
      return;
    await api("", { action: "cancel", ...pointer(p) });
    await refresh();
  }
  const limit = p.format === "threads" ? 500 : 2200;
  return (
    <div className={s.review}>
      {p.asset_ids.length > 0 && (
        <div className={s.preview}>
          {!files && !message && <small>Loading previews…</small>}
          {files?.map((a, i) => (
            <div key={a.id}>
              {a.mime === "video/mp4" ? (
                <video controls playsInline src={a.url} />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={a.url} alt={labels[p.format] + " " + (i + 1)} />
              )}
              <button
                onClick={() =>
                  void run("Preparing file…", async () => {
                    const [file] = await media([a.id]);
                    const res = await fetch(file.url!, {
                      cache: "no-store",
                      credentials: "same-origin",
                    });
                    if (!res.ok) throw Error("Download failed.");
                    download(
                      await res.blob(),
                      p.account +
                        "-" +
                        p.format +
                        "-" +
                        (i + 1) +
                        (a.mime === "video/mp4" ? ".mp4" : ".jpg"),
                    );
                  })
                }
              >
                <Download size={16} />
                File {i + 1}
              </button>
            </div>
          ))}
        </div>
      )}
      {message && <small role="status">{message}</small>}
      {p.message && <p className={s.error}>{p.message}</p>}
      {p.media_id && <small>Published · Meta ID {p.media_id}</small>}
      {p.format !== "story" && (
        <>
          {draft ? (
            <label>
              Caption · {caption.length}/{limit}
              <textarea
                rows={4}
                disabled={selected}
                value={caption}
                maxLength={limit}
                onChange={(e) => setCaption(e.target.value)}
              />
            </label>
          ) : (
            <p className={s.preserve}>{caption}</p>
          )}
          <div className={s.actions}>
            <button
              onClick={() =>
                void run("Copying…", async () => {
                  await navigator.clipboard.writeText(caption);
                  setMessage("Caption copied.");
                })
              }
            >
              <Copy size={15} />
              Copy caption
            </button>
            {draft && (
              <label className={s.check}>
                <input
                  type="checkbox"
                  disabled={selected}
                  checked={shared}
                  onChange={(e) => setShared(e.target.checked)}
                />
                Share copy with Content HQ
              </label>
            )}
          </div>
        </>
      )}
      {draft && (
        <>
          <label>
            Planned time · Singapore
            <input
              type="datetime-local"
              value={slot}
              disabled={selected}
              onChange={(e) => setSlot(e.target.value)}
            />
          </label>
          {dirty && (
            <button
              className={s.primary}
              onClick={() => void run("Saving…", save)}
            >
              Save changes
            </button>
          )}
          {p.format === "reel" && (
            <small>
              Original audio only. At 200+ followers this goes out as a Trial
              Reel. Below 200 it goes to the feed.
            </small>
          )}
          {p.format === "story" && (
            <small>
              Stories require an Instagram business account. Add links and
              stickers manually.
            </small>
          )}
          {blocker ? (
            <div className={s.notice}>
              {blocker}{" "}
              {p.format !== "threads" && (
                <a
                  href={adminUrl(
                    "/admin/personal/reels?reelAccount=" + p.account,
                  )}
                >
                  Instagram setup
                </a>
              )}
            </div>
          ) : !slot || Date.parse(p.scheduled_at ?? "") <= openedAt ? (
            <small>Save a future time to schedule.</small>
          ) : (
            <label className={s.check}>
              <input
                type="checkbox"
                disabled={dirty || !files}
                checked={selected}
                onChange={select}
              />
              Include this version for approval
            </label>
          )}
        </>
      )}
      <div className={s.row}>
        <button
          onClick={() =>
            void run("Opening originals…", async () =>
              reuse(await media(p.source_ids), p),
            )
          }
        >
          <RotateCcw size={15} />
          Reuse sources
        </button>
        {["draft", "scheduled", "processing", "preparing"].includes(
          p.state,
        ) && (
          <button
            disabled={selected}
            onClick={() => void run("Updating queue…", cancel)}
          >
            {draft ? "Discard draft" : "Cancel post"}
          </button>
        )}
      </div>
    </div>
  );
}
export default function Queue({
  posts,
  status,
  run,
  refresh,
  initialId,
  reuse,
  older,
  loadOlder,
}: Props) {
  const [filter, setFilter] = useState("All"),
    [handle, setHandle] = useState("All"),
    [open, setOpen] = useState(initialId);
  const [approved, setApproved] = useState<string[]>([]);
  const filtered = posts.filter(
    (p) =>
      (filter === "All" || filter === p.state) &&
      (handle === "All" || p.account === handle),
  );
  const selected = posts.filter(
    (p) => p.state === "draft" && approved.includes(p.revision),
  );
  const timed = filtered.filter(
    (p) => p.scheduled_at && ["draft", "scheduled"].includes(p.state),
  );
  async function schedule() {
    if (
      !window.confirm(
        "I have permission to use these files and approve the exact media, captions, accounts and Singapore times listed for automatic publication. Continue?",
      )
    )
      return;
    await api("", {
      action: "approve",
      items: selected.map(pointer),
      rights: true,
    });
    setApproved([]);
    await refresh();
  }
  return (
    <div className={s.stack}>
      <div className={s.row}>
        <h2>Publishing queue</h2>
        {timed.length > 0 && (
          <button
            onClick={() =>
              download(
                new Blob([calendarFile(timed)], { type: "text/calendar" }),
                "whatelz-plan.ics",
              )
            }
          >
            <CalendarDays size={16} />
            Calendar · {timed.length}
          </button>
        )}
      </div>
      <div className={s.actions}>
        <select
          aria-label="Filter account"
          value={handle}
          onChange={(e) => setHandle(e.target.value)}
        >
          <option value="All">All accounts</option>
          {accounts.map((a) => (
            <option key={a} value={a}>
              @{a}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter status"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="All">All states</option>
          {[...new Set(posts.map((p) => p.state))].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      {status && accounts.every((a) => status[a].reel && status[a].threads) && (
        <p className={s.notice}>
          Automatic publishing is off or disconnected. Plan times, download
          exports and copy captions here.{" "}
          <a href={adminUrl("/admin/personal/reels")}>Instagram setup</a>
        </p>
      )}
      {timed.length > 0 && (
        <small>
          Calendar downloads the visible plan. Draft times are tentative. Only
          scheduled posts publish automatically.
        </small>
      )}
      {selected.length > 0 && (
        <section className={s.confirm}>
          <h2>Review before scheduling</h2>
          {selected.map((p) => (
            <button
              className={s.row}
              key={p.id}
              onClick={() => {
                setHandle("All");
                setFilter("All");
                setOpen(p.id);
              }}
            >
              <b>
                {labels[p.format]} · @{p.account}
              </b>{" "}
              {formatSlot(p)}
            </button>
          ))}
          <div className={s.actions}>
            <button
              className={s.primary}
              disabled={selected.length > 16}
              onClick={() => void run("Verifying and scheduling…", schedule)}
            >
              Approve &amp; schedule {selected.length}
            </button>
            <button onClick={() => setApproved([])}>Clear selection</button>
          </div>
          {selected.length > 16 && <small>Choose up to 16 posts.</small>}
        </section>
      )}
      {!filtered.length && (
        <div className={s.empty}>
          <strong>
            {posts.length ? "No matching posts" : "No drafts yet"}
          </strong>
          <p>Open Create to prepare a batch.</p>
        </div>
      )}
      <div>
        {filtered.map((p) => (
          <article key={p.id} className={s.article}>
            <button
              className={s.entry}
              aria-expanded={open === p.id}
              onClick={() => setOpen(open === p.id ? undefined : p.id)}
            >
              <span>
                <strong>{p.campaign}</strong>
                <small>
                  {labels[p.format]} · @{p.account} {p.shared ? "· Shared" : ""}
                </small>
              </span>
              <span>
                <b>{approved.includes(p.revision) ? "Selected" : p.state}</b>
                <small>{formatSlot(p)}</small>
              </span>
              <ChevronDown size={16} />
            </button>
            {open === p.id && (
              <Review
                key={p.revision}
                post={p}
                run={run}
                refresh={refresh}
                reuse={reuse}
                blocker={
                  status ? status[p.account][p.format] : "Checking account…"
                }
                selected={approved.includes(p.revision)}
                select={() =>
                  setApproved(
                    approved.includes(p.revision)
                      ? approved.filter((id) => id !== p.revision)
                      : [...approved, p.revision],
                  )
                }
              />
            )}
          </article>
        ))}
      </div>
      {older && (
        <button
          className={s.secondary}
          onClick={() => void run("Loading posts…", loadOlder)}
        >
          Load older posts
        </button>
      )}
    </div>
  );
}
