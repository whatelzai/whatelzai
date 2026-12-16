"use client";
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Upload, Download } from "lucide-react";
import s from "./bank.module.css";
const slots = {
  "leg-press": "Leg press",
  writing: "Writing",
  typing: "Typing",
  reading: "Reading",
  juice: "Blending juice",
  pushups: "Push-ups",
  walking: "Walking",
};
type Asset = { clip: string; url: string; path: string };
type Copy = { id: string; clip: string; format: string; text: string };
function inspect(file: File) {
  return new Promise<void>((resolve, reject) => {
    const v = document.createElement("video"),
      src = URL.createObjectURL(file);
    const done = (error?: string) => {
      clearTimeout(timer);
      URL.revokeObjectURL(src);
      if (error) reject(new Error(error));
      else resolve();
    };
    const timer = setTimeout(
      () => done("Could not read the clip. Try MP4."),
      15000,
    );
    v.preload = "metadata";
    v.onerror = () => done("Your browser could not read the clip. Try MP4.");
    v.onloadedmetadata = () =>
      done(
        !v.videoHeight ||
          Math.abs(v.videoWidth / v.videoHeight - 9 / 16) > 0.02 ||
          !Number.isFinite(v.duration) ||
          Math.abs(v.duration - 20) > 0.25
          ? "Choose a 9:16 clip trimmed to 20 seconds."
          : undefined,
      );
    v.src = src;
  });
}
async function api(week: string, body?: object) {
  const res = await fetch(
    "/api/reel-bank?week=" + week,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...body, week }),
        }
      : { cache: "no-store" },
  );
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Reel bank unavailable");
  return data;
}
function shift(week: string, n: number) {
  return new Date(Date.parse(week) + 86400000 * n).toISOString().slice(0, 10);
}
export default function Bank({ monday }: { monday: string }) {
  const [week, setWeek] = useState(monday);
  const [clips, setClips] = useState<Asset[]>([]);
  const [busy, setBusy] = useState("Loading");
  const [error, setError] = useState("");
  const [rows, setRows] = useState<Copy[]>([]);
  const [selected, select] = useState("leg-press");
  const [index, setIndex] = useState(0);
  const [reload, refresh] = useState(0);
  const drafts = rows.filter((r) => r.clip === selected);
  useEffect(() => {
    let live = true;
    api(week)
      .then((d) => {
        if (live) setClips(d.clips);
      })
      .catch((e) => {
        if (live) setError(e.message);
      })
      .finally(() => {
        if (live) setBusy("");
      });
    return () => {
      live = false;
    };
  }, [week, reload]);
  function change(day: string) {
    setBusy("Loading");
    setError("");
    setClips([]);
    setWeek(day);
    refresh((x) => x + 1);
  }
  async function upload(file: File, clip: string) {
    setBusy(clip);
    setError("");
    try {
      if (file.size > 100 * 1024 * 1024 || !file.size)
        throw new Error("Select a non-empty video up to 100 MB.");
      await inspect(file);
      const { url } = await api(week, {
        clip,
        size: file.size,
        type: file.type,
      });
      const result = await fetch(url, {
        method: "PUT",
        body: file,
        headers: { "Content-Type": file.type },
      });
      if (!result.ok)
        throw new Error(
          "Upload failed. Check the project file size limit and retry.",
        );
      setClips((await api(week)).clips);
      select(clip);
      setIndex(0);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Upload failed. Refresh before retrying.",
      );
    } finally {
      setBusy("");
    }
  }
  async function load(file: File) {
    try {
      const data = JSON.parse(await file.text());
      if (
        !Array.isArray(data) ||
        !data.length ||
        !data.every(
          (r) =>
            r &&
            typeof r.text === "string" &&
            typeof r.format === "string" &&
            typeof r.id === "string" &&
            Object.hasOwn(slots, r.clip),
        )
      )
        throw Error();
      setRows(data);
      setIndex(0);
      setError("");
    } catch {
      setError(
        "Choose a JSON list with id, clip, format and text for each draft.",
      );
    }
  }
  const current = clips.find((c) => c.clip === selected);
  return (
    <main className={s.bank}>
      <small>PERSONAL / @ELZ.MING</small>
      <h1>Reel bank</h1>
      <p>Private source clips · 9:16 · 20 seconds · MP4, MOV or WebM</p>
      <div className={s.bar}>
        <button
          disabled={!!busy}
          aria-label="Previous week"
          onClick={() => change(shift(week, -7))}
        >
          <ChevronLeft />
        </button>
        <strong>
          {week} – {shift(week, 6)}
        </strong>
        <button
          disabled={!!busy}
          aria-label="Next week"
          onClick={() => change(shift(week, 7))}
        >
          <ChevronRight />
        </button>
        <button disabled={!!busy} onClick={() => change(week)}>
          Refresh links
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className={s.layout}>
        <section>
          <h2>{clips.length} / 7 clips</h2>
          {Object.entries(slots).map(([key, name], i) => {
            const asset = clips.find((c) => c.clip === key);
            return (
              <div key={key} className={s.row} data-selected={key === selected}>
                <button
                  aria-pressed={key === selected}
                  onClick={() => {
                    select(key);
                    setIndex(0);
                  }}
                >
                  {String(i + 1).padStart(2, "0")}　{name}
                </button>
                {asset && (
                  <a
                    href={asset.url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={"Open " + name}
                  >
                    <Download size={17} />
                  </a>
                )}
                <label>
                  <Upload size={15} />
                  {busy === key ? "Uploading…" : asset ? "New take" : "Upload"}
                  <input
                    disabled={!!busy}
                    aria-label={"Upload " + name}
                    type="file"
                    accept="video/mp4,video/quicktime,video/webm"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (f) void upload(f, key);
                    }}
                  />
                </label>
              </div>
            );
          })}
          <p aria-live="polite">
            {busy === "Loading"
              ? "Loading clips…"
              : "The latest take appears in each slot. Links expire, refresh to renew."}
          </p>
          <label>
            Load copy.json
            <input
              type="file"
              accept=".json"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void load(f);
              }}
            />
          </label>
          <p>
            {rows.length} drafts loaded locally for preview only. Nothing is
            published.
          </p>
        </section>
        <section>
          <h2>{slots[selected as keyof typeof slots]}</h2>
          <div className={s.preview}>
            {current ? (
              <video
                key={current.url}
                src={current.url}
                muted
                playsInline
                controls
                loop
                preload="metadata"
              />
            ) : (
              !drafts.length && <span>Upload a take to preview</span>
            )}
            {drafts[index] && (
              <b
                style={{
                  fontSize:
                    drafts[index].text.length > 370 ? "2.8cqw" : "3.4cqw",
                  textAlign: drafts[index].format
                    .toLowerCase()
                    .includes("check")
                    ? "left"
                    : "center",
                }}
              >
                {drafts[index].text}
              </b>
            )}
          </div>
          {drafts.length > 0 && (
            <div className={s.bar}>
              <button disabled={!index} onClick={() => setIndex(index - 1)}>
                Prev
              </button>
              {index + 1} / {drafts.length}
              <button
                disabled={index >= drafts.length - 1}
                onClick={() => setIndex(index + 1)}
              >
                Next
              </button>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
