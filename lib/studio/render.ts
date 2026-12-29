import type { Asset } from "./model";

type Format = "photo" | "carousel" | "story" | "reel";
type Fit = "contain" | "cover";
type Progress = (percent: number) => void;
const width = 1080;
const videoCodec = "video/mp4;codecs=avc1.42E028";
const audioCodec = videoCodec + ",mp4a.40.2";
const fallback =
  "This browser could not export MP4. Use Chrome or choose a finished 9:16 MP4 without overlays.";

export function canMakeReel() {
  return (
    typeof HTMLCanvasElement !== "undefined" &&
    typeof HTMLCanvasElement.prototype.captureStream === "function" &&
    typeof MediaRecorder !== "undefined" &&
    MediaRecorder.isTypeSupported(videoCodec)
  );
}

async function source(asset: Asset) {
  try {
    if (!asset.url) throw Error();
    const response = await fetch(asset.url, {
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(90000),
    });
    if (!response.ok) throw Error();
    return await response.blob();
  } catch {
    throw Error(
      `Could not load ${asset.filename}. Refresh the library and try again.`,
    );
  }
}

// Break on words, including Chinese word boundaries. Shrink to fit the safe
// area, and ask for a shorter line rather than silently changing the copy.
function overlay(ctx: CanvasRenderingContext2D, text: string) {
  if (!text.trim()) return () => {};
  if (text.length <= 500) {
    const words = Array.from(
      new Intl.Segmenter(undefined, { granularity: "word" }).segment(
        text.trim(),
      ),
      (part) => part.segment,
    );
    const height = ctx.canvas.height;
    const bottom = height === 1920 ? 1430 : 1200;
    for (let size = 72; size >= 44; size -= 4) {
      const font = `bold ${size}px -apple-system, BlinkMacSystemFont, "Helvetica Neue", "PingFang SC", "Noto Sans CJK SC", sans-serif`;
      ctx.font = font;
      const lines: string[] = [];
      let line = "";
      const available = width - 180;
      for (const word of words) {
        if (
          word.includes("\n") ||
          ctx.measureText(line + word).width > available
        ) {
          lines.push(line.trimEnd());
          line = "";
        }
        line += line ? word : word.trimStart();
      }
      if (line) lines.push(line.trimEnd());
      const leading = Math.ceil(size * 1.25);
      if (
        leading * lines.length > 370 ||
        lines.some((l) => ctx.measureText(l).width > available)
      )
        continue;
      const fade = ctx.createLinearGradient(
        0,
        bottom - leading * lines.length - 190,
        0,
        height,
      );
      fade.addColorStop(0, "rgba(0,0,0,0)");
      fade.addColorStop(0.27, "rgba(0,0,0,.7)");
      fade.addColorStop(1, "rgba(0,0,0,.78)");
      return () => {
        ctx.fillStyle = fade;
        ctx.fillRect(0, 0, width, height);
        ctx.font = font;
        ctx.fillStyle = "#fff";
        lines.forEach((l, i) =>
          ctx.fillText(l, 80, bottom - (lines.length - 1 - i) * leading),
        );
      };
    }
  }
  throw Error(
    "Shorten the overlay so it fits. Put longer text in the caption.",
  );
}

function frame(
  ctx: CanvasRenderingContext2D,
  media: ImageBitmap | HTMLVideoElement,
  fit: Fit,
  text: string,
) {
  const height = ctx.canvas.height;
  const w = "videoWidth" in media ? media.videoWidth : media.width;
  const h = "videoHeight" in media ? media.videoHeight : media.height;
  if (!w || !h) throw Error("Cannot read the original dimensions.");
  const scale = (fit === "cover" ? Math.max : Math.min)(width / w, height / h);
  const drawText = overlay(ctx, text);
  return () => {
    ctx.fillStyle = "#181818";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(
      media,
      (width - w * scale) / 2,
      (height - h * scale) / 2,
      w * scale,
      h * scale,
    );
    drawText();
  };
}

function jpeg(canvas: HTMLCanvasElement, name: string) {
  return new Promise<File>((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob?.type === "image/jpeg"
          ? resolve(new File([blob], name, { type: blob.type }))
          : reject(Error("JPEG export failed. Try a smaller image.")),
      "image/jpeg",
      0.94,
    ),
  );
}

// Canvas recordings run in real time. Never return a truncated or frozen clip
// if the browser suspends the tab or an encoder stops early.
async function record(
  canvas: HTMLCanvasElement,
  duration: number,
  draw: (ms: number) => void,
  name: string,
  progress: Progress,
  audio?: MediaStream,
) {
  draw(0);
  const stream = canvas.captureStream(30);
  audio?.getAudioTracks().forEach((track) => stream.addTrack(track));
  let raf = 0;
  let recorder: MediaRecorder | undefined;
  let timer: number | undefined;
  try {
    recorder = new MediaRecorder(stream, {
      mimeType: audio ? audioCodec : videoCodec,
      videoBitsPerSecond: 6000000,
      audioBitsPerSecond: 128000,
    });
    const encoder = recorder;
    const chunks: Blob[] = [];
    await new Promise<void>((resolve, reject) => {
      let complete = false;
      const interrupted = () =>
        reject(
          Error(
            "Keep Content Studio open and visible until the video finishes.",
          ),
        );
      timer = window.setTimeout(interrupted, duration + 5000);
      encoder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      encoder.onerror = () => reject(Error(fallback));
      encoder.onstop = () => (complete ? resolve() : interrupted());
      const start = performance.now();
      let last = start;
      let percent = -1;
      const next = () => {
        const now = performance.now();
        if (document.hidden || now - last > 1000) return interrupted();
        last = now;
        const elapsed = now - start;
        try {
          draw(elapsed);
          const nextPercent = Math.min(
            99,
            Math.floor((elapsed / duration) * 100),
          );
          if (nextPercent !== percent) {
            percent = nextPercent;
            progress(percent);
          }
          if (elapsed >= duration) {
            complete = true;
            encoder.stop();
          } else raf = requestAnimationFrame(next);
        } catch (e) {
          reject(e);
        }
      };
      encoder.start();
      next();
    });
    if (!chunks.length) throw Error(fallback);
    const video = new File(chunks, name, { type: "video/mp4" });
    if (video.size > 100 * 1024 * 1024)
      throw Error("Export exceeds 100 MiB. Use a shorter clip.");
    progress(100);
    return [video];
  } finally {
    clearTimeout(timer);
    cancelAnimationFrame(raf);
    if (recorder && recorder.state !== "inactive") recorder.stop();
    stream.getTracks().forEach((track) => track.stop());
  }
}

