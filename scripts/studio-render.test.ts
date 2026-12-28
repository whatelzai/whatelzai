import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { Asset } from "../lib/studio/model";
import { canMakeReel, renderFiles } from "../lib/studio/render";

const picture = { mime: "image/png" } as Asset;
const clip = {
  mime: "video/mp4",
  width: 1080,
  height: 1920,
  duration: 12,
} as Asset;
test("ready vertical video reuses the original without reading it", async () => {
  assert.deepEqual(await renderFiles("story", [clip], [""], "contain"), []);
  assert.deepEqual(await renderFiles("reel", [clip], [], "cover"), []);
});

test("incompatible inputs are rejected before downloading any files", async () => {
  await assert.rejects(renderFiles("photo", [], [], "cover"), /1 to 10/);
  await assert.rejects(
    renderFiles("photo", [picture, picture], [], "cover"),
    /one image/,
  );
  await assert.rejects(
    renderFiles("carousel", [picture], [], "cover"),
    /two images/,
  );
  await assert.rejects(
    renderFiles("reel", [picture, clip], [], "cover"),
    /one video/,
  );
  await assert.rejects(
    renderFiles("story", [picture], ["one", "two"], "cover"),
    /one overlay/,
  );
  await assert.rejects(
    renderFiles("story", [{ ...clip, duration: 61 }], [], "cover"),
    /60 seconds/,
  );
  await assert.rejects(
    renderFiles("reel", [{ ...clip, duration: 2 }], [], "contain"),
    /90 seconds/,
  );
  assert.equal(canMakeReel(), false);
  await assert.rejects(
    renderFiles("reel", [clip], ["text"], "cover"),
    /finished 9:16/,
  );
  await assert.rejects(
    renderFiles("reel", [{ ...clip, width: 720 }], [], "contain"),
    /finished 9:16/,
  );
});

// Set STUDIO_CHROME to a Chrome executable to run the real recorder and
// decoder. Uses two solid swatches in an empty page. No uploads or accounts.
test(
  "canvas preserves slide order, dimensions, Chinese copy and playable MP4",
  { skip: !process.env.STUDIO_CHROME, timeout: 45000 },
  async () => {
    const { default: puppeteer } = await import("puppeteer-core");
    const { default: ts } = await import("typescript");
    const browser = await puppeteer.launch({
      headless: true,
      executablePath: process.env.STUDIO_CHROME,
    });
    try {
      const page = await browser.newPage();
      const code = ts.transpile(readFileSync("lib/studio/render.ts", "utf8"), {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      });
      await page.addScriptTag({
        content: "var exports={}, __name = fn => fn;\n" + code,
      });
      const result = await page.evaluate(async () => {
        const { renderFiles } = (
          window as unknown as {
            exports: typeof import("../lib/studio/render");
          }
        ).exports;
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d")!;
        const swatches: Asset[] = [];
        for (const color of ["red", "blue"]) {
          ctx.fillStyle = color;
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          swatches.push({
            url: canvas.toDataURL(),
            mime: "image/png",
          } as Asset);
        }
        const images = await renderFiles(
          "carousel",
          swatches,
          ["重复的东西喜欢做", "Next"],
          "cover",
        );
        const stories = await renderFiles("story", swatches, [], "contain");
        const stills = [];
        for (const image of [...images, ...stories]) {
          const bitmap = await createImageBitmap(image);
          canvas.width = bitmap.width;
          canvas.height = bitmap.height;
          ctx.drawImage(bitmap, 0, 0);
          const center = ctx.getImageData(540, canvas.height / 2, 1, 1).data;
          const text = ctx.getImageData(80, 1100, 900, 120).data;
          stills.push([
            image.type,
            canvas.width,
            canvas.height,
            center[0] > center[2],
            text.some((v, i) => i % 4 === 1 && v > 230),
          ]);
          bitmap.close();
        }
        const [slides] = await renderFiles("reel", swatches, [], "cover");
        const metadata = async (file: File) => {
          const video = document.createElement("video");
          video.src = URL.createObjectURL(file);
          await new Promise<void>((resolve, reject) => {
            video.onloadeddata = () => resolve();
            video.onerror = reject;
          });
          const red = [];
          for (const t of [0.05, 4]) {
            await new Promise<void>((resolve, reject) => {
              video.onseeked = () => resolve();
              video.onerror = reject;
              video.currentTime = t;
            });
            ctx.drawImage(video, 0, 0);
            const rgb = ctx.getImageData(540, 500, 1, 1).data;
            red.push(rgb[0] > rgb[2]);
          }
          return {
            duration: video.duration,
            width: video.videoWidth,
            height: video.videoHeight,
            red,
          };
        };
        const info = await metadata(slides);
        const [overlaid] = await renderFiles(
          "story",
          [
            {
              ...info,
              mime: slides.type,
              url: URL.createObjectURL(slides),
            } as unknown as Asset,
          ],
          ["Story"],
          "cover",
        );
        return { stills, info, story: await metadata(overlaid) };
      });
      assert.deepEqual(result.stills, [
        ["image/jpeg", 1080, 1350, true, true],
        ["image/jpeg", 1080, 1350, false, true],
        ["image/jpeg", 1080, 1920, true, false],
        ["image/jpeg", 1080, 1920, false, false],
      ]);
      for (const clip of [result.info, result.story]) {
        assert.ok(clip.duration > 5.9 && clip.duration < 6.5);
        assert.equal(clip.width, 1080);
        assert.equal(clip.height, 1920);
        assert.deepEqual(clip.red, [true, false]);
      }
    } finally {
      await browser.close();
    }
  },
);
