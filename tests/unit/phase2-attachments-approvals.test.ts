/** Phase 2 PR 3 (P2-M6/M7): metadata removal, recurring schedules and approval-rule matching. Synthetic data only. */
import { describe, expect, it } from "vitest";
import { exifDateToIso, MalformedImage, stripImageMetadata } from "@/server/files/metadata";
import { sniffMime } from "@/server/files/sniff";
import { addDays, followingOccurrence, nextOccurrence, type Schedule } from "@/modules/recurring/schedule";
import { ruleMatches } from "@/modules/approvals/match";
import { BASE_JPEG, FAKE_CAMERA, FAKE_GPS_MARKER, jpegWithLateMetadata, jpegWithMetadata, pngOfSize, pngWithMetadata, webpWithMetadata, webpWithUnknownChunk } from "../support/images";

const has = (b: Buffer, s: string) => b.includes(Buffer.from(s, "latin1"));

describe("image metadata removal", () => {
  it("JPEG: GPS, camera, XMP, IPTC and comments are removed; orientation and the photo date are kept", () => {
    const input = jpegWithMetadata({ orientation: 6 });
    expect(has(input, FAKE_GPS_MARKER) && has(input, FAKE_CAMERA)).toBe(true);
    const r = stripImageMetadata(input, "image/jpeg");
    expect(has(r.bytes, FAKE_GPS_MARKER)).toBe(false);
    expect(has(r.bytes, FAKE_CAMERA)).toBe(false);
    expect(has(r.bytes, "http://ns.adobe.com/xap")).toBe(false);
    expect(has(r.bytes, "Photoshop 3.0")).toBe(false);
    expect(r.orientation).toBe(6);
    expect(r.takenAt).toBe("2026-12-09T10:15:30");
    expect(sniffMime(r.bytes)).toBe("image/jpeg");
    // The kept EXIF block is minimal and readable again (orientation + date only).
    const again = stripImageMetadata(r.bytes, "image/jpeg");
    expect(again.orientation).toBe(6);
    expect(again.takenAt).toBe("2026-12-09T10:15:30");
    expect(again.bytes.equals(r.bytes)).toBe(true);
    // The compressed image data itself is untouched.
    expect(r.bytes.subarray(r.bytes.length - 40).equals(BASE_JPEG.subarray(BASE_JPEG.length - 40))).toBe(true);
  });

  it("JPEG: an upright photo with no date gets no EXIF block at all", () => {
    const r = stripImageMetadata(jpegWithMetadata({ orientation: 1, date: "not a date at all!!" }), "image/jpeg");
    expect(r.orientation).toBe(1);
    expect(r.takenAt).toBeNull();
    expect(has(r.bytes, "Exif\0\0")).toBe(false);
    expect(r.bytes.equals(BASE_JPEG)).toBe(true);
  });

  it("PNG and WebP: text, time, EXIF and XMP chunks are removed", () => {
    const png = stripImageMetadata(pngWithMetadata(), "image/png").bytes;
    expect(has(png, FAKE_GPS_MARKER) || has(png, FAKE_CAMERA) || has(png, "tIME")).toBe(false);
    expect(has(png, "IHDR") && has(png, "IDAT") && has(png, "IEND")).toBe(true);
    const webp = stripImageMetadata(webpWithMetadata(), "image/webp").bytes;
    expect(has(webp, FAKE_GPS_MARKER) || has(webp, FAKE_CAMERA)).toBe(false);
    expect(webp.readUInt32LE(4)).toBe(webp.length - 8);
    expect(webp[20]! & 0x0c).toBe(0); // VP8X flags no longer announce EXIF/XMP
  });

  it("malformed images are refused, never stored half-cleaned; PDFs are left as the original", () => {
    expect(() => stripImageMetadata(Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 1, 2]), "image/jpeg")).toThrow(MalformedImage);
    expect(() => stripImageMetadata(BASE_JPEG.subarray(0, 120), "image/jpeg")).toThrow(MalformedImage);
    expect(() => stripImageMetadata(pngWithMetadata().subarray(0, 40), "image/png")).toThrow(MalformedImage);
    // A chunk that declares more bytes than it holds (a widely copied, broken "1 px PNG").
    const overrun = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f8cf000000020001e221bc330000000049454e44ae426082", "hex");
    expect(() => stripImageMetadata(overrun, "image/png")).toThrow(MalformedImage);
    const pdf = Buffer.from("%PDF-1.4\n/Author (Someone)\n%%EOF", "latin1");
    expect(stripImageMetadata(pdf, "application/pdf").bytes.equals(pdf)).toBe(true);
  });

  it("JPEG: metadata after the image data and anything after the end marker are removed too", () => {
    const input = jpegWithLateMetadata();
    expect(has(input, FAKE_GPS_MARKER) && has(input, FAKE_CAMERA)).toBe(true);
    const r = stripImageMetadata(input, "image/jpeg");
    expect(has(r.bytes, FAKE_GPS_MARKER) || has(r.bytes, FAKE_CAMERA)).toBe(false);
    expect(r.bytes.subarray(-2).equals(Buffer.from([0xff, 0xd9]))).toBe(true);
    expect(r.bytes.equals(BASE_JPEG)).toBe(true);
  });

  it("PNG and WebP keep only image chunks: unknown/private chunks are dropped", () => {
    const png = stripImageMetadata(pngOfSize(4, 3, { type: "prVt", data: Buffer.from(FAKE_GPS_MARKER, "latin1") }), "image/png");
    expect(has(png.bytes, FAKE_GPS_MARKER) || has(png.bytes, "prVt")).toBe(false);
    const webp = stripImageMetadata(webpWithUnknownChunk(), "image/webp").bytes;
    expect(has(webp, FAKE_GPS_MARKER) || has(webp, "zzGP")).toBe(false);
    expect(webp.readUInt32LE(4)).toBe(webp.length - 8);
  });

  it("the picture size is read from the header of every image type", () => {
    expect(stripImageMetadata(BASE_JPEG, "image/jpeg")).toMatchObject({ width: 96, height: 64 });
    expect(stripImageMetadata(pngOfSize(60_000, 40_000), "image/png")).toMatchObject({ width: 60_000, height: 40_000 });
    expect(stripImageMetadata(webpWithMetadata(), "image/webp")).toMatchObject({ width: 1, height: 1 });
    expect(stripImageMetadata(Buffer.from("%PDF-1.4\n%%EOF", "latin1"), "application/pdf")).toMatchObject({ width: null, height: null });
    // A PNG without image data, or a JPEG without an end marker, is refused.
    const noIdat = Buffer.concat([pngOfSize(1, 1).subarray(0, 33), pngOfSize(1, 1).subarray(-12)]);
    expect(() => stripImageMetadata(noIdat, "image/png")).toThrow(MalformedImage);
    expect(() => stripImageMetadata(BASE_JPEG.subarray(0, BASE_JPEG.length - 2), "image/jpeg")).toThrow(MalformedImage);
  });

  it("EXIF dates: only real calendar dates are kept", () => {
    expect(exifDateToIso("2026:02:28 23:59:59")).toBe("2026-02-28T23:59:59");
    expect(exifDateToIso("2026:02:30 10:00:00")).toBeNull();
    expect(exifDateToIso("0000:00:00 00:00:00")).toBeNull();
    expect(exifDateToIso(null)).toBeNull();
  });
});

