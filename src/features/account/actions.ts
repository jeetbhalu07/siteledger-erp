"use server";

import QRCode from "qrcode";
import { z } from "zod";
import { changePasswordSchema } from "./schemas";
import { defineAction } from "@/server/actions/define-action";
import { AppError } from "@/server/authz/errors";
import { recordAudit } from "@/server/audit/service";
import { hashPassword, verifyPassword } from "@/server/security/password";
import { decryptString, encryptString, sha256Hex } from "@/server/security/crypto";
import { hitRateLimit } from "@/server/security/rate-limit";
import { generateTotpSecret, otpauthUri, verifyTotp, base32Encode } from "@/server/security/totp";
import { normalizeRecoveryCode, totpSecretContext } from "@/server/auth/login-service";
import { totpCodeSchema } from "@/lib/validation";
import { routing } from "@/i18n/routing";
import { randomBytes } from "node:crypto";
import type { ActionContext } from "@/server/actions/define-action";

async function guardPasswordAttempts(userId: string) {
  const rl = await hitRateLimit(`pwcheck:${userId}`, 10, 15 * 60);
  if (!rl.allowed) throw new AppError("RATE_LIMITED");
}

function audit(ctx: ActionContext, action: string, entity: string, entityId: string | null, extra?: { before?: unknown; after?: unknown }) {
  return recordAudit(ctx.tx, {
    orgId: ctx.auth.orgId, actorUserId: ctx.auth.userId, action, entity, entityId,
    before: extra?.before, after: extra?.after,
    ip: ctx.info.ip, userAgent: ctx.info.userAgent, requestId: ctx.info.requestId,
  });
}

