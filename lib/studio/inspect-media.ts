import sharp from "sharp";

type Dimensions = { width: number; height: number; duration: number | null };

function invalid(): never {
  throw Error("Unsupported or damaged media.");
}

async function imageSize(bytes: Buffer, mime: string): Promise<Dimensions> {
  // Never invoke a document or SVG loader based solely on a Drive MIME label.
  const validSignature =
    (mime === "image/jpeg" && bytes.toString("hex", 0, 3) === "ffd8ff") ||
    (mime === "image/png" &&
      bytes.toString("hex", 0, 8) === "89504e470d0a1a0a") ||
    (mime === "image/webp" &&
      bytes.toString("latin1", 0, 4) === "RIFF" &&
      bytes.toString("latin1", 8, 12) === "WEBP");
  if (!validSignature) invalid();
  const image = sharp(bytes, {
    limitInputPixels: 100_000_000,
    animated: false,
  });
  const meta = await image.metadata();
  if ("image/" + meta.format !== mime) invalid();
  // Reading just the headers can succeed on a truncated upload.
  await image.resize(1, 1).raw().toBuffer();
  return { ...meta.autoOrient, duration: null };
}

type Box = { type: string; data: Buffer };

function required(boxes: Box[], type: string): Buffer {
  return boxes.find((box) => box.type === type)?.data ?? invalid();
}

function movieDuration(header: Buffer) {
  const version = header[0];
  if (version !== 0 && version !== 1) invalid();
  if (header.length < (version ? 112 : 100)) invalid();
  const scale = header.readUInt32BE(version ? 20 : 12);
  const ticks = version
    ? Number(header.readBigUInt64BE(24))
    : header.readUInt32BE(16);
  // Unknown duration is all ones. Never pass guessed lengths to the editor.
  if (
    !scale ||
    !ticks ||
    !Number.isSafeInteger(ticks) ||
    (!version && ticks === 0xffffffff)
  )
    invalid();
  return ticks / scale;
}

function videoSize(bytes: Buffer, mime: string): Dimensions {
  // Walk only four known container levels. Each child is a bounded view of
  // its parent. Skip the media payload, even when it precedes the metadata.
  let remaining = 10_000;
  function boxes(parent: Buffer) {
    const result: Box[] = [];
    for (let offset = 0; offset < parent.length; ) {
      const available = parent.length - offset;
      if (--remaining < 0 || available < 8) invalid();
      const type = parent.toString("latin1", offset + 4, offset + 8);
      let size = parent.readUInt32BE(offset);
      const header = size === 1 ? 16 : 8;
      if (header > available) invalid();
      if (size === 1) size = Number(parent.readBigUInt64BE(offset + 8));
      else if (size === 0) size = available;
      if (size < header || size > available) invalid();
      result.push({
        type,
        data: parent.subarray(offset + header, offset + size),
      });
      offset += size;
    }
    return result;
  }

  const root = boxes(bytes);
  const type = required(root, "ftyp");
  if (
    type.length < 8 ||
    type.length % 4 ||
    !root.some((b) => b.type === "mdat" && b.data.length)
  )
    invalid();
  const brand = type.toString("latin1", 0, 4);
  if (
    mime === "video/quicktime"
      ? brand !== "qt  "
      : !/^(isom|iso[1-9]|mp4[12]|avc1|M4V |M4VH|MSNV|dash)$/.test(brand)
  )
    invalid();

  const movie = boxes(required(root, "moov"));
  const duration = movieDuration(required(movie, "mvhd"));
  for (const track of movie) {
    if (track.type !== "trak") continue;
    const fields = boxes(track.data);
    const media = boxes(required(fields, "mdia"));
    const handler = required(media, "hdlr");
    if (handler.length < 24) invalid();
    if (handler.toString("latin1", 8, 12) !== "vide") continue;
    const tkhd = required(fields, "tkhd");
    if (tkhd[0] !== 0 && tkhd[0] !== 1) invalid();
    // 3 × 3 track transformation matrix, followed by two 16.16 display sizes.
    // Quarter-turn phone recordings exchange the visual axes.
    const m = tkhd[0] === 1 ? 52 : 40;
    const x = tkhd.readInt32BE(m);
    const y = tkhd.readInt32BE(m + 4);
    if (!x && !y) invalid();
    const swap = Math.abs(y) > Math.abs(x);
    const w = Math.round(tkhd.readUInt32BE(m + 36) / 65536);
    const h = Math.round(tkhd.readUInt32BE(m + 40) / 65536);
    return { width: swap ? h : w, height: swap ? w : h, duration };
  }
  return invalid();
}

export async function inspectMedia(
  bytes: Buffer,
  mime: string,
): Promise<Dimensions> {
  try {
    if (!bytes.length || bytes.length > 100 * 1024 * 1024) invalid();
    const size =
      mime === "video/mp4" || mime === "video/quicktime"
        ? videoSize(bytes, mime)
        : await imageSize(bytes, mime);
    if (
      ![size.width, size.height].every(
        (n) => Number.isInteger(n) && n > 0 && n <= 65535,
      )
    )
      invalid();
    return size;
  } catch {
    // Suppress any native decoder details, offsets and input data.
    return invalid();
  }
}
