"use server";

import { AuthError } from "next-auth";
import { z } from "zod";
import { signIn, signOut } from "@/server/auth/auth";
import { startLogin } from "@/server/auth/login-service";
import { getCurrentSession } from "@/server/auth/session";
import { db, withTenantTx } from "@/server/db";
import { recordAudit } from "@/server/audit/service";
import { getRequestInfo } from "@/server/security/request-info";
import { routing, type Locale } from "@/i18n/routing";

const localeSchema = z.enum(routing.locales);

export type LoginStepResult =
  | { status: "mfa"; challengeToken: string }
  | { status: "error"; reason: string; retryAfterMinutes?: number };

async function finishSignIn(payload: Record<string, string>, locale: Locale): Promise<LoginStepResult> {
  try {
    await signIn("credentials", { ...payload, redirectTo: `/${locale}` });
    return { status: "error", reason: "INVALID_CHALLENGE" }; // signIn redirects on success
  } catch (e) {
    if (e instanceof AuthError) {
      const code = (e as AuthError & { code?: string }).code;
      return { status: "error", reason: code === "invalid_code" ? "INVALID_CODE" : "INVALID_CHALLENGE" };
    }
    throw e; // NEXT_REDIRECT on success
  }
}

const startSchema = z.object({
  email: z.string().trim().min(3).max(254),
  password: z.string().min(1).max(256),
  locale: localeSchema,
});

/** Step 1: password. Signs in directly when the account has no 2FA. */
export async function startLoginAction(raw: unknown): Promise<LoginStepResult> {
  const parsed = startSchema.safeParse(raw);
  if (!parsed.success) return { status: "error", reason: "INVALID_CREDENTIALS" };
  const result = await startLogin(parsed.data, await getRequestInfo());
  if (!result.ok) {
    return {
      status: "error",
      reason: result.reason,
      retryAfterMinutes: result.retryAfterSeconds ? Math.max(1, Math.ceil(result.retryAfterSeconds / 60)) : undefined,
    };
  }
  if (result.mfaRequired) return { status: "mfa", challengeToken: result.challengeToken };
  return finishSignIn({ challengeToken: result.challengeToken }, parsed.data.locale);
}

const verifySchema = z.object({
  challengeToken: z.string().min(20).max(200),
  code: z.string().trim().max(10).optional(),
  recoveryCode: z.string().trim().max(20).optional(),
  locale: localeSchema,
});

/** Step 2: authenticator or recovery code. */
export async function verifyLoginAction(raw: unknown): Promise<LoginStepResult> {
  const parsed = verifySchema.safeParse(raw);
  if (!parsed.success) return { status: "error", reason: "INVALID_CODE" };
  const { locale, ...payload } = parsed.data;
  const clean = Object.fromEntries(Object.entries(payload).filter(([, v]) => v)) as Record<string, string>;
  return finishSignIn(clean, locale);
}

export async function signOutAction(rawLocale: unknown): Promise<void> {
  const locale = localeSchema.catch(routing.defaultLocale).parse(rawLocale);
  const session = await getCurrentSession();
  if (session) {
    const info = await getRequestInfo();
    await db.session.update({ where: { id: session.sessionId }, data: { revokedAt: new Date(), revokedReason: "sign_out" } });
    await withTenantTx({ orgId: session.activeOrgId, userId: session.user.id }, (tx) =>
      recordAudit(tx, {
        orgId: session.activeOrgId, actorUserId: session.user.id, action: "auth.logout", entity: "session",
        entityId: session.sessionId, ip: info.ip, userAgent: info.userAgent, requestId: info.requestId,
      }),
    );
  }
  await signOut({ redirectTo: `/${locale}/login` });
}