describe("recurring schedules", () => {
  const monthly = (day: number, startDate = "2026-04-01", endDate: string | null = null): Schedule => ({ frequency: "MONTHLY", dayOfMonth: day, weekday: null, startDate, endDate });
  it("monthly: the chosen day, or the last day of a shorter month", () => {
    expect(nextOccurrence(monthly(5), "2026-12-10")).toBe("2027-01-05");
    expect(nextOccurrence(monthly(10), "2026-12-10")).toBe("2026-12-10");
    expect(nextOccurrence(monthly(31), "2027-02-01")).toBe("2027-02-28");
    expect(nextOccurrence(monthly(31), "2028-02-01")).toBe("2028-02-29");
    expect(followingOccurrence(monthly(31), "2027-01-31")).toBe("2027-02-28");
    expect(followingOccurrence(monthly(31), "2027-02-28")).toBe("2027-03-31");
  });
  it("weekly, start and end dates", () => {
    const weekly: Schedule = { frequency: "WEEKLY", dayOfMonth: null, weekday: 1, startDate: "2026-12-01", endDate: "2026-12-21" };
    expect(nextOccurrence(weekly, "2026-11-01")).toBe("2026-12-07"); // Monday after the start
    expect(followingOccurrence(weekly, "2026-12-14")).toBe("2026-12-21");
    expect(followingOccurrence(weekly, "2026-12-21")).toBeNull();
    expect(nextOccurrence(monthly(1, "2027-01-01"), "2026-12-10")).toBe("2027-01-01");
    expect(nextOccurrence(monthly(15, "2026-04-01", "2026-12-14"), "2026-12-10")).toBeNull();
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("approval rule matching", () => {
  const v = { intent: "MONEY_OUT", totalAmount: "15000.00", categoryId: "c1", siteId: null, lines: [{ siteId: "s1" }, { siteId: null }] };
  const rule = (over: Record<string, unknown> = {}) => ({ intent: null, minAmount: null, categoryId: null, siteId: null, ...over });
  it("every set condition must hold; amounts compare as decimals (at or above)", () => {
    expect(ruleMatches(rule(), v)).toBe(true);
    expect(ruleMatches(rule({ minAmount: "15000.00" }), v)).toBe(true);
    expect(ruleMatches(rule({ minAmount: "15000.01" }), v)).toBe(false);
    expect(ruleMatches(rule({ minAmount: "9999.99" }), { ...v, totalAmount: "10000" })).toBe(true);
    expect(ruleMatches(rule({ intent: "MONEY_IN" }), v)).toBe(false);
    expect(ruleMatches(rule({ categoryId: "c1", siteId: "s1" }), v)).toBe(true);
    expect(ruleMatches(rule({ categoryId: "c1", siteId: "s2" }), v)).toBe(false);
  });
});
