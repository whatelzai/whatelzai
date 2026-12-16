import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import installer from "@ffmpeg-installer/ffmpeg";
for (const [size, duration] of [
  ["640x360", 18],
  ["360x640", 22],
]) {
  const dir = mkdtempSync(join(tmpdir(), "reels-"));
  try {
    execFileSync(installer.path, [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=c=yellow:s=" + size + ":r=30:d=" + duration,
      join(dir, "writing.mp4"),
    ]);
    execFileSync(process.execPath, [
      "render.mjs",
      "test/sample.json",
      dir,
      dir,
    ]);
    const data = execFileSync(
      installer.path,
      [
        "-v",
        "error",
        "-i",
        join(dir, "001-writing.mp4"),
        "-vf",
        "scale=108:192",
        "-pix_fmt",
        "rgb24",
        "-f",
        "rawvideo",
        "-",
      ],
      { maxBuffer: 50000000 },
    );
    assert.equal(data.length, 108 * 192 * 3 * 30 * Math.min(duration, 20));
    assert.ok(data[3 * (96 * 108 + 5)] > 100);
    assert.equal(data[3 * (5 * 108 + 5)] > 100, duration === 22);
    console.log(size, duration, "passed");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
