import { z } from "zod";
import { passwordSchema } from "@/lib/validation";

export const changePasswordSchema = z
  .object({ current: z.string().min(1, "errors.required").max(256), next: passwordSchema, confirm: z.string() })
  .refine((v) => v.next === v.confirm, { message: "password.mismatch", path: ["confirm"] });
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
