import "server-only";
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "../env";

/**
 * AES-256-GCM encryption for secrets at rest (TOTP secrets) and stored files.
 * Format for strings: "v1.<iv>.<tag>.<ciphertext>" (base64url parts).
 * Files use a per-file key derived with HKDF from the master key and the file's id.
 */

const VERSION = "v1";

function masterKey(): Buffer {
  return Buffer.from(env().ENCRYPTION_KEY, "base64");
}

function deriveKey(context: string): Buffer {
  return Buffer.from(hkdfSync("sha256", masterKey(), Buffer.alloc(0), `siteledger:${context}`, 32));
}

export function encryptBytes(plain: Buffer, context: string): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(context), iv);
  const ct = Buffer.concat([cipher.update(plain), cipher.final()]);
  // layout: [1 byte version=1][12 iv][16 tag][ciphertext]
  return Buffer.concat([Buffer.from([1]), iv, cipher.getAuthTag(), ct]);
}

export function decryptBytes(blob: Buffer, context: string): Buffer {
  if (blob.length < 29 || blob[0] !== 1) throw new Error("Unsupported ciphertext format");
  const iv = blob.subarray(1, 13);
  const tag = blob.subarray(13, 29);
  const decipher = createDecipheriv("aes-256-gcm", deriveKey(context), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(blob.subarray(29)), decipher.final()]);
}

export function encryptString(plain: string, context: string): string {
  const blob = encryptBytes(Buffer.from(plain, "utf8"), context);
  return `${VERSION}.${blob.toString("base64url")}`;
}

export function decryptString(value: string, context: string): string {
  const [version, payload] = value.split(".");
  if (version !== VERSION || !payload) throw new Error("Unsupported secret format");
  return decryptBytes(Buffer.from(payload, "base64url"), context).toString("utf8");
}

export function sha256Hex(data: Buffer | string): string {
  return createHash("sha256").update(data).digest("hex");
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}
