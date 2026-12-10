import type { SniffedType } from "./sniff";

/**
 * Removes personal and unnecessary metadata from uploaded images, without re-encoding the pixels (P2-M6, plan §5).
 *
 * - JPEG: every EXIF/XMP/IPTC/comment/vendor segment is dropped (this removes GPS, camera serials, maker notes and
 *   thumbnails). A fresh minimal EXIF block is written back with only the **orientation** (so the photo still shows the
 *   right way up) and the **date the photo was taken**. The colour profile (ICC) and Adobe colour segment are kept.
 * - PNG: text, time and EXIF chunks are dropped.
 * - WebP: EXIF and XMP chunks are dropped and the extended-header flags updated.
 * - PDF and anything else: unchanged (documents are kept as the original file).
 *
 * A file that does not parse is refused (`MalformedImage`), never stored half-cleaned.
 */
export class MalformedImage extends Error {}

export type CleanResult = { bytes: Buffer; takenAt: string | null; orientation: number | null };

const EXIF_DATE = /^\d{4}:\d{2}:\d{2} \d{2}:\d{2}:\d{2}$/u;

export function stripImageMetadata(input: Buffer, mime: SniffedType): CleanResult {
  if (mime === "image/jpeg") return cleanJpeg(input);
  if (mime === "image/png") return { bytes: cleanPng(input), takenAt: null, orientation: null };
  if (mime === "image/webp") return { bytes: cleanWebp(input), takenAt: null, orientation: null };
  return { bytes: input, takenAt: null, orientation: null };
}

