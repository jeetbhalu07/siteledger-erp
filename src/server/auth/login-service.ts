import "server-only";
import { db, withTenantTx } from "../db";
import { env } from "../env";
import { recordAudit } from "../audit/service";
import { hashPassword, verifyPassword } from "../security/password";
import { decryptString, randomToken, sha256Hex } from "../security/crypto";
import { hitRateLimit } from "../security/rate-limit";
import { verifyTotp } from "../security/totp";
import type { RequestInfo } from "../security/request-info";

export const CHALLENGE_TTL_MS = 5 * 60_000;
const CHALLENGE_MAX_ATTEMPTS = 5;

export type StartLoginResult =
  | { ok: true; challengeToken: string; mfaRequired: boolean }
  | { ok: false; reason: "INVALID_CREDENTIALS" | "LOCKED" | "RATE_LIMITED" | "NO_ORGANIZATION"; retryAfterSeconds?: number };

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function totpSecretContext(userId: string) {
  return `totp:${userId}`;
}

async function auditPlatform(action: string, userId: string | null, info: RequestInfo, after?: unknown) {
  await recordAudit(db, {
    orgId: null, actorUserId: userId, action, entity: "user", entityId: userId,
    after, ip: info.ip, userAgent: info.userAgent, requestId: info.requestId,
  });
}

/** Step 1: verify the password, enforce rate limits and lockout, issue a short-lived challenge. */
export async function startLogin(input: { email: string; password: string }, info: RequestInfo, now = new Date()): Promise<StartLoginResult> {
  const email = normalizeEmail(input.email);
  const e = env();

  const byEmail = await hitRateLimit(`login:email:${sha256Hex(email)}`, 10, 15 * 60, now);
  const byIp = info.ip ? await hitRateLimit(`login:ip:${info.ip}`, 30, 5 * 60, now) : { allowed: true, retryAfterSeconds: 0 };
  if (!byEmail.allowed || !byIp.allowed) {
    await auditPlatform("auth.login.rate_limited", null, info, { emailHash: sha256Hex(email) });
    return { ok: false, reason: "RATE_LIMITED", retryAfterSeconds: Math.max(byEmail.retryAfterSeconds, byIp.retryAfterSeconds) };
  }

  const user = await db.user.findUnique({ where: { email } });
  if (!user || !user.isActive) {
    await verifyPassword(null, input.password);
    await auditPlatform("auth.login.failed", user?.id ?? null, info, { reason: user ? "inactive" : "unknown_email", emailHash: sha256Hex(email) });
    return { ok: false, reason: "INVALID_CREDENTIALS" };
  }

  if (user.lockedUntil && user.lockedUntil > now) {
    await auditPlatform("auth.login.locked", user.id, info);
    return { ok: false, reason: "LOCKED", retryAfterSeconds: Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 1000) };
  }

  if (!(await verifyPassword(user.passwordHash, input.password))) {
    const failures = user.failedLoginCount + 1;
    const lock = failures >= e.LOGIN_MAX_FAILURES;
    await db.user.update({
      where: { id: user.id },
      data: lock
        ? { failedLoginCount: 0, lockedUntil: new Date(now.getTime() + e.LOGIN_LOCK_MINUTES * 60_000) }
        : { failedLoginCount: failures },
    });
    await auditPlatform(lock ? "auth.account.locked" : "auth.login.failed", user.id, info, { reason: "bad_password", failures });
    return lock
      ? { ok: false, reason: "LOCKED", retryAfterSeconds: e.LOGIN_LOCK_MINUTES * 60 }
      : { ok: false, reason: "INVALID_CREDENTIALS" };
  }

  const activeMemberships = await withTenantTx({ orgId: null, userId: user.id }, (tx) =>
    tx.membership.count({ where: { userId: user.id, isActive: true, organization: { status: "ACTIVE" } } }),
  );
  if (activeMemberships === 0) {
    await auditPlatform("auth.login.failed", user.id, info, { reason: "no_organization" });
    return { ok: false, reason: "NO_ORGANIZATION" };
  }

  const token = randomToken();
  const mfaRequired = user.totpEnabledAt != null;
  await db.$transaction([
    db.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null } }),
    db.loginChallenge.create({
      data: { userId: user.id, tokenHash: sha256Hex(token), mfaRequired, expiresAt: new Date(now.getTime() + CHALLENGE_TTL_MS), ip: info.ip },
    }),
  ]);
  return { ok: true, challengeToken: token, mfaRequired };
}

export type CompleteLoginResult =
  | { ok: true; userId: string; sessionId: string; orgId: string }
  | { ok: false; reason: "INVALID_CHALLENGE" | "INVALID_CODE" };

