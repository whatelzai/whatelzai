// Local, opt-in worker. There is intentionally no deployed cron for this job.
import { createHash } from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  renameSync,
  existsSync,
  unlinkSync,
  readdirSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { z } from "zod";

const numeric = z.string().regex(/^\d+$/);
const date = z.iso.datetime({ offset: true });
const key = z.string().regex(/^[a-zA-Z0-9_-]{1,96}$/);
const row = z.strictObject({
  id: key,
  due: date,
  approved: z.boolean(),
  caption: z.string().max(2200),
  videoUrl: z.string(),
});
const state = z.strictObject({
  id: key,
  hash: z.string(),
  captionHash: z.string(),
  account: numeric,
  phase: z.enum(["creating", "processing", "publishing", "published"]),
  container: numeric.optional(),
  post: numeric.optional(),
  publishedAt: date.optional(),
  metrics: z.array(z.record(z.string(), z.union([z.number(), z.string()]))),
});
const hash = (value) => createHash("sha256").update(value).digest("hex");
function check(ok, message) {
  if (!ok) throw Error(message);
}
function urlOf(link) {
  const url = URL.parse(link);
  check(
    url?.protocol === "https:" && !url.username && !url.password && !url.hash,
    "Provide a direct HTTPS video URL for each approved row.",
  );
  return url;
}
function identity(row) {
  const url = urlOf(row.videoUrl);
  // Refreshing a signed URL should not make the clip eligible again.
  return hash(url.origin + url.pathname);
}
function unique(rows) {
  const ids = new Set(),
    assets = new Set();
  for (const r of rows) {
    check(!ids.has(r.id), "Duplicate queue ID.");
    ids.add(r.id);
    if (!r.approved) continue;
    const asset = identity(r);
    check(!assets.has(asset), "Duplicate approved video path.");
    assets.add(asset);
  }
}

export function generate(folder, start) {
  const at = Date.parse(date.parse(start));
  const files = readdirSync(folder)
    .filter((f) => /^\d{3}-[a-z-]+\.mp4$/.test(f))
    .sort();
  check(files.length, "No rendered MP4s found.");
  return files.map((f, i) =>
    row.parse({
      id: start.slice(0, 10) + "-" + f.slice(0, -4),
      due: new Date(at + i * 3600000).toISOString(),
      approved: false,
      caption: "",
      videoUrl: "",
    }),
  );
}

