import { z } from "zod";

export const updateOrganizationSchema = z.object({
  name: z.string().trim().min(2, "errors.required").max(120),
  nameGu: z.string().trim().max(120).optional().transform((v) => (v ? v : null)),
  defaultLocale: z.enum(["en", "gu"]),
});
export type UpdateOrganizationInput = z.input<typeof updateOrganizationSchema>;

export const setLogoSchema = z.object({ attachmentId: z.uuid().nullable() });
