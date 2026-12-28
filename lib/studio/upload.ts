import type { Asset } from "./model";

const formats: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  mp4: "video/mp4",
  mov: "video/quicktime",
};

type Dimensions = { width: number; height: number; duration: number | null };

async function dimensions(file: File, mime: string): Promise<Dimensions> {
  const video = mime.startsWith("video/")
    ? document.createElement("video")
    : null;
  const media = video ?? new Image();
  const url = URL.createObjectURL(file);
  let timer: number | undefined;
  try {
    return await new Promise<Dimensions>((resolve, reject) => {
      const failed = () =>
        reject(
          Error(
            video
              ? "This browser could not read the video. Try an H.264 MP4."
              : "This browser could not read the image. Try a JPEG or PNG.",
          ),
        );
      timer = window.setTimeout(failed, 25000);
      media.onerror = failed;
      if (video) {
        video.muted = true;
        video.playsInline = true;
        video.preload = "metadata";
        video.onloadedmetadata = () => {
          const ready = () => {
            if (
              video.videoWidth &&
              video.videoHeight &&
              Number.isFinite(video.duration) &&
              video.duration > 0
            )
              resolve({
                width: video.videoWidth,
                height: video.videoHeight,
                duration: video.duration,
              });
            else failed();
          };
          if (video.duration === Infinity) {
            // Some browsers only discover fragmented recordings' end after seeking.
            video.onseeked = ready;
            video.currentTime = Number.MAX_SAFE_INTEGER;
          } else ready();
        };
      } else {
        const image = media as HTMLImageElement;
        image.onload = () =>
          image.naturalWidth && image.naturalHeight
            ? resolve({
                width: image.naturalWidth,
                height: image.naturalHeight,
                duration: null,
              })
            : failed();
      }
      media.src = url;
    });
  } finally {
    window.clearTimeout(timer);
    media.onerror = null;
    media.removeAttribute("src");
    video?.load();
    URL.revokeObjectURL(url);
  }
}

// Only one full file at a time in Web Crypto, even if several uploads run.
let hashing = Promise.resolve();
function digest(file: File) {
  const work = hashing.then(async () => {
    const bytes = await file.arrayBuffer();
    const hash = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(hash), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
  });
  hashing = work.then(
    () => {},
    () => {},
  );
  return work;
}

async function register(
  payload: object,
): Promise<{ asset: Asset } | { url: string }> {
  const response = await fetch("/api/studio/assets", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    cache: "no-store",
    redirect: "error",
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result)
    throw Error(result?.error || "Could not open your library. Retry.");
  return result;
}

function put(
  url: string,
  file: File,
  mime: string,
  progress?: (pct: number) => void,
) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    request.setRequestHeader("Content-Type", mime);
    request.timeout = 15 * 60_000;
    request.upload.onprogress = (event) => {
      if (event.lengthComputable)
        progress?.(Math.round(5 + (90 * event.loaded) / event.total));
    };
    request.onload = () => {
      if (request.status === 413)
        reject(Error("Storage rejected the file size. Try a smaller export."));
      else resolve();
    };
    // Verify against storage even after losing the response or a concurrent
    // duplicate PUT. Only a successful finish can produce a library record.
    request.ontimeout = request.onerror = () => resolve();
    request.onabort = () =>
      reject(Error("Upload interrupted. Retry with the same file."));
    request.send(file);
  });
}

export async function uploadFile(
  file: File,
  collection: string,
  notes: string,
  onProgress?: (pct: number) => void,
): Promise<Asset> {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const mime = file.type || formats[ext];
  if (!Object.values(formats).includes(mime))
    throw Error("Choose a JPEG, PNG, WebP, MP4 or MOV file.");
  if (!file.size || file.size > 100 * 1024 * 1024)
    throw Error("Choose a non-empty file up to 100 MiB.");
  const folder = file.webkitRelativePath?.split("/").slice(0, -1).join("/");
  const group = collection.trim() || folder?.slice(0, 160) || "Inbox";
  if (group.length > 160 || notes.trim().length > 2000)
    throw Error(
      "Use up to 160 characters for the collection and 2,000 for notes.",
    );
  onProgress?.(0);
  const payload = {
    filename: file.name,
    bytes: file.size,
    mime,
    collection: group,
    notes: notes.trim(),
    ...(await dimensions(file, mime)),
    sha256: await digest(file),
  };
  onProgress?.(5);
  let result = await register({ ...payload, action: "start" });
  if ("url" in result) {
    await put(result.url, file, mime, onProgress);
    result = await register({ ...payload, action: "finish" });
  }
  if (!("asset" in result)) throw Error("Could not verify this upload. Retry.");
  onProgress?.(100);
  return result.asset;
}
