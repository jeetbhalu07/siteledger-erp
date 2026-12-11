import { createHash } from "node:crypto";

/** Package 5 (ADR-0041): what a resend under the same submission id must match. Pure, so it can be unit-tested. */

/** Canonical JSON (sorted keys) so the same entry always gives the same fingerprint. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

/** What a repeat must match: kind, payload and the set of photos. */
export function submissionFingerprint(input: { intent: string; payload: Record<string, unknown>; attachmentIds: string[] }): string {
  const body = canonical({ intent: input.intent, payload: input.payload, attachments: [...new Set(input.attachmentIds)].sort() });
  return createHash("sha256").update(body).digest("hex");
}

