/**
 * Synthetic test images with personal metadata (GPS, camera make, comments), built byte by byte so the tests can
 * prove it is removed. No real photo or location is used: the coordinates are made up.
 */

/** A real, decodable 96×64 JPEG (solid colour, no metadata), generated once for these tests. */
export const BASE_JPEG = Buffer.from(
  "/9j/2wBDAAoHBwgHBgoICAgLCgoLDhgQDg0NDh0VFhEYIx8lJCIfIiEmKzcvJik0KSEiMEExNDk7Pj4+JS5ESUM8SDc9Pjv/2wBDAQoLCw4NDhwQEBw7KCIoOzs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozv/wAARCABAAGADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAP/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAb/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCwCVUwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD//2Q==",
  "base64",
);

export const FAKE_GPS_MARKER = "GPSFAKE-23.0225N-72.5714E";
export const FAKE_CAMERA = "SyntheticCam-SERIAL-0042";

function seg(marker: number, data: Buffer) {
  const h = Buffer.alloc(4);
  h[0] = 0xff; h[1] = marker; h.writeUInt16BE(data.length + 2, 2);
  return Buffer.concat([h, data]);
}

/** Little-endian EXIF with camera make, orientation, DateTime, an Exif IFD (DateTimeOriginal) and a GPS IFD. */
export function exifSegment(opts: { orientation?: number; date?: string } = {}) {
  const date = opts.date ?? "2026:12:09 10:15:30";
  const t = Buffer.alloc(400);
  t.write("II", 0, "latin1"); t.writeUInt16LE(42, 2); t.writeUInt32LE(8, 4);
  const make = Buffer.from(`${FAKE_CAMERA}\0`, "latin1");
  const gpsText = Buffer.from(`${FAKE_GPS_MARKER}\0`, "latin1");
  // Layout: IFD0 at 8 (5 entries) → 8+2+60+4 = 74; Exif IFD at 74 (1 entry, 18 bytes) → 92; GPS IFD at 92 (1 entry) → 110;
  // data: make at 110, date at 110+make, original date after, gps text after.
  const ifd0 = 8, exifIfd = 74, gpsIfd = 92;
  let data = 110;
  const makeOff = data; data += make.length;
  const dtOff = data; data += 20;
  const dtoOff = data; data += 20;
  const gpsOff = data; data += gpsText.length;
  const entry = (at: number, tag: number, type: number, count: number, value: number, short = false) => {
    t.writeUInt16LE(tag, at); t.writeUInt16LE(type, at + 2); t.writeUInt32LE(count, at + 4);
    if (short) t.writeUInt16LE(value, at + 8); else t.writeUInt32LE(value, at + 8);
  };
  t.writeUInt16LE(5, ifd0);
  entry(ifd0 + 2, 0x010f, 2, make.length, makeOff);
  entry(ifd0 + 14, 0x0112, 3, 1, opts.orientation ?? 6, true);
  entry(ifd0 + 26, 0x0132, 2, 20, dtOff);
  entry(ifd0 + 38, 0x8769, 4, 1, exifIfd);
  entry(ifd0 + 50, 0x8825, 4, 1, gpsIfd);
  t.writeUInt32LE(0, ifd0 + 62);
  t.writeUInt16LE(1, exifIfd); entry(exifIfd + 2, 0x9003, 2, 20, dtoOff); t.writeUInt32LE(0, exifIfd + 14);
  t.writeUInt16LE(1, gpsIfd); entry(gpsIfd + 2, 0x001b, 7, gpsText.length, gpsOff); t.writeUInt32LE(0, gpsIfd + 14);
  make.copy(t, makeOff);
  t.write(`${date}\0`, dtOff, "latin1");
  t.write(`${date}\0`, dtoOff, "latin1");
  gpsText.copy(t, gpsOff);
  return seg(0xe1, Buffer.concat([Buffer.from("Exif\0\0", "latin1"), t.subarray(0, data)]));
}