/** Step 2: redeem the challenge (with a TOTP or recovery code when 2FA is on) and open a session. */
export async function completeLogin(
  input: { challengeToken: string; code?: string | null; recoveryCode?: string | null },
  info: RequestInfo,
  now = new Date(),
): Promise<CompleteLoginResult> {
  const challenge = await db.loginChallenge.findUnique({ where: { tokenHash: sha256Hex(input.challengeToken) }, include: { user: true } });
  if (!challenge || challenge.consumedAt || challenge.expiresAt <= now || challenge.attempts >= CHALLENGE_MAX_ATTEMPTS || !challenge.user.isActive) {
    return { ok: false, reason: "INVALID_CHALLENGE" };
  }
  const user = challenge.user;
  let totpStep: bigint | null = null;
  let remainingRecovery: string[] | null = null;

  if (challenge.mfaRequired) {
    let passed = false;
    if (input.code && user.totpSecretEnc) {
      const secret = decryptString(user.totpSecretEnc, totpSecretContext(user.id));
      totpStep = verifyTotp(secret, input.code.trim(), { timeMs: now.getTime(), lastUsedStep: user.totpLastStep });
      passed = totpStep !== null;
    } else if (input.recoveryCode) {
      const h = sha256Hex(normalizeRecoveryCode(input.recoveryCode));
      if (user.recoveryCodeHashes.includes(h)) {
        remainingRecovery = user.recoveryCodeHashes.filter((x) => x !== h);
        passed = true;
      }
    }
    if (!passed) {
      await db.loginChallenge.update({ where: { id: challenge.id }, data: { attempts: { increment: 1 } } });
      await auditPlatform("auth.mfa.failed", user.id, info);
      return { ok: false, reason: "INVALID_CODE" };
    }
  }

  // Choose the organization: the last one used, else the oldest active membership.
  const memberships = await withTenantTx({ orgId: null, userId: user.id }, (tx) =>
    tx.membership.findMany({
      where: { userId: user.id, isActive: true, organization: { status: "ACTIVE" } },
      orderBy: { createdAt: "asc" },
      select: { organizationId: true },
    }),
  );
  if (memberships.length === 0) return { ok: false, reason: "INVALID_CHALLENGE" };
  const lastOrg = await db.userPreference.findUnique({ where: { userId_key: { userId: user.id, key: "lastOrgId" } } });
  const orgId = memberships.find((m) => m.organizationId === lastOrg?.value)?.organizationId ?? memberships[0]!.organizationId;

  // Compare-and-set: a TOTP step or recovery code can be spent once, even by concurrent sign-ins.
  if (totpStep !== null || remainingRecovery) {
    const spent = await db.user.updateMany({
      where: { id: user.id, totpLastStep: user.totpLastStep, recoveryCodeHashes: { equals: user.recoveryCodeHashes } },
      data: {
        ...(totpStep !== null ? { totpLastStep: totpStep } : {}),
        ...(remainingRecovery ? { recoveryCodeHashes: remainingRecovery } : {}),
      },
    });
    if (spent.count !== 1) {
      await auditPlatform("auth.mfa.failed", user.id, info, { reason: "code_already_used" });
      return { ok: false, reason: "INVALID_CODE" };
    }
  }

  const claimed = await db.loginChallenge.updateMany({ where: { id: challenge.id, consumedAt: null }, data: { consumedAt: now } });
  if (claimed.count !== 1) return { ok: false, reason: "INVALID_CHALLENGE" };

  const session = await withTenantTx({ orgId, userId: user.id }, async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: { lastLoginAt: now },
    });
    const s = await tx.session.create({
      data: {
        userId: user.id, activeOrgId: orgId, mfaVerified: challenge.mfaRequired,
        expiresAt: new Date(now.getTime() + env().SESSION_ABSOLUTE_HOURS * 3_600_000),
        ip: info.ip, userAgent: info.userAgent,
      },
    });
    await recordAudit(tx, {
      orgId, actorUserId: user.id, action: "auth.login.success", entity: "session", entityId: s.id,
      after: { mfa: challenge.mfaRequired, recoveryCodeUsed: remainingRecovery !== null },
      ip: info.ip, userAgent: info.userAgent, requestId: info.requestId,
    });
    return s;
  });
  return { ok: true, userId: user.id, sessionId: session.id, orgId };
}

/** Hash helper re-exported for the seed and user administration. */
export { hashPassword };

export function normalizeRecoveryCode(code: string): string {
  return code.toLowerCase().replace(/[^a-z0-9]/gu, "");
}
