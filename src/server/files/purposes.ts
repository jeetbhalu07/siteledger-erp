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
} as const satisfies Record<string, { upload: Permission; read: Permission | null; types: readonly SniffedType[]; maxBytes: number }>;

export type FilePurpose = keyof typeof FILE_PURPOSES;

export function isFilePurpose(v: string): v is FilePurpose {
  return Object.hasOwn(FILE_PURPOSES, v);
}

export const MAX_UPLOAD_BYTES = Math.max(...Object.values(FILE_PURPOSES).map((p) => p.maxBytes));
