import { z } from "zod";

/** Shared (client + server) validation. Messages are i18n keys resolved by the form. */
export const emailSchema = z.string().trim().toLowerCase().pipe(z.email({ message: "errors.invalidEmail" }));

export const passwordSchema = z
  .string()
  .min(10, { message: "password.tooShort" })
  .max(128, { message: "password.tooLong" })
  .refine((p) => new Set(p).size >= 4, { message: "password.tooSimple" });

export const indianMobileSchema = z
  .string()
  .trim()
  .regex(/^(\+91)?[6-9]\d{9}$/u, { message: "errors.invalidPhone" })
  .transform((v) => v.slice(-10)); // stored as the 10-digit national number

export const totpCodeSchema = z.string().trim().regex(/^\d{6}$/u, { message: "mfa.invalidCode" });