function generateRecoveryCodes(): string[] {
  return Array.from({ length: 10 }, () => {
    const raw = base32Encode(randomBytes(7)).toLowerCase().slice(0, 10);
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
}

export const changePasswordAction = defineAction(
  {
    schema: changePasswordSchema,
    allowDuringSetup: true,
  },
  async (input, ctx) => {
    await guardPasswordAttempts(ctx.auth.userId);
    const user = await ctx.tx.user.findUniqueOrThrow({ where: { id: ctx.auth.userId } });
    if (!(await verifyPassword(user.passwordHash, input.current))) {
      throw new AppError("VALIDATION", "password.wrongCurrent", { current: ["password.wrongCurrent"] });
    }
    if (await verifyPassword(user.passwordHash, input.next)) {
      throw new AppError("VALIDATION", "password.sameAsOld", { next: ["password.sameAsOld"] });
    }
    await ctx.tx.user.update({
      where: { id: user.id },
      data: { passwordHash: await hashPassword(input.next), passwordChangedAt: new Date(), mustChangePassword: false },
    });
    const revoked = await ctx.tx.session.updateMany({
      where: { userId: user.id, revokedAt: null, id: { not: ctx.auth.sessionId } },
      data: { revokedAt: new Date(), revokedReason: "password_change" },
    });
    await audit(ctx, "user.password.change", "user", user.id, { after: { otherSessionsRevoked: revoked.count } });
    return { revokedSessions: revoked.count };
  },
);

export const beginTotpSetupAction = defineAction({ schema: z.object({}), allowDuringSetup: true }, async (_input, ctx) => {
  const user = await ctx.tx.user.findUniqueOrThrow({ where: { id: ctx.auth.userId } });
  if (user.totpEnabledAt) throw new AppError("CONFLICT");
  const secret = generateTotpSecret();
  await ctx.tx.user.update({ where: { id: user.id }, data: { totpSecretEnc: encryptString(secret, totpSecretContext(user.id)) } });
  const uri = otpauthUri({ secret, account: user.email, issuer: "SiteLedger" });
  const svg = await QRCode.toString(uri, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
  return { secret, qrDataUrl: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}` };
});

export const confirmTotpSetupAction = defineAction(
  { schema: z.object({ code: totpCodeSchema }), allowDuringSetup: true },
  async (input, ctx) => {
    await guardPasswordAttempts(ctx.auth.userId);
    const user = await ctx.tx.user.findUniqueOrThrow({ where: { id: ctx.auth.userId } });
    if (user.totpEnabledAt || !user.totpSecretEnc) throw new AppError("CONFLICT");
    const step = verifyTotp(decryptString(user.totpSecretEnc, totpSecretContext(user.id)), input.code);
    if (step === null) throw new AppError("VALIDATION", "mfa.invalidCode", { code: ["mfa.invalidCode"] });
    const codes = generateRecoveryCodes();
    await ctx.tx.user.update({
      where: { id: user.id },
      data: { totpEnabledAt: new Date(), totpLastStep: step, recoveryCodeHashes: codes.map((c) => sha256Hex(normalizeRecoveryCode(c))) },
    });
    await ctx.tx.session.update({ where: { id: ctx.auth.sessionId }, data: { mfaVerified: true } });
    await audit(ctx, "user.mfa.enable", "user", user.id);
    return { recoveryCodes: codes };
  },
);

export const stepUpAction = defineAction(
  { schema: z.object({ password: z.string().min(1).max(256), code: z.string().trim().max(10).optional() }) },
  async (input, ctx) => {
    await guardPasswordAttempts(ctx.auth.userId);
    const user = await ctx.tx.user.findUniqueOrThrow({ where: { id: ctx.auth.userId } });
    if (!(await verifyPassword(user.passwordHash, input.password))) {
      throw new AppError("VALIDATION", "password.wrongCurrent", { password: ["password.wrongCurrent"] });
    }
    if (user.totpEnabledAt && user.totpSecretEnc) {
      const step = input.code
        ? verifyTotp(decryptString(user.totpSecretEnc, totpSecretContext(user.id)), input.code, { lastUsedStep: user.totpLastStep })
        : null;
      if (step === null) throw new AppError("VALIDATION", "mfa.invalidCode", { code: ["mfa.invalidCode"] });
      // Compare-and-set so a code cannot be spent twice by concurrent requests.
      const spent = await ctx.tx.user.updateMany({ where: { id: user.id, totpLastStep: user.totpLastStep }, data: { totpLastStep: step } });
      if (spent.count !== 1) throw new AppError("VALIDATION", "mfa.invalidCode", { code: ["mfa.invalidCode"] });
    }
    await ctx.tx.session.update({ where: { id: ctx.auth.sessionId }, data: { stepUpAt: new Date() } });
    await audit(ctx, "auth.stepup", "session", ctx.auth.sessionId);
    return { requiresCode: user.totpEnabledAt != null };
  },
);

export const disableTotpAction = defineAction({ schema: z.object({}), stepUp: true }, async (_input, ctx) => {
  const requiredByRole = await ctx.tx.membershipRole.count({ where: { membershipId: ctx.auth.membershipId, role: { requiresMfa: true } } });
  if (requiredByRole > 0) throw new AppError("FORBIDDEN", "mfa.requiredByRole");
  await ctx.tx.user.update({
    where: { id: ctx.auth.userId },
    data: { totpEnabledAt: null, totpSecretEnc: null, totpLastStep: null, recoveryCodeHashes: [] },
  });
  await audit(ctx, "user.mfa.disable", "user", ctx.auth.userId);
  return null;
});

export const regenerateRecoveryCodesAction = defineAction({ schema: z.object({}), stepUp: true }, async (_input, ctx) => {
  const user = await ctx.tx.user.findUniqueOrThrow({ where: { id: ctx.auth.userId } });
  if (!user.totpEnabledAt) throw new AppError("CONFLICT");
  const codes = generateRecoveryCodes();
  await ctx.tx.user.update({ where: { id: user.id }, data: { recoveryCodeHashes: codes.map((c) => sha256Hex(normalizeRecoveryCode(c))) } });
  await audit(ctx, "user.mfa.recovery_regenerate", "user", user.id);
  return { recoveryCodes: codes };
});

export const revokeSessionAction = defineAction(
  { schema: z.object({ sessionId: z.uuid().optional(), allOthers: z.boolean().optional() }) },
  async (input, ctx) => {
    const where = input.allOthers
      ? { userId: ctx.auth.userId, revokedAt: null, id: { not: ctx.auth.sessionId } }
      : { userId: ctx.auth.userId, revokedAt: null, id: input.sessionId ?? "" };
    const result = await ctx.tx.session.updateMany({ where, data: { revokedAt: new Date(), revokedReason: "user_revoked" } });
    await audit(ctx, "session.revoke", "session", input.sessionId ?? null, { after: { count: result.count, allOthers: !!input.allOthers } });
    return { count: result.count };
  },
);

export const setUiModeAction = defineAction({ schema: z.object({ mode: z.enum(["simple", "advanced"]) }) }, async (input, ctx) => {
  if (input.mode === "advanced" && !ctx.auth.permissions.has("ui.advanced")) throw new AppError("FORBIDDEN");
  await ctx.tx.userPreference.upsert({
    where: { userId_key: { userId: ctx.auth.userId, key: "uiMode" } },
    create: { userId: ctx.auth.userId, key: "uiMode", value: input.mode },
    update: { value: input.mode },
  });
  return null;
});

export const setLocaleAction = defineAction(
  { schema: z.object({ locale: z.enum(routing.locales) }), allowDuringSetup: true },
  async (input, ctx) => {
    await ctx.tx.user.update({ where: { id: ctx.auth.userId }, data: { locale: input.locale } });
    return null;
  },
);

export const switchOrganizationAction = defineAction({ schema: z.object({ orgId: z.uuid() }) }, async (input, ctx) => {
  // Membership of the target org is visible through app.user_id (RLS membership_select).
  const target = await ctx.tx.membership.findFirst({
    where: { userId: ctx.auth.userId, organizationId: input.orgId, isActive: true, organization: { status: "ACTIVE" } },
  });
  if (!target) throw new AppError("FORBIDDEN");
  await ctx.tx.session.update({ where: { id: ctx.auth.sessionId }, data: { activeOrgId: input.orgId, stepUpAt: null } });
  await ctx.tx.userPreference.upsert({
    where: { userId_key: { userId: ctx.auth.userId, key: "lastOrgId" } },
    create: { userId: ctx.auth.userId, key: "lastOrgId", value: input.orgId },
    update: { value: input.orgId },
  });
  await audit(ctx, "session.switch_org", "session", ctx.auth.sessionId, { after: { orgId: input.orgId } });
  return null;
});