/** BASE_JPEG with EXIF (GPS, camera), XMP, IPTC and a comment inserted after the start marker. */
export function jpegWithMetadata(opts: { orientation?: number; date?: string } = {}) {
  const xmp = seg(0xe1, Buffer.from(`http://ns.adobe.com/xap/1.0/\0<x:xmpmeta><exif:GPSLatitude>${FAKE_GPS_MARKER}</exif:GPSLatitude></x:xmpmeta>`, "latin1"));
  const iptc = seg(0xed, Buffer.from(`Photoshop 3.0\0${FAKE_CAMERA}`, "latin1"));
  const com = seg(0xfe, Buffer.from(`comment ${FAKE_GPS_MARKER}`, "latin1"));
  return Buffer.concat([BASE_JPEG.subarray(0, 2), exifSegment(opts), xmp, iptc, com, BASE_JPEG.subarray(2)]);
}

function crc32(buf: Buffer) {
  let c = ~0;
  for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); }
  return ~c >>> 0;
}
function pngChunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

/** A 1×1 PNG with tEXt (camera), eXIf (GPS marker) and tIME chunks. */
export function pngWithMetadata() {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(1, 0); ihdr.writeUInt32BE(1, 4); ihdr[8] = 8; ihdr[9] = 2;
  const idat = Buffer.from("789c63f8cfc0000003010100c9fe92ef", "hex");
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"), pngChunk("IHDR", ihdr), pngChunk("tEXt", Buffer.from(`Make\0${FAKE_CAMERA}`, "latin1")),
    pngChunk("eXIf", Buffer.from(`MM\0*${FAKE_GPS_MARKER}`, "latin1")), pngChunk("tIME", Buffer.from("07ea0c090a0f1e", "hex")),
    pngChunk("IDAT", idat), pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

/** A WebP container (VP8L payload is a placeholder) with EXIF and XMP chunks and the matching VP8X flags. */
export function webpWithMetadata() {
  const chunk = (type: string, data: Buffer) => {
    const h = Buffer.alloc(8); h.write(type, 0, "latin1"); h.writeUInt32LE(data.length, 4);
    return Buffer.concat([h, data, data.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]);
  };
  const vp8x = Buffer.alloc(10); vp8x[0] = 0x0c;
  const body = Buffer.concat([
    Buffer.from("WEBP", "latin1"), chunk("VP8X", vp8x), chunk("VP8L", Buffer.from("2f0000000700", "hex")),
    chunk("EXIF", Buffer.from(`II*\0${FAKE_GPS_MARKER}`, "latin1")), chunk("XMP ", Buffer.from(`<x>${FAKE_CAMERA}</x>`, "latin1")),
  ]);
  const h = Buffer.alloc(8); h.write("RIFF", 0, "latin1"); h.writeUInt32LE(body.length, 4);
  return Buffer.concat([h, body]);
}

/** BASE_JPEG with metadata hidden AFTER the image data: an EXIF/XMP segment before the end marker and a trailer after it. */
export function jpegWithLateMetadata() {
  const xmp = seg(0xe1, Buffer.from(`http://ns.adobe.com/xap/1.0/\0<x>${FAKE_GPS_MARKER}</x>`, "latin1"));
  const body = BASE_JPEG.subarray(0, BASE_JPEG.length - 2);
  return Buffer.concat([body, xmp, Buffer.from([0xff, 0xd9]), Buffer.from(`TRAILER ${FAKE_CAMERA}`, "latin1")]);
}

/** A PNG of any declared size (the pixel data is not decoded), optionally with an extra chunk. */
export function pngOfSize(width: number, height: number, extra?: { type: string; data: Buffer }) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
  const idat = Buffer.from("789c63f8cfc0000003010100c9fe92ef", "hex");
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"), pngChunk("IHDR", ihdr), ...(extra ? [pngChunk(extra.type, extra.data)] : []),
    pngChunk("IDAT", idat), pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

/** webpWithMetadata plus an unknown chunk carrying the fake GPS text. */
export function webpWithUnknownChunk() {
  const base = webpWithMetadata();
  const data = Buffer.from(`${FAKE_GPS_MARKER}!`, "latin1");
  const h = Buffer.alloc(8); h.write("zzGP", 0, "latin1"); h.writeUInt32LE(data.length, 4);
  const extra = Buffer.concat([h, data, data.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]);
  const out = Buffer.concat([base, extra]);
  out.writeUInt32LE(out.length - 8, 4);
  return out;
}
