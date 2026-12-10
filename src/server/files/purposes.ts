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
} as const satisfies Record<string, { upload: Permission; read: Permission | null; scope?: "site"; types: readonly SniffedType[]; maxBytes: number }>;

/** Whether files of this purpose are limited to the site they are linked to. */
export function isSiteScoped(purpose: FilePurpose): boolean {
  return (FILE_PURPOSES[purpose] as { scope?: string }).scope === "site";
}

export type FilePurpose = keyof typeof FILE_PURPOSES;

export function isFilePurpose(v: string): v is FilePurpose {
  return Object.hasOwn(FILE_PURPOSES, v);
}

export const MAX_UPLOAD_BYTES = Math.max(...Object.values(FILE_PURPOSES).map((p) => p.maxBytes));
