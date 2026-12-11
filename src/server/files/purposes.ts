import type { Permission } from "../authz/permissions";
import type { SniffedType } from "./sniff";

/**
 * Upload purposes. Each purpose fixes who may upload/read, which types and how large.
 * Modules add their purposes here (e.g. bill photos in Phase 2).
 */
export const FILE_PURPOSES = {
  "org-logo": {
    upload: "org.settings.manage",
    read: null, // any member of the organization
    types: ["image/png", "image/jpeg", "image/webp"],
    maxBytes: 2 * 1024 * 1024,
  },
  /** Site photos (Phase 2). Readable only by people with access to the site the photo is linked to. */
  "site-photo": {
    upload: "site.progress",
    read: "site.read",
    scope: "site",
    types: ["image/png", "image/jpeg", "image/webp"],
    maxBytes: 8 * 1024 * 1024,
  },
  /** Site documents: drawings, contract copies, permits (Phase 2). Same site scope. */
  "site-document": {
    upload: "site.manage",
    read: "site.read",
    scope: "site",
    types: ["image/png", "image/jpeg", "image/webp", "application/pdf"],
    maxBytes: 10 * 1024 * 1024,
  },
  /**
   * Bills and receipts of an entry (P2-M6). Photos arrive compressed by the browser (doc 10 §3); PDFs are kept as the
   * original document. Readable only by people who can see the entry (its site scope); every download is audited.
   */
  "entry-document": {
    upload: "voucher.create",
    read: "voucher.read",
    scope: "voucher",
    types: ["image/png", "image/jpeg", "image/webp", "application/pdf"],
    maxBytes: 10 * 1024 * 1024,
  },
  /**
   * Photos of a day-end cash count (P2-M8): counted notes, a signed slip. Readable only by people who can see that
   * cash account (its holder, or someone who sees every cash account); every download is audited.
   */
  "cash-count-document": {
    upload: "cash.close",
    read: "rojmel.read",
    scope: "cash",
    types: ["image/png", "image/jpeg", "image/webp", "application/pdf"],
    maxBytes: 10 * 1024 * 1024,
  },
} as const satisfies Record<string, { upload: Permission; read: Permission | null; scope?: "site" | "voucher" | "cash"; types: readonly SniffedType[]; maxBytes: number }>;

/** Most documents one entry can carry (a technical limit for the upload screen, not a business rule). */
export const MAX_ENTRY_DOCUMENTS = 20;

/**
 * Largest image accepted, read from the image header (a technical limit like `maxBytes`, not a business rule). It stops
 * small files that declare a huge picture ("decompression bombs") from freezing the browser of whoever opens them.
 * 50 megapixels covers full-resolution phone photos; uploads from the app are reduced to 2000 px anyway.
 */
export const IMAGE_LIMITS = { maxSide: 12_000, maxPixels: 50_000_000 } as const;

/** Browser-side photo compression targets (doc 10 §3: ≤ 2000 px on the long side, about ≤ 500 KB). */
export const PHOTO_COMPRESSION = { maxSide: 2000, targetBytes: 500 * 1024 } as const;

/** Whether files of this purpose are limited to the site they are linked to. */
export function isSiteScoped(purpose: FilePurpose): boolean {
  return (FILE_PURPOSES[purpose] as { scope?: string }).scope === "site";
}

/** Whether files of this purpose belong to an entry (readable by people who can see that entry). */
export function isVoucherScoped(purpose: FilePurpose): boolean {
  return (FILE_PURPOSES[purpose] as { scope?: string }).scope === "voucher";
}

/** Whether files of this purpose belong to a day-end cash count (readable by people who can see that cash account). */
export function isCashScoped(purpose: FilePurpose): boolean {
  return (FILE_PURPOSES[purpose] as { scope?: string }).scope === "cash";
}

export type FilePurpose = keyof typeof FILE_PURPOSES;

export function isFilePurpose(v: string): v is FilePurpose {
  return Object.hasOwn(FILE_PURPOSES, v);
}

export const MAX_UPLOAD_BYTES = Math.max(...Object.values(FILE_PURPOSES).map((p) => p.maxBytes));
