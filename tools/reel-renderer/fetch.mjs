import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
// Use stdin so private URLs stay out of argv and shell history.
let data = "";
for await (const chunk of process.stdin) data += chunk;
const { week, clips } = JSON.parse(data);
const origin = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).origin;
if (
  !origin.startsWith("https://") ||
  !/^\d{4}-\d\d-\d\d$/.test(week) ||
  !Array.isArray(clips) ||
  !clips.length
)
  throw Error("Expected a weekly clip manifest");
const dest = path.resolve(process.argv[2] || "clips", week, randomUUID());
await fs.mkdir(dest, { recursive: true, mode: 0o700 });
for (const { clip, url } of clips) {
  const u = new URL(url);
  const ext = u.pathname.match(/\.(mp4|mov|webm)$/)?.[1];
  if (
    !ext ||
    u.origin !== origin ||
    !u.pathname.startsWith("/storage/v1/object/sign/elz-reel-bank-private/") ||
    !u.pathname.includes("/" + week + "/" + clip + "/") ||
    ![
      "leg-press",
      "writing",
      "typing",
      "reading",
      "juice",
      "pushups",
      "walking",
    ].includes(clip)
  )
    throw Error("Invalid source");
  const response = await fetch(u, {
    redirect: "error",
    signal: AbortSignal.timeout(120000),
  }).catch(() => null);
  if (!response?.ok || !response.body)
    throw Error("Refresh private links and try again");
  await fs.writeFile(path.join(dest, clip + "." + ext), response.body, {
    flag: "wx",
    mode: 0o600,
  });
}
console.log(dest);