export async function run(
  file,
  options = {},
  env = process.env,
  http = fetch,
  now = new Date(),
) {
  const rows = z
    .array(row)
    .min(1)
    .parse(JSON.parse(readFileSync(file, "utf8")));
  unique(rows);
  const active = rows
    .filter((r) => r.approved && Date.parse(r.due) <= now.valueOf())
    .sort((a, b) => Date.parse(a.due) - Date.parse(b.due));
  if (!options.publish && !options.insights)
    return {
      mode: "offline",
      total: rows.length,
      approvedDueIncludingCompleted: active.map((r) => r.id),
    };
  check(!(options.publish && options.insights), "Choose one operation.");
  if (options.publish)
    check(
      options.confirm === "elz.ming",
      "Publishing requires --confirm elz.ming.",
    );
  const account = numeric.parse(env.IG_USER_ID);
  const token = env.IG_ACCESS_TOKEN;
  check(token, "Supply IG_ACCESS_TOKEN in your private environment.");
  async function meta(endpoint, fields) {
    const result = await http("https://graph.instagram.com/v27.0/" + endpoint, {
      method: fields ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: fields ? JSON.stringify(fields) : undefined,
      redirect: "error",
      signal: AbortSignal.timeout(30000),
    });
    check(
      result.ok,
      "Meta request failed (HTTP " +
        result.status +
        "). Check account, token, permissions, limits and media URL.",
    );
    return result.json();
  }
  const path = join(dirname(file), "elz-ming-ledger.json");
  const lock = path + ".lock";
  writeFileSync(lock, String(process.pid), { flag: "wx", mode: 0o600 });
  try {
    const entries = existsSync(path)
      ? z.array(state).parse(JSON.parse(readFileSync(path, "utf8")))
      : [];
    const save = () => {
      writeFileSync(
        path + ".tmp",
        JSON.stringify(z.array(state).parse(entries), null, 2),
        { mode: 0o600, flush: true },
      );
      renameSync(path + ".tmp", path);
    };
    check(
      entries.every((e) => e.account === account),
      "Account changed.",
    );
    const fields = options.publish
      ? "id,username,followers_count"
      : "id,username";
    const profile = await meta(account + "?fields=" + fields);
    check(
      profile.id === account && profile.username?.toLowerCase() === "elz.ming",
      "Destination mismatch. Expected @elz.ming.",
    );
    if (options.insights) {
      let snapshots = 0;
      for (const e of entries.filter(
        (e) => e.phase === "published" && e.post,
      )) {
        const { data } = await meta(
          e.post + "/insights?metric=views,reach,likes,comments,saved,shares",
        );
        const metrics = { at: now.toISOString() };
        for (const metric of data) {
          const n = metric.values?.[0]?.value;
          if (typeof n === "number") metrics[metric.name] = n;
        }
        e.metrics.push(metrics);
        save();
        snapshots++;
      }
      return { snapshots };
    }
    const halted = entries.find(
      (e) => e.phase === "creating" || e.phase === "publishing",
    );
    check(
      !halted,
      "Uncertain Meta request for " +
        halted?.id +
        ". Reconcile before retrying.",
    );
    let e = entries.find((e) => e.phase === "processing");
    const r = e
      ? active.find((r) => r.id === e.id)
      : active.find((r) => !entries.some((e) => e.id === r.id));
    if (!r) return { mode: e ? "approval-paused" : "idle" };
    // Legacy approvals authorize Trials only. Recheck on every invocation,
    // including the one that publishes an already prepared container.
    check(
      Number.isSafeInteger(profile.followers_count) &&
        profile.followers_count >= 0,
      "Cannot verify follower count. Posting paused.",
    );
    check(
      profile.followers_count >= 200,
      "Trial Reels need at least 200 followers under your policy. Pause this queue and approve regular Reels in the WhatELZ Reel Bank.",
    );
    const asset = identity(r);
    if (!e) {
      check(
        !entries.some((old) => old.hash === asset),
        "Video already queued or published.",
      );
      if (
        entries.some(
          (old) =>
            old.publishedAt && now - Date.parse(old.publishedAt) < 3600000,
        )
      )
        return { mode: "hourly-cooldown" };
      e = {
        id: r.id,
        hash: asset,
        captionHash: hash(r.caption),
        phase: "creating",
        account,
        metrics: [],
      };
      entries.push(e);
      save();
      const result = await meta(account + "/media", {
        media_type: "REELS",
        video_url: r.videoUrl,
        caption: r.caption,
        trial_params: { graduation_strategy: "MANUAL" },
      });
      e.container = numeric.parse(result.id);
      e.phase = "processing";
      save();
      return { mode: e.phase, id: r.id };
    }
    check(
      e.container && e.hash === asset && e.captionHash === hash(r.caption),
      "Pending video changed. Reconcile before continuing.",
    );
    const { status_code } = await meta(e.container + "?fields=status_code");
    if (status_code === "IN_PROGRESS") return { mode: "processing", id: r.id };
    check(
      status_code === "FINISHED",
      "Container unavailable. Check status in Meta before continuing.",
    );
    e.phase = "publishing";
    save();
    const result = await meta(account + "/media_publish", {
      creation_id: e.container,
    });
    e.post = numeric.parse(result.id);
    e.phase = "published";
    e.publishedAt = now.toISOString();
    save();
    return { mode: "published", id: r.id, post: e.post };
  } finally {
    unlinkSync(lock);
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: {
        publish: { type: "boolean" },
        confirm: { type: "string" },
        insights: { type: "boolean" },
        init: { type: "string" },
        start: { type: "string" },
      },
    });
    check(positionals.length === 1, "Specify one private queue JSON path.");
    if (values.init) {
      check(
        !values.publish && !values.insights,
        "Initialisation is offline only.",
      );
      writeFileSync(
        positionals[0],
        JSON.stringify(generate(values.init, values.start), null, 2),
        { flag: "wx", mode: 0o600 },
      );
    } else console.log(await run(positionals[0], values));
  } catch (error) {
    console.error(
      error instanceof z.ZodError
        ? "Invalid queue, timestamp, account ID or Meta response."
        : error instanceof SyntaxError
          ? "Invalid JSON."
          : error.message,
    );
    process.exitCode = 1;
  }
}