/** "2026:12:10 09:15:00" (camera local time) → "2026-12-10T09:15:00"; anything else → null. */
export function exifDateToIso(v: string | null): string | null {
  if (!v || !EXIF_DATE.test(v)) return null;
  const iso = `${v.slice(0, 4)}-${v.slice(5, 7)}-${v.slice(8, 10)}T${v.slice(11)}`;
  const d = new Date(`${iso}Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 19) !== iso ? null : iso;
}

// ───────────── JPEG ─────────────

function cleanJpeg(b: Buffer): CleanResult {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) throw new MalformedImage("not a jpeg");
  const kept: Buffer[] = [];
  let orientation: number | null = null;
  let date: string | null = null;
  let i = 2;
  for (;;) {
    if (i >= b.length) throw new MalformedImage("no image data");
    if (b[i] !== 0xff) throw new MalformedImage("bad marker");
    while (i < b.length && b[i] === 0xff) i++; // fill bytes
    if (i >= b.length) throw new MalformedImage("truncated");
    const marker = b[i]!;
    i++;
    if (marker === 0xd9) throw new MalformedImage("no image data");
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      kept.push(Buffer.from([0xff, marker]));
      continue;
    }
    if (i + 2 > b.length) throw new MalformedImage("truncated");
    const len = b.readUInt16BE(i);
    if (len < 2 || i + len > b.length) throw new MalformedImage("bad segment length");
    const seg = b.subarray(i - 2, i + len);
    const data = b.subarray(i + 2, i + len);
    i += len;
    if (marker === 0xda) {
      // Start of scan: the rest is compressed image data (and the end marker); keep it as it is.
      kept.push(seg, b.subarray(i));
      break;
    }
    if (marker === 0xe1) {
      if (data.subarray(0, 6).toString("latin1") === "Exif\0\0") {
        const info = readExif(data.subarray(6));
        orientation ??= info.orientation;
        date ??= info.date;
      }
      continue; // EXIF and XMP
    }
    if (marker === 0xe2 && data.subarray(0, 12).toString("latin1") !== "ICC_PROFILE\0") continue; // FlashPix, MPF
    if ((marker >= 0xe3 && marker <= 0xed) || marker === 0xef || marker === 0xfe) continue; // vendor, IPTC, comments
    kept.push(seg);
  }
  const takenAt = exifDateToIso(date);
  const exif = buildExif(orientation, takenAt ? date : null);
  const head = Buffer.from([0xff, 0xd8]);
  // The new EXIF block goes after a JFIF header (if any), as the standard expects.
  const jfifFirst = kept[0] && kept[0][1] === 0xe0 ? [kept.shift()!] : [];
  return { bytes: Buffer.concat([head, ...jfifFirst, ...(exif ? [exif] : []), ...kept]), takenAt, orientation };
}

type ExifInfo = { orientation: number | null; date: string | null };

/** Reads only orientation (IFD0 0x0112) and the capture date (0x9003, else 0x0132). Never throws. */
function readExif(t: Buffer): ExifInfo {
  const out: ExifInfo = { orientation: null, date: null };
  try {
    if (t.length < 8) return out;
    const le = t[0] === 0x49 && t[1] === 0x49;
    if (!le && !(t[0] === 0x4d && t[1] === 0x4d)) return out;
    const u16 = (o: number) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o));
    const u32 = (o: number) => (le ? t.readUInt32LE(o) : t.readUInt32BE(o));
    if (u16(2) !== 42) return out;
    const ascii = (entry: number) => {
      const count = u32(entry + 4);
      if (count < 19 || count > 64) return null;
      const off = count <= 4 ? entry + 8 : u32(entry + 8);
      if (off + 19 > t.length) return null;
      return t.subarray(off, off + 19).toString("latin1");
    };
    const ifd = (off: number, visit: (tag: number, entry: number) => void) => {
      if (off + 2 > t.length) return;
      const n = u16(off);
      for (let k = 0; k < n && k < 512; k++) {
        const e = off + 2 + k * 12;
        if (e + 12 > t.length) return;
        visit(u16(e), e);
      }
    };
    let exifIfd: number | null = null;
    let dateTime: string | null = null;
    ifd(u32(4), (tag, e) => {
      if (tag === 0x0112) {
        const v = u16(e + 8);
        if (v >= 1 && v <= 8) out.orientation = v;
      } else if (tag === 0x8769) exifIfd = u32(e + 8);
      else if (tag === 0x0132) dateTime = ascii(e);
    });
    if (exifIfd !== null) ifd(exifIfd, (tag, e) => { if (tag === 0x9003) out.date = ascii(e); });
    out.date = out.date && EXIF_DATE.test(out.date) ? out.date : dateTime && EXIF_DATE.test(dateTime) ? dateTime : null;
  } catch {
    return out;
  }
  return out;
}

/** A minimal big-endian EXIF APP1 segment with only orientation and DateTimeOriginal. */
function buildExif(orientation: number | null, date: string | null): Buffer | null {
  const keepOrientation = orientation !== null && orientation !== 1;
  if (!keepOrientation && !date) return null;
  const ifd0Count = (keepOrientation ? 1 : 0) + (date ? 1 : 0);
  const ifd0Size = 2 + ifd0Count * 12 + 4;
  const exifIfdOff = 8 + ifd0Size;
  const exifIfdSize = date ? 2 + 12 + 4 : 0;
  const dateOff = exifIfdOff + exifIfdSize;
  const tiff = Buffer.alloc(dateOff + (date ? 20 : 0));
  tiff.write("MM", 0, "latin1");
  tiff.writeUInt16BE(42, 2);
  tiff.writeUInt32BE(8, 4);
  let p = 8;
  tiff.writeUInt16BE(ifd0Count, p);
  p += 2;
  if (keepOrientation) {
    tiff.writeUInt16BE(0x0112, p); tiff.writeUInt16BE(3, p + 2); tiff.writeUInt32BE(1, p + 4); tiff.writeUInt16BE(orientation!, p + 8);
    p += 12;
  }
  if (date) {
    tiff.writeUInt16BE(0x8769, p); tiff.writeUInt16BE(4, p + 2); tiff.writeUInt32BE(1, p + 4); tiff.writeUInt32BE(exifIfdOff, p + 8);
    p += 12;
  }
  tiff.writeUInt32BE(0, p);
  if (date) {
    p = exifIfdOff;
    tiff.writeUInt16BE(1, p);
    tiff.writeUInt16BE(0x9003, p + 2); tiff.writeUInt16BE(2, p + 4); tiff.writeUInt32BE(20, p + 6); tiff.writeUInt32BE(dateOff, p + 10);
    tiff.writeUInt32BE(0, p + 14);
    tiff.write(date, dateOff, "latin1");
  }
  const payload = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
  const head = Buffer.alloc(4);
  head[0] = 0xff; head[1] = 0xe1; head.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([head, payload]);
}

// ───────────── PNG ─────────────

const PNG_DROP = new Set(["eXIf", "tEXt", "zTXt", "iTXt", "tIME"]);

function cleanPng(b: Buffer): Buffer {
  const out: Buffer[] = [b.subarray(0, 8)];
  let i = 8;
  let ended = false;
  while (i < b.length) {
    if (i + 12 > b.length) throw new MalformedImage("truncated chunk");
    const len = b.readUInt32BE(i);
    const end = i + 12 + len;
    if (len > 0x7fffffff || end > b.length) throw new MalformedImage("bad chunk length");
    const type = b.subarray(i + 4, i + 8).toString("latin1");
    if (!PNG_DROP.has(type)) out.push(b.subarray(i, end));
    i = end;
    if (type === "IEND") { ended = true; break; }
  }
  if (!ended) throw new MalformedImage("no end chunk");
  return Buffer.concat(out);
}

// ───────────── WebP ─────────────

function cleanWebp(b: Buffer): Buffer {
  if (b.length < 20) throw new MalformedImage("truncated");
  const riffEnd = 8 + b.readUInt32LE(4);
  if (riffEnd > b.length) throw new MalformedImage("bad size");
  const chunks: Buffer[] = [];
  let i = 12;
  while (i < riffEnd) {
    if (i + 8 > riffEnd) throw new MalformedImage("truncated chunk");
    const type = b.subarray(i, i + 4).toString("latin1");
    const size = b.readUInt32LE(i + 4);
    const end = i + 8 + size + (size % 2);
    if (end > riffEnd) throw new MalformedImage("bad chunk length");
    if (type !== "EXIF" && type !== "XMP ") {
      const c = Buffer.from(b.subarray(i, end));
      if (type === "VP8X" && size >= 1) c[8] = c[8]! & ~0x0c; // clear the EXIF and XMP flags
      chunks.push(c);
    }
    i = end;
  }
  if (!chunks.length) throw new MalformedImage("no image data");
  const body = Buffer.concat(chunks);
  const head = Buffer.alloc(12);
  head.write("RIFF", 0, "latin1");
  head.writeUInt32LE(body.length + 4, 4);
  head.write("WEBP", 8, "latin1");
  return Buffer.concat([head, body]);
}
