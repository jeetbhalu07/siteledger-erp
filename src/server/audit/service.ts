import "server-only";
import type { Tx } from "../db";
import { db } from "../db";

export type AuditEvent = {
  orgId: string | null;
  actorUserId: string | null;
  action: string; // e.g. "user.create", "auth.login.failed"
  entity: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  ip?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
};

const SECRET_KEYS = new Set(["passwordHash", "password", "totpSecretEnc", "recoveryCodeHashes", "tokenHash"]);

/** Removes secrets before anything reaches the audit log. */
export function sanitizeForAudit(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(sanitizeForAudit);
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEYS.has(k)) continue;
      out[k] = sanitizeForAudit(v);
    }
    return out;
  }
  return value;
}

/**
 * Appends an audit record through the SQL function `audit_append`, which computes the
 * per-organization hash chain. Call it inside the same transaction as the change it records.
 */
export async function recordAudit(tx: Tx | typeof db, e: AuditEvent): Promise<void> {
  const before = e.before === undefined ? null : JSON.stringify(sanitizeForAudit(e.before));
  const after = e.after === undefined ? null : JSON.stringify(sanitizeForAudit(e.after));
  await tx.$queryRaw`SELECT audit_append(
    ${e.orgId}::uuid, ${e.actorUserId}::uuid, ${e.action}, ${e.entity}, ${e.entityId ?? null},
    ${before}::jsonb, ${after}::jsonb, ${e.ip ?? null}, ${e.userAgent ?? null}, ${e.requestId ?? null})`;
}

export type ChainVerification = { chainKey: string; checked: number; brokenSeq: number | null };

export async function verifyAuditChain(tx: Tx | typeof db, chainKey: string): Promise<ChainVerification> {
  const rows = await tx.$queryRaw<{ checked: bigint; broken_seq: bigint | null }[]>`
    SELECT checked, broken_seq FROM audit_verify(${chainKey})`;
  const r = rows[0];
  return { chainKey, checked: Number(r?.checked ?? 0), brokenSeq: r?.broken_seq == null ? null : Number(r.broken_seq) };
}

export async function verifyAllAuditChains(): Promise<ChainVerification[]> {
  const keys = await db.$queryRaw<{ k: string }[]>`SELECT audit_chain_keys() AS k`;
  const results: ChainVerification[] = [];
  for (const { k } of keys) results.push(await verifyAuditChain(db, k));
  return results;
}