async function renderVideo(
  asset: Asset,
  format: "reel" | "story",
  text: string,
  fit: Fit,
  progress: Progress,
) {
  const limit = format === "story" ? 60 : 90;
  if (!asset.width || !asset.height || !asset.duration)
    throw Error(
      "Drive is still processing this clip. Try it again when video details are available.",
    );
  const duration = asset.duration ?? 0;
  if (!Number.isFinite(duration) || duration < 3 || duration > limit)
    throw Error(`Choose a video from 3 to ${limit} seconds.`);
  if (
    asset.mime === "video/mp4" &&
    !text.trim() &&
    Math.abs(((asset.width / asset.height) * 16) / 9 - 1) <= 0.01
  ) {
    progress(100);
    return [];
  }
  if (
    !canMakeReel() ||
    !MediaRecorder.isTypeSupported(audioCodec) ||
    typeof AudioContext === "undefined"
  )
    throw Error(fallback);

  const audio = new AudioContext({ sampleRate: 48000 });
  const video = document.createElement("video");
  video.playsInline = true;
  const destination = audio.createMediaStreamDestination();
  try {
    const blob = await source(asset);
    video.src = URL.createObjectURL(blob);
    audio.createMediaElementSource(video).connect(destination);
    // The source plays into the recorder only. Never drop the original audio
    // to work around an autoplay restriction.
    if (audio.state !== "running")
      throw Error(
        "Allow audio playback in this browser to export video with sound.",
      );
    const ctx = output(1920);
    await video.play().catch(() => {
      throw Error(
        "Cannot play this clip. Choose a supported MP4 and allow playback.",
      );
    });
    const draw = frame(ctx, video, fit, text);
    const length = Math.max(3150, duration * 1000);
    return await record(
      ctx.canvas,
      length,
      (ms) => {
        if (
          audio.state !== "running" ||
          video.error ||
          Math.abs(video.currentTime - ms / 1000) > 0.4
        )
          throw Error(
            "Video playback stalled. Keep this tab active and try again.",
          );
        draw();
      },
      `${format}-vertical.mp4`,
      progress,
      destination.stream,
    );
  } finally {
    video.pause();
    URL.revokeObjectURL(video.src);
    video.removeAttribute("src");
    video.load();
    destination.stream.getTracks().forEach((track) => track.stop());
    await audio.close();
  }
}

function output(height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw Error("Canvas is unavailable in this browser.");
  ctx.imageSmoothingQuality = "high";
  return ctx;
}

/** Render in selection order. An empty array means reuse the original vertical MP4. */
export async function renderFiles(
  format: Format,
  assets: Asset[],
  lines: string[],
  fit: Fit,
  progress: Progress = () => {},
): Promise<File[]> {
  if (!assets.length || assets.length > 10)
    throw Error("Choose 1 to 10 files.");
  if (format === "photo" && assets.length !== 1)
    throw Error("Choose one image.");
  if (format === "carousel" && assets.length < 2)
    throw Error("Choose at least two images.");
  if (lines.slice(assets.length).some((l) => l.trim()))
    throw Error("Use one overlay per file.");
  if (assets.some((a) => a.mime.startsWith("video/"))) {
    if (assets.length !== 1 || (format !== "story" && format !== "reel"))
      throw Error("Use one video for a Story or Reel, or select images only.");
    return renderVideo(assets[0], format, lines[0] ?? "", fit, progress);
  }
  const slideshow = format === "reel";
  if (slideshow && !canMakeReel()) throw Error(fallback);
  const ctx = output(slideshow || format === "story" ? 1920 : 1350);
  const files: File[] = [];
  const frames: ImageBitmap[] = [];
  try {
    for (const [index, asset] of assets.entries()) {
      const image = await createImageBitmap(await source(asset)).catch(() => {
        throw Error(`Cannot open ${asset.filename}. Choose JPEG, PNG or WebP.`);
      });
      try {
        frame(ctx, image, fit, lines[index] ?? "")();
      } finally {
        image.close();
      }
      if (slideshow) {
        frames.push(await createImageBitmap(ctx.canvas));
      } else {
        files.push(
          await jpeg(
            ctx.canvas,
            `${format}-${String(index + 1).padStart(2, "0")}.jpg`,
          ),
        );
        progress(Math.round(((index + 1) / assets.length) * 100));
      }
    }
    if (!slideshow) return files;
    return await record(
      ctx.canvas,
      frames.length * 3000 + 150,
      (ms) => {
        const slide = Math.min(frames.length - 1, Math.floor(ms / 3000));
        ctx.drawImage(frames[slide], 0, 0);
      },
      "reel-slideshow.mp4",
      progress,
    );
  } finally {
    frames.forEach((bitmap) => bitmap.close());
    ctx.canvas.width = 0;
  }
}
