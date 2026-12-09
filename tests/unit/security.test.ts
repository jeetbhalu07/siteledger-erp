import { describe, expect, it, beforeAll } from "vitest";
import { base32Decode, base32Encode, hotp, totp, verifyTotp, totpStep } from "@/server/security/totp";

beforeAll(() => {
  process.env.ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  process.env.APP_URL = "http://localhost:3000";
  process.env.DATABASE_URL = "postgresql://unused@localhost/siteledger_unit_unused";
  process.env.AUTH_SECRET = "x".repeat(40);
});

describe("TOTP (RFC 4226 / RFC 6238)", () => {
  const rfcSecret = Buffer.from("12345678901234567890");

  it("matches the RFC 4226 HOTP test values", () => {
    const expected = ["755224", "287082", "359152", "969429", "338314", "254676", "287922", "162583", "399871", "520489"];
    expected.forEach((code, i) => expect(hotp(rfcSecret, BigInt(i))).toBe(code));
  });

  it("matches RFC 6238 SHA-1 vectors (last 6 digits)", () => {
    const secret = base32Encode(rfcSecret);
    expect(totp(secret, 59_000)).toBe("287082");
    expect(totp(secret, 1_111_111_109_000)).toBe("081804");
    expect(totp(secret, 1_234_567_890_000)).toBe("005924");
    expect(totp(secret, 2_000_000_000_000)).toBe("279037");
  });

  it("round-trips base32", () => {
    expect(base32Decode(base32Encode(rfcSecret)).equals(rfcSecret)).toBe(true);
  });

  it("accepts ±1 step, rejects replays and malformed codes", () => {
    const secret = base32Encode(rfcSecret);
    const t = 1_234_567_890_000;
    const code = totp(secret, t);
    const step = verifyTotp(secret, code, { timeMs: t });
    expect(step).toBe(totpStep(t));
    expect(verifyTotp(secret, code, { timeMs: t + 30_000 })).toBe(totpStep(t));
    expect(verifyTotp(secret, code, { timeMs: t + 90_000 })).toBeNull();
    expect(verifyTotp(secret, code, { timeMs: t, lastUsedStep: step })).toBeNull();
    expect(verifyTotp(secret, "12345", { timeMs: t })).toBeNull();
    expect(verifyTotp(secret, "abcdef", { timeMs: t })).toBeNull();
  });
});

describe("encryption", async () => {
  const { encryptBytes, decryptBytes, encryptString, decryptString, safeEqual, sha256Hex } = await import("@/server/security/crypto");

  it("round-trips and binds ciphertext to its context", () => {
    const blob = encryptBytes(Buffer.from("secret"), "file:1");
    expect(decryptBytes(blob, "file:1").toString()).toBe("secret");
    expect(() => decryptBytes(blob, "file:2")).toThrow();
    const s = encryptString("totp-secret", "user:1");
    expect(s.startsWith("v1.")).toBe(true);
    expect(decryptString(s, "user:1")).toBe("totp-secret");
  });

  it("detects tampering and uses fresh IVs", () => {
    const a = encryptBytes(Buffer.from("same"), "c");
    const b = encryptBytes(Buffer.from("same"), "c");
    expect(a.equals(b)).toBe(false);
    a[a.length - 1] = a[a.length - 1]! ^ 1;
    expect(() => decryptBytes(a, "c")).toThrow();
  });

  it("compares in constant time and hashes", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});

describe("passwords", async () => {
  const { hashPassword, verifyPassword } = await import("@/server/security/password");
  it("hashes with Argon2id and verifies", async () => {
    const h = await hashPassword("correct horse battery");
    expect(h.startsWith("$argon2id$")).toBe(true);
    expect(await verifyPassword(h, "correct horse battery")).toBe(true);
    expect(await verifyPassword(h, "wrong")).toBe(false);
    expect(await verifyPassword(null, "anything")).toBe(false);
  });
});
