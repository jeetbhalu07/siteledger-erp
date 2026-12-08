import "server-only";
import { z } from "zod";
import { withTenantTx, type Tx } from "../db";
import { getRequestContext, type RequestContext } from "../auth/session";
import { authorize, assertRecentAuth } from "../authz/authorize";
import type { Permission } from "../authz/permissions";
import { AppError, type AppErrorCode } from "../authz/errors";
import { getRequestInfo, type RequestInfo } from "../security/request-info";
import { logger } from "../logger";

export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: AppErrorCode; messageKey: string; fieldErrors?: Record<string, string[]> } };

export type ActionContext = RequestContext & { info: RequestInfo; tx: Tx };

type Options<S extends z.ZodType> = {
  schema: S;
  /** Required permission; omit only for self-service actions on the caller's own account. */
  permission?: Permission;
  /** Require a recent password (+2FA) confirmation. */
  stepUp?: boolean;
  /** Allow use while the user still must change password / enrol 2FA (account setup actions). */
  allowDuringSetup?: boolean;
};

function failure<T>(e: AppError): ActionResult<T> {
  return { ok: false, error: { code: e.code, messageKey: e.messageKey, fieldErrors: e.fieldErrors } };
}

/**
 * The only way to build a mutating server action:
 * session → Zod validation → permission → (step-up) → tenant transaction (RLS) → handler.
 * Handlers record audit entries inside the same transaction via `recordAudit(ctx.tx, …)`.
 */
export function defineAction<S extends z.ZodType, T>(
  options: Options<S>,
  handler: (input: z.infer<S>, ctx: ActionContext) => Promise<T>,
) {
  return async (rawInput: unknown): Promise<ActionResult<T>> => {
    try {
      const rc = await getRequestContext();
      if (!rc) throw new AppError("UNAUTHENTICATED");
      if (!options.allowDuringSetup) {
        if (rc.session.user.mustChangePassword) throw new AppError("PASSWORD_CHANGE_REQUIRED");
        if (rc.mfaSetupRequired) throw new AppError("MFA_SETUP_REQUIRED");
      }
      const parsed = options.schema.safeParse(rawInput);
      if (!parsed.success) {
        const fieldErrors: Record<string, string[]> = {};
        for (const issue of parsed.error.issues) {
          const key = issue.path.join(".") || "_";
          (fieldErrors[key] ??= []).push(issue.message);
        }
        throw new AppError("VALIDATION", "VALIDATION", fieldErrors);
      }
      if (options.permission) authorize(rc.auth, options.permission);
      if (options.stepUp) assertRecentAuth(rc.auth);
      const info = await getRequestInfo();
      const data = await withTenantTx({ orgId: rc.auth.orgId, userId: rc.auth.userId }, (tx) =>
        handler(parsed.data, { ...rc, info, tx }),
      );
      return { ok: true, data };
    } catch (e) {
      if (e instanceof AppError) return failure(e);
      logger.error({ err: e }, "action failed");
      return failure(new AppError("INTERNAL"));
    }
  };
}
