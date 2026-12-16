import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createCanvas } from "@napi-rs/canvas";
import installer from "@ffmpeg-installer/ffmpeg";
const ffmpeg = process.env.FFMPEG || installer.path;
const [
  copy = "../copy.json",
  clips = "clips",
  out = "exports",
  filter = "all",
] = process.argv.slice(2);
function requireTrue(ok, msg) {
  if (!ok) throw Error(msg);
}
function run(args, probe = false) {
  const result = spawnSync(ffmpeg, ["-hide_banner", "-nostdin", ...args], {
    encoding: "utf8",
  });
  if (result.error) throw result.error;
  if (!probe && result.status) throw Error(result.stderr);
  return result.stderr;
}
function duration(file) {
  const m = run(["-i", file], true).match(/Duration: (\d+):(\d+):([\d.]+)/);
  return m ? 3600 * m[1] + 60 * m[2] + Number(m[3]) : 0;
}
function overlay(row) {
  const canvas = createCanvas(1080, 1920);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.fillRect(0, 0, 1080, 1920);
  let lines, size;
  for (size = 38; size >= 30; size -= 2) {
    ctx.font = "bold " + size + "px Arial, sans-serif";
    lines = [];
    for (const paragraph of row.text.trim().split("\n")) {
      let line = "";
      for (const word of paragraph.trim().split(/\s+/)) {
        const next = line ? line + " " + word : word;
        if (line && ctx.measureText(next).width > 692) {
          lines.push(line);
          line = word;
        } else line = next;
      }
      lines.push(line);
    }
    if (
      lines.every((l) => ctx.measureText(l).width <= 692) &&
      lines.length * size * 1.18 <= 1060
    )
      break;
  }
  requireTrue(size >= 30, "Text overflows " + row.id);
  ctx.fillStyle = "#FFE58A";
  ctx.shadowColor = "#000";
  ctx.shadowBlur = 5;
  ctx.shadowOffsetY = 2;
  ctx.textBaseline = "middle";
  const left = /checklist/i.test(row.format);
  ctx.textAlign = left ? "left" : "center";
  lines.forEach((line, i) =>
    ctx.fillText(
      line,
      left ? 164 : 510,
      880 + (i - (lines.length - 1) / 2) * size * 1.18,
    ),
  );
  return canvas.toBuffer("image/png");
}
const rows = JSON.parse(fs.readFileSync(copy, "utf8"));
const ids = new Set();
for (const row of rows) {
  // Filenames and command-line selectors use the same textual ID.
  if (typeof row?.id === "number") row.id = String(row.id);
  requireTrue(
    typeof row?.id === "string" &&
      /^\d{3}$/.test(row.id) &&
      !ids.has(row.id) &&
      typeof row.clip === "string" &&
      /^(leg-press|writing|typing|reading|juice|pushups|walking)$/.test(
        row.clip,
      ) &&
      typeof row.text === "string" &&
      row.text.trim(),
    "Invalid row " + row?.id,
  );
  ids.add(row.id);
}
const selected = rows.filter((r) =>
  [r.clip, r.id, "all", "layout"].includes(filter),
);
requireTrue(selected.length, "Unknown selection");
if (filter === "layout") {
  selected.forEach(overlay);
  console.log("Layouts checked", selected.length);
  process.exit(0);
}
fs.mkdirSync(out, { recursive: true });
const sources = new Map();
for (const r of selected) {
  if (sources.has(r.clip)) continue;
  const files = fs
    .readdirSync(clips)
    .filter((f) =>
      new RegExp("^" + r.clip + "[.](mp4|mov|webm)$", "i").test(f),
    );
  requireTrue(files.length === 1, "Expected one source for " + r.clip);
  const file = path.resolve(clips, files[0]);
  sources.set(r.clip, file);
}
for (const row of selected) {
  const base = path.resolve(out, row.id + "-" + row.clip);
  if (fs.existsSync(base + ".mp4")) {
    console.log("Skipped existing", base);
    continue;
  }
  const work = fs.mkdtempSync(path.resolve(out, ".render-"));
  const png = path.join(work, "overlay.png"),
    mp4 = path.join(work, "render.mp4");
  try {
    fs.writeFileSync(png, overlay(row));
    run([
      "-v",
      "error",
      "-i",
      sources.get(row.clip),
      "-i",
      png,
      "-filter_complex",
      "[0:v]setpts=PTS-STARTPTS,scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=0x182121,setsar=1,fps=30[v];[v][1:v]overlay=0:0[o]",
      "-map",
      "[o]",
      "-an",
      "-t",
      "20",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "20",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      mp4,
    ]);
    const length = duration(mp4);
    requireTrue(length > 0 && length <= 20.05, "Unexpected duration " + base);
    run([
      "-v",
      "error",
      "-i",
      mp4,
      "-frames:v",
      "1",
      "-vf",
      "scale=540:960",
      "-y",
      base + ".jpg",
    ]);
    fs.renameSync(mp4, base + ".mp4");
    console.log("Ready", base);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}
