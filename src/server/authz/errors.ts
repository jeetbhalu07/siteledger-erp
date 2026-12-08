export type AppErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "STEP_UP_REQUIRED"
  | "MFA_SETUP_REQUIRED"
  | "PASSWORD_CHANGE_REQUIRED"
  | "INTERNAL";

/** Expected, user-presentable failures. `messageKey` is an i18n key under `errors`. */
export class AppError extends Error {
  constructor(
    public readonly code: AppErrorCode,
    public readonly messageKey: string = code,
    public readonly fieldErrors?: Record<string, string[]>,
  ) {
    super(messageKey);
    this.name = "AppError";
  }
}
