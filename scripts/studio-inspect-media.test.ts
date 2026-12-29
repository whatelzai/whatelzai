import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { inspectMedia } from "../lib/studio/inspect-media";

function rejectMedia(bytes: Buffer, mime = "video/mp4") {
  return assert.rejects(inspectMedia(bytes, mime), {
    message: "Unsupported or damaged media.",
  });
}

test("inspects still images and accounts for phone orientation", async () => {
  const image = sharp({
    create: { width: 7, height: 4, channels: 3, background: "#409cab" },
  });
  for (const format of ["png", "webp"] as const) {
    const bytes = await image.clone()[format]().toBuffer();
    assert.deepEqual(await inspectMedia(bytes, "image/" + format), {
      width: 7,
      height: 4,
      duration: null,
    });
  }
  const jpeg = await image.withMetadata({ orientation: 6 }).jpeg().toBuffer();
  assert.deepEqual(await inspectMedia(jpeg, "image/jpeg"), {
    width: 4,
    height: 7,
    duration: null,
  });
  await rejectMedia(jpeg, "image/png");
  await rejectMedia(jpeg.subarray(0, jpeg.length - 10), "image/jpeg");
  await rejectMedia(Buffer.from("<svg/>"), "image/svg+xml");
});

function box(name: string, ...parts: Buffer[]) {
  const data = Buffer.concat(parts);
  const header = Buffer.alloc(8);
  header.writeUInt32BE(8 + data.length);
  header.write(name, 4, "latin1");
  return Buffer.concat([header, data]);
}

function movie({
  brand = "isom",
  version = 0,
  rotate = false,
  video = true,
  scale = 1000,
} = {}) {
  const mvhd = Buffer.alloc(version ? 112 : 100);
  mvhd[0] = version;
  mvhd.writeUInt32BE(scale, version ? 20 : 12);
  if (version) mvhd.writeBigUInt64BE(BigInt(12500), 24);
  else mvhd.writeUInt32BE(12500, 16);
  const tkhd = Buffer.alloc(version ? 96 : 84);
  tkhd[0] = version;
  const m = version ? 52 : 40;
  tkhd.writeInt32BE(65536, m + (rotate ? 4 : 0));
  tkhd.writeInt32BE(rotate ? -65536 : 65536, m + (rotate ? 12 : 16));
  tkhd.writeInt32BE(1 << 30, m + 32);
  tkhd.writeUInt32BE(1920 * 65536, m + 36);
  tkhd.writeUInt32BE(1080 * 65536, m + 40);
  function track(handler: string) {
    const hdlr = Buffer.alloc(24);
    hdlr.write(handler, 8);
    return box("trak", box("tkhd", tkhd), box("mdia", box("hdlr", hdlr)));
  }
  return Buffer.concat([
    box("ftyp", Buffer.from(brand + "0000")),
    box(
      "moov",
      box("mvhd", mvhd),
      track("soun"),
      ...(video ? [track("vide")] : []),
    ),
    box("mdat", Buffer.from([1, 2])),
  ]);
}

test("uses the video track, movie timescale and rotation for MP4 and MOV", async () => {
  assert.deepEqual(await inspectMedia(movie(), "video/mp4"), {
    width: 1920,
    height: 1080,
    duration: 12.5,
  });
  const mov = movie({ brand: "qt  ", version: 1, rotate: true });
  assert.deepEqual(await inspectMedia(mov, "video/quicktime"), {
    width: 1080,
    height: 1920,
    duration: 12.5,
  });
  await rejectMedia(mov);
  await rejectMedia(movie(), "video/quicktime");
});

test("respects extended and to-end box sizes", async () => {
  const free = Buffer.alloc(16);
  free.writeUInt32BE(1);
  free.write("free", 4);
  free.writeBigUInt64BE(BigInt(16), 8);
  const bytes = movie();
  bytes.writeUInt32BE(0, bytes.length - 10);
  assert.deepEqual(
    await inspectMedia(Buffer.concat([free, bytes]), "video/mp4"),
    {
      width: 1920,
      height: 1080,
      duration: 12.5,
    },
  );
  free.writeBigUInt64BE(BigInt(Number.MAX_SAFE_INTEGER), 8);
  await rejectMedia(Buffer.concat([free, bytes]));
});

test("rejects missing or malformed metadata and bounds the box walk", async () => {
  await rejectMedia(movie({ brand: "avif" }));
  await rejectMedia(movie({ version: 2 }));
  await rejectMedia(movie({ video: false }));
  await rejectMedia(movie({ scale: 0 }));
  await rejectMedia(movie().subarray(0, -1));
  await rejectMedia(movie().subarray(0, -10));
  const badTrack = movie();
  const matrix = badTrack.lastIndexOf("tkhd") + 4 + 40;
  badTrack.fill(0, matrix, matrix + 8);
  await rejectMedia(badTrack);
  const badChild = movie();
  badChild.writeUInt32BE(5, badChild.indexOf("mvhd") - 4);
  await rejectMedia(badChild);
  const badDuration = movie({ version: 1 });
  badDuration.fill(
    255,
    badDuration.indexOf("mvhd") + 28,
    badDuration.indexOf("mvhd") + 36,
  );
  await rejectMedia(badDuration);
  await rejectMedia(
    Buffer.concat([...Array<Buffer>(10001).fill(box("free")), movie()]),
  );
});
