import { z } from "zod";
import { emailSchema, indianMobileSchema } from "@/lib/validation";

export const createUserSchema = z.object({
  name: z.string().trim().min(2, { message: "errors.required" }).max(120),
  email: emailSchema,
  phone: z.union([indianMobileSchema, z.literal("")]).optional(),
  roleKeys: z.array(z.string().min(1).max(60)).min(1, { message: "users.chooseRoles" }).max(10),
  allSites: z.boolean(),
});
export type CreateUserInput = z.infer<typeof createUserSchema>;

export const updateMembershipSchema = z.object({
  membershipId: z.uuid(),
  roleKeys: z.array(z.string().min(1).max(60)).min(1, { message: "users.chooseRoles" }).max(10),
  allSites: z.boolean(),
});
