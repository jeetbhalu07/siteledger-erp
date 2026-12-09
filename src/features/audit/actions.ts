"use server";

import { z } from "zod";
import { defineAction } from "@/server/actions/define-action";
import { verifyAuditChain } from "@/server/audit/service";

export const verifyAuditChainAction = defineAction(
  { schema: z.object({}), permission: "audit.read" },
  async (_input, { tx, auth }) => {
    const r = await verifyAuditChain(tx, auth.orgId);
    return { checked: r.checked, brokenSeq: r.brokenSeq };
  },
);
