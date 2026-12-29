"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  Film,
  Image as ImageIcon,
  ImagePlus,
  RefreshCw,
  Search,
  Upload,
  X,
} from "lucide-react";
import { accounts } from "@/lib/reels/model";
import {
  type Asset,
  type Post,
  type StudioStatus,
  type Format,
  type ReelAccount,
  type Command,
  captionFor,
  formats,
  labels,
  planSlots,
} from "@/lib/studio/model";
import { uploadFile } from "@/lib/studio/upload";
import { inboxUrl } from "@/lib/studio/inbox";
import { canMakeReel, renderFiles } from "@/lib/studio/render";
import { api, media, unique } from "./client";
import Queue from "./Queue";
import s from "./studio.module.css";

const tabs = ["Library", "Create", "Queue"] as const;
type Tab = (typeof tabs)[number];
const voices = {
  "whatelz.ai": "Community & AI",
  kingstonshuo: "中文 · 金句",
  "elz.ming": "Personal & books",
};
type Batch = Extract<Command, { action: "draft" }>;
const exportsPrefix = "Exports / ";
function Thumb({ a, connected }: { a: Asset; connected: boolean }) {
  const [failed, setFailed] = useState(false);
  if (!a.url || !connected || failed) {
    const Icon = a.mime.startsWith("video") ? Film : ImageIcon;
    return (
      <span className="m-auto flex flex-col items-center gap-1 text-xs">
        <Icon size={24} />
        {a.mime.split("/")[1].toUpperCase()} ·{" "}
        {a.bytes >= 1024 ** 3
          ? (a.bytes / 1024 ** 3).toFixed(1) + " GB"
          : Math.max(0.1, a.bytes / 1024 ** 2).toFixed(1) + " MB"}
      </span>
    );
  }
  return a.mime.startsWith("video") ? (
    <>
      <video
        muted
        playsInline
        preload="metadata"
        onError={() => setFailed(true)}
        src={a.url + "#t=0.1"}
      />
      {a.duration && <small>{Math.round(a.duration)}s</small>}
    </>
  ) : (
    // Signed previews are private and must not enter the Next image cache.
    // eslint-disable-next-line @next/next/no-img-element
    <img loading="lazy" src={a.url} onError={() => setFailed(true)} alt="" />
  );
}

