import { z } from "zod";

export const linkDocumentsSchema = z.object({ voucherId: z.uuid(), attachmentIds: z.array(z.uuid()).min(1).max(20) });
export const removeDocumentSchema = z.object({ voucherId: z.uuid(), attachmentId: z.uuid(), reason: z.string().trim().min(3, "errors.required").max(300) });