export default function Studio() {
  const [connected, setConnected] = useState(false);
  const [tab, setTab] = useState<Tab>("Library"),
    [busy, setBusy] = useState("Loading library…"),
    [notice, setNotice] = useState(""),
    [error, setError] = useState("");
  const [library, setLibrary] = useState<Asset[]>([]),
    [hasMore, setMore] = useState(false),
    [posts, setPosts] = useState<Post[]>([]),
    [older, setOlder] = useState(false),
    [status, setStatus] = useState<StudioStatus>();
  const [selected, select] = useState<Asset[]>([]),
    [query, search] = useState(""),
    [filter, setFilter] = useState("Originals"),
    [errors, setErrors] = useState<string[]>([]);
  const [collection, setCollection] = useState(""),
    [notes, setNotes] = useState("");
  const [campaign, setCampaign] = useState(""),
    [account, setAccount] = useState<ReelAccount>("whatelz.ai"),
    [brief, setBrief] = useState(""),
    [cta, setCta] = useState("");
  const [overlays, setOverlays] = useState<Record<string, string>>({}),
    [fit, setFit] = useState<"cover" | "contain">("contain"),
    [choice, setChoice] = useState<Format[]>([]);
  const [start, setStart] = useState(""),
    [spacing, setSpacing] = useState(60),
    [share, setShare] = useState(false);
  const files = useRef<HTMLInputElement>(null),
    folder = useRef<HTMLInputElement>(null),
    root = useRef<HTMLDivElement>(null);
  const [openId, setOpen] = useState<string>();
  const batch = useRef("");
  const refresh = useCallback(async () => {
    const data = await api<{ posts: Post[]; status: StudioStatus }>("");
    setPosts(data.posts);
    setStatus(data.status);
    setOlder(data.posts.length === 100);
  }, []);
  const load = useCallback(async (offset = 0) => {
    const { assets, connected } = await api<{
      assets: Asset[];
      connected: boolean;
    }>("/assets?offset=" + offset);
    setConnected(connected);
    setLibrary((current) =>
      offset ? unique([...current, ...assets]) : assets,
    );
    setMore(assets.length === 100);
  }, []);
  const run = useCallback(async (label: string, work: () => Promise<void>) => {
    setBusy(label);
    setNotice("");
    setError("");
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try again.");
    } finally {
      setBusy("");
    }
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(
      () =>
        void run("Opening Studio…", async () => {
          const id = new URLSearchParams(location.search).get("post");
          if (id) {
            setTab("Queue");
            setOpen(id);
          }
          await Promise.all([refresh(), load()]);
        }),
      0,
    );
    return () => window.clearTimeout(timer);
  }, [load, refresh, run]);
  function go(next: Tab) {
    setTab(next);
    setNotice("");
    setError("");
    root.current?.scrollIntoView({ block: "start" });
  }
  const n = selected.length,
    video = selected.some((a) => a.mime.startsWith("video"));
  const mixed = video && selected.some((a) => a.mime.startsWith("image"));
  const perFile = (k: Format) => k === "story" || (video && k === "reel");
  const available = formats.filter(
    (f) =>
      f === "threads" ||
      (n > 0 &&
        !mixed &&
        (f === "story" ||
          f === "reel" ||
          (!video && f === (n === 1 ? "photo" : "carousel")))),
  );
  const kinds = available.filter((f) => choice.includes(f));
  const total = kinds.reduce((count, k) => count + (perFile(k) ? n : 1), 0);
  const shown = library.filter(
    (a) =>
      (filter === "All" ||
        (filter === "Exports") === a.collection.startsWith(exportsPrefix)) &&
      [a.collection, a.filename, a.notes]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  function prepare(items: Asset[], post?: Post) {
    select(items);
    setCampaign(
      post?.campaign || items[0]?.collection.replace(exportsPrefix, "") || "",
    );
    setBrief(post?.brief ?? "");
    setCta("");
    setOverlays({});
    setStart("");
    setShare(false);
    setChoice(
      post
        ? [post.format]
        : [
            items[0]?.mime.startsWith("video")
              ? "reel"
              : items.length === 1
                ? "photo"
                : "carousel",
            "threads",
          ],
    );
    if (post) setAccount(post.account);
    batch.current = crypto.randomUUID();
    go("Create");
  }
  function upload(list: FileList | null) {
    if (!list?.length) return;
    const input = Array.from(list).filter((f) => !f.name.startsWith("."));
    if (files.current) files.current.value = "";
    if (folder.current) folder.current.value = "";
    void run("Adding files…", async () => {
      const failed: string[] = [],
        added: Asset[] = [];
      for (const [i, file] of input.entries()) {
        try {
          added.push(
            await uploadFile(file, collection, notes, (pct) =>
              setBusy(
                "Adding " + (i + 1) + " of " + input.length + " · " + pct + "%",
              ),
            ),
          );
        } catch (e) {
          failed.push(
            file.name + " · " + (e instanceof Error ? e.message : "Try again."),
          );
        }
      }
      setErrors(failed);
      setFilter("All");
      search("");
      setLibrary((prev) => unique([...added, ...prev]));
      setNotice(
        unique(added).length +
          (unique(added).length === 1 ? " file" : " files") +
          " ready. Duplicate files reuse the original.",
      );
    });
  }
  function move(index: number, dir: number) {
    const items = [...selected];
    items.splice(index + dir, 0, ...items.splice(index, 1));
    select(items);
  }
  async function build() {
    const batchId = batch.current || crypto.randomUUID();
    batch.current = batchId;
    const items: Batch["items"] = [];
    const captions = Object.fromEntries(
      kinds.map((kind) => [
        kind,
        brief.trim() || cta.trim() ? captionFor(account, kind, brief, cta) : "",
      ]),
    );
    if (kinds.includes("threads") && !captions.threads)
      throw Error("Write a thought for Threads or deselect Threads.");
    if (
      captions.threads?.length > 500 ||
      Object.values(captions).some((v) => v.length > 2200)
    )
      throw Error(
        "Shorten the copy or deselect Threads. Threads allows 500 characters and Instagram 2,200.",
      );
    const needsMedia = kinds.some((k) => k !== "threads");
    if (needsMedia && !connected)
      throw Error(
        "Connect Google Drive from the Library before rendering media.",
      );
    const source = needsMedia
      ? await media(selected.map((a) => a.id))
      : selected;
    for (const kind of kinds) {
      const lines = source.map((a) => overlays[a.id] ?? "");
      const group = (exportsPrefix + campaign).slice(0, 160);
      const outputs: Asset[] = [];
      if (kind !== "threads") {
        const cuts = video ? source.map((a) => [a]) : [source];
        for (const [index, cut] of cuts.entries()) {
          const renders = await renderFiles(
            kind,
            cut,
            video ? [lines[index]] : lines,
            fit,
            (pct) =>
              setBusy(
                "Rendering " +
                  labels[kind] +
                  " " +
                  (index + 1) +
                  " of " +
                  cuts.length +
                  " · " +
                  Math.round(pct) +
                  "% · Keep this tab open",
              ),
          );
          for (const file of renders)
            outputs.push(
              await uploadFile(file, group, "", (pct) =>
                setBusy("Saving " + file.name + " · " + pct + "%"),
              ),
            );
          if (!renders.length) outputs.push(...cut);
        }
      }
      const groups = perFile(kind) ? outputs.map((a) => [a]) : [outputs];
      for (const [idx, group] of groups.entries()) {
        items.push({
          account,
          format: kind,
          campaign: campaign.trim(),
          brief,
          caption: captions[kind],
          source_ids: (perFile(kind) ? [source[idx]] : source).map((a) => a.id),
          asset_ids: group.map((a) => a.id),
          shared: share && kind !== "story",
          scheduled_at: null,
        });
      }
    }
    const times = planSlots(
      items.map((i) => i.format),
      start,
      spacing,
    );
    items.forEach((item, i) => (item.scheduled_at = times[i]));
    await api("", { action: "draft", items, batch_id: batchId });
    batch.current = crypto.randomUUID();
    select([]);
    setBrief("");
    setChoice([]);
    setCampaign("");
    setCta("");
    setOverlays({});
    setStart("");
    setShare(false);
    go("Queue");
    setOpen(undefined);
    setNotice(
      items.length +
        (items.length === 1
          ? " draft saved. Review it before scheduling."
          : " drafts saved. Review each one before scheduling."),
    );
    await Promise.all([refresh(), load()]);
  }
  return (
    <div ref={root} className={s.studio}>
      <div className={s.row}>
        <h1>Content Studio</h1>
        <button
          aria-label="Refresh Studio"
          disabled={!!busy}
          onClick={() =>
            void run("Refreshing…", async () => {
              await Promise.all([refresh(), load()]);
            })
          }
        >
          <RefreshCw size={17} />
        </button>
      </div>
      <div className={s.tabs}>
        {tabs.map((t) => (
          <button
            key={t}
            aria-pressed={tab === t}
            disabled={!!busy}
            onClick={() => {
              if (t === "Create" && !campaign && !choice.length)
                prepare(selected);
              else go(t);
            }}
          >
            {t}
            {t === "Queue" && posts.some((p) => p.state === "draft") ? (
              <span>{posts.filter((p) => p.state === "draft").length}</span>
            ) : null}
          </button>
        ))}
      </div>
      {busy || notice ? (
        <div role="status" className={s.notice}>
          {busy || notice}
        </div>
      ) : null}
      {error && (
        <p role="alert" className={s.error}>
          {error}
        </p>
      )}
      <fieldset className={s.work} disabled={!!busy}>
        {tab === "Library" && (
          <>
            <div className={s.split}>
              <div className={s.stack}>
                <div className={s.row}>
                  <h2>Source material</h2>
                  <small>Private</small>
                </div>
                <p className="text-sm">
                  <a
                    className="font-medium underline underline-offset-4"
                    href={inboxUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open 00-Incoming in Drive ↗
                  </a>
                  <span className="mt-1 block text-xs opacity-75">
                    Photos and videos stay in Drive. Codex checks this folder
                    hourly while your Mac is awake and the app is running.
                  </span>
                </p>
                {!connected ? (
                  <form
                    className={s.stack}
                    method="post"
                    action="/api/studio/connect"
                  >
                    <button className={s.primary} type="submit">
                      <FolderOpen size={16} />
                      Connect Google Drive
                    </button>
                    <small>
                      Optional for editing and previews. Google asks for
                      temporary read access to all Drive files and permission to
                      edit files opened or created with Studio. You can browse
                      the index without connecting.
                    </small>
                  </form>
                ) : (
                  <>
                    <label>
                      Collection
                      <input
                        maxLength={160}
                        placeholder="e.g. Bishan Night Run · January"
                        value={collection}
                        onChange={(e) => setCollection(e.target.value)}
                      />
                    </label>
                    <label>
                      Notes & tags
                      <textarea
                        value={notes}
                        maxLength={2000}
                        rows={2}
                        placeholder="What happened? Who’s in it? #running"
                        onChange={(e) => setNotes(e.target.value)}
                      />
                    </label>
                    <div className={s.actions}>
                      <button
                        className={s.primary}
                        onClick={() => files.current?.click()}
                      >
                        <Upload size={17} />
                        Add files
                      </button>
                      <button
                        className={s.secondary}
                        onClick={() => folder.current?.click()}
                      >
                        <FolderOpen size={17} />
                        Folder
                      </button>
                      <input
                        hidden
                        ref={files}
                        type="file"
                        multiple
                        accept="image/jpeg,image/webp,image/png,video/mp4,video/quicktime,.mov"
                        onChange={(e) => upload(e.target.files)}
                      />
                      <input
                        hidden
                        ref={folder}
                        type="file"
                        multiple
                        {...{ webkitdirectory: "" }}
                        onChange={(e) => upload(e.target.files)}
                      />
                    </div>
                    <small>
                      Direct uploads and renders go to My Drive / Whatelzai
                      Studio. For files over 100 MiB, use 00-Incoming.
                    </small>
                    {errors.length > 0 && (
                      <details className={s.error}>
                        <summary>
                          {errors.length === 1
                            ? "1 file needs attention"
                            : errors.length + " files need attention"}
                        </summary>
                        {errors.map((e, i) => (
                          <p key={i}>{e}</p>
                        ))}
                      </details>
                    )}
                  </>
                )}
              </div>
              <div className={s.stack}>
                <div className={s.tools}>
                  <label>
                    <Search size={16} />
                    <input
                      type="search"
                      aria-label="Search loaded files"
                      placeholder="Find a shoot or tag"
                      value={query}
                      onChange={(e) => search(e.target.value)}
                    />
                  </label>
                  <select
                    aria-label="Library view"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  >
                    {["Originals", "Exports", "All"].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </div>
                {shown.length === 0 ? (
                  <div className={s.empty}>
                    <ImagePlus size={32} strokeWidth={1.5} />
                    <strong>
                      {library.length
                        ? "No matching files"
                        : "Start with a shoot"}
                    </strong>
                    <p>
                      {library.length
                        ? "Try a different filter or load more files."
                        : "Add photos or clips once. Pick them in order to build your posts."}
                    </p>
                  </div>
                ) : (
                  <div className={s.grid}>
                    {shown.map((a) => {
                      const i = selected.findIndex((x) => x.id === a.id);
                      return (
                        <div className="min-w-0" key={a.id}>
                          <button
                            type="button"
                            aria-pressed={i >= 0}
                            className="w-full"
                            title={
                              a.filename +
                              " · " +
                              a.collection +
                              " · " +
                              a.notes
                            }
                            onClick={() => {
                              if (i < 0 && n >= 10) {
                                setError("Choose up to 10 files.");
                                return;
                              }
                              setError("");
                              select(
                                i < 0
                                  ? [...selected, a]
                                  : selected.filter((x) => x.id !== a.id),
                              );
                            }}
                          >
                            <span className={s.tile}>
                              <Thumb
                                a={a}
                                connected={
                                  connected &&
                                  (i >= 0 ||
                                    (a.mime.startsWith("image/") &&
                                      a.bytes <= 4 * 1024 ** 2))
                                }
                              />
                              {i >= 0 && <b>{i + 1}</b>}
                            </span>
                            <span>{a.filename}</span>
                            <small>{a.collection}</small>
                          </button>
                          {a.drive_file_id && (
                            <a
                              className="text-xs underline underline-offset-2"
                              href={
                                "https://drive.google.com/file/d/" +
                                encodeURIComponent(a.drive_file_id) +
                                "/view"
                              }
                              rel="noreferrer"
                              target="_blank"
                              aria-label={"Open " + a.filename + " in Drive"}
                            >
                              Open in Drive ↗
                            </a>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
                {hasMore && (
                  <button
                    className={s.secondary}
                    onClick={() =>
                      void run("Loading files…", () => load(library.length))
                    }
                  >
                    Load more files
                  </button>
                )}
                <div className={s.dock}>
                  {n > 0 ? (
                    <button onClick={() => select([])}>Clear {n}</button>
                  ) : (
                    <small>Select up to 10</small>
                  )}
                  <button
                    className={s.primary}
                    onClick={() =>
                      campaign ? go("Create") : prepare(selected)
                    }
                  >
                    {n ? "Create from " + n : "Write a Thread"}
                    <ArrowRight size={16} />
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
        {tab === "Create" && (
          <div className={s.split}>
            <div className={s.stack}>
              <div className={s.row}>
                <h2>Build a batch</h2>
                <button onClick={() => go("Library")}>Choose media</button>
              </div>
              <label>
                Campaign
                <input
                  placeholder="Name this batch"
                  maxLength={160}
                  value={campaign}
                  onChange={(e) => setCampaign(e.target.value)}
                />
              </label>
              <label>
                Account
                <select
                  value={account}
                  onChange={(e) => setAccount(e.target.value as ReelAccount)}
                >
                  {accounts.map((a) => (
                    <option key={a} value={a}>
                      @{a} · {voices[a]}
                    </option>
                  ))}
                </select>
              </label>
              {mixed && (
                <p className={s.error}>
                  Keep photos and video clips in separate batches.
                </p>
              )}
              {selected.map((a, i) => (
                <div className={s.slide} key={a.id}>
                  <span className={s.tile}>
                    <Thumb a={a} connected={connected} />
                  </span>
                  <div>
                    <div className={s.row}>
                      <strong>
                        {i + 1} · {a.filename}
                      </strong>
                      <div className={s.actions}>
                        <button
                          disabled={!i}
                          aria-label="Move earlier"
                          onClick={() => move(i, -1)}
                        >
                          <ChevronLeft size={17} />
                        </button>
                        <button
                          disabled={i === n - 1}
                          aria-label="Move later"
                          onClick={() => move(i, 1)}
                        >
                          <ChevronRight size={17} />
                        </button>
                        <button
                          aria-label="Remove from batch"
                          onClick={() =>
                            select(selected.filter((x) => x.id !== a.id))
                          }
                        >
                          <X size={16} />
                        </button>
                      </div>
                    </div>
                    <input
                      placeholder="On-screen text (optional)"
                      aria-label={"Overlay " + (i + 1)}
                      maxLength={500}
                      value={overlays[a.id] ?? ""}
                      onChange={(e) =>
                        setOverlays({ ...overlays, [a.id]: e.target.value })
                      }
                    />
                  </div>
                </div>
              ))}
              {n > 0 && (
                <label>
                  Frame
                  <select
                    value={fit}
                    onChange={(e) => setFit(e.target.value as typeof fit)}
                  >
                    <option value="contain">Fit the whole picture</option>
                    <option value="cover">Fill the frame and crop edges</option>
                  </select>
                </label>
              )}
            </div>
            <div className={s.stack}>
              <h2>Outputs</h2>
              <div className={s.actions}>
                {available.map((k) => (
                  <button
                    className={s.chip}
                    key={k}
                    aria-pressed={kinds.includes(k)}
                    onClick={() =>
                      setChoice(
                        kinds.includes(k)
                          ? kinds.filter((f) => f !== k)
                          : [...kinds, k],
                      )
                    }
                  >
                    {kinds.includes(k) && <Check size={15} />}
                    {perFile(k) && n > 1
                      ? n + (k === "story" ? " Stories" : " Reels")
                      : labels[k]}
                  </button>
                ))}
              </div>
              {kinds.includes("reel") && (
                <small>
                  {video
                    ? "3–90 sec · Original audio"
                    : "Silent slideshow · 3 seconds per photo"}{" "}
                  ·{" "}
                  {canMakeReel()
                    ? "Keep this tab visible while rendering."
                    : "Use a finished 9:16 MP4 or open Chrome."}
                </small>
              )}
              {kinds.includes("story") && (
                <small>
                  One vertical Story per file, up to 60 seconds. Text is baked
                  in. Add stickers or links in Instagram.
                </small>
              )}
              {kinds.some((k) => k !== "story") && (
                <>
                  <label>
                    Caption or key idea
                    <textarea
                      rows={4}
                      placeholder={
                        account === "kingstonshuo"
                          ? "保留原文，输入你的金句"
                          : "Start with the moment you want to share…"
                      }
                      maxLength={2200}
                      value={brief}
                      onChange={(e) => setBrief(e.target.value)}
                    />
                  </label>
                  <label>
                    Closing line
                    <input
                      placeholder="Use an account-specific prompt"
                      maxLength={300}
                      value={cta}
                      onChange={(e) => setCta(e.target.value)}
                    />
                  </label>
                  {!!brief.trim() && (
                    <small className={s.preserve}>
                      {captionFor(
                        account,
                        kinds.includes("threads") ? "threads" : kinds[0],
                        brief,
                        cta,
                      )}
                    </small>
                  )}
                  <label className={s.check}>
                    <input
                      type="checkbox"
                      checked={share}
                      onChange={(e) => setShare(e.target.checked)}
                    />
                    Let Content HQ refine draft captions via ChatGPT
                  </label>
                  {share && (
                    <small>
                      ChatGPT can access the campaign, brief, draft copy and
                      timing. Media and library notes stay private. Ask Content
                      HQ to work through shared drafts.
                    </small>
                  )}
                </>
              )}
              <div className={s.times}>
                <label>
                  First slot · Singapore
                  <input
                    type="datetime-local"
                    value={start}
                    onChange={(e) => setStart(e.target.value)}
                  />
                </label>
                <label>
                  Spacing
                  <select
                    value={spacing}
                    onChange={(e) => setSpacing(Number(e.target.value))}
                  >
                    {[
                      [5, "5 min"],
                      [30, "30 min"],
                      [60, "1 hour"],
                      [180, "3 hours"],
                      [1440, "Daily"],
                      [10080, "Weekly"],
                    ].map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {total > 16 && (
                <small>
                  Choose fewer outputs. Each batch can hold up to 16 posts.
                </small>
              )}
              {video &&
                n > 1 &&
                kinds.includes("reel") &&
                !!start &&
                spacing < 60 && (
                  <small>Space Reels at least one hour apart.</small>
                )}
              <button
                disabled={
                  !total ||
                  !campaign.trim() ||
                  mixed ||
                  total > 16 ||
                  (video &&
                    n > 1 &&
                    kinds.includes("reel") &&
                    !!start &&
                    spacing < 60)
                }
                className={s.primary}
                onClick={() => void run("Building drafts…", build)}
              >
                Create {total || ""} {total === 1 ? "draft" : "drafts"}
                <ArrowRight size={16} />
              </button>
              <small>
                Times are suggestions until you approve. You can edit every
                caption and time in the queue.
              </small>
            </div>
          </div>
        )}
        {tab === "Queue" && (
          <Queue
            posts={posts}
            status={status}
            run={run}
            refresh={refresh}
            initialId={openId}
            reuse={prepare}
            older={older}
            loadOlder={async () => {
              const data = await api<{ posts: Post[] }>(
                "?offset=" + posts.length,
              );
              setPosts(unique([...posts, ...data.posts]));
              setOlder(data.posts.length === 100);
            }}
          />
        )}
      </fieldset>
    </div>
  );
}
