"use server";

import { revalidatePath } from "next/cache";
import { defineAction, type ActionContext } from "@/server/actions/define-action";
import { istDateString } from "@/lib/dates";
import type { Actor } from "@/modules/ledger/service";
import { createFiscalYear } from "@/modules/ledger/service";
import {
  activateAccounting, confirmOwner, getLatestPolicy, saveOwner, saveProfile, setLegalStructure, setOwnerActive, setPolicy,
} from "@/modules/setup/service";
import { provisionChart } from "@/modules/coa/service";
import { CHART_TEMPLATES, TEMPLATE_VERSION } from "@/modules/coa/templates";
import { createMoneyAccount } from "@/modules/cashbank/service";
import { registerSource } from "@/modules/imports/service";
import { AppError } from "@/server/authz/errors";
import {
  chartApprovalSchema, emptySchema, fyCreateSchema, fyMonthSchema, gstSchema, moneyAccountSchema, ownerActiveSchema, ownerIdSchema,
  ownerSchema, profileSchema, provisionSchema, sourceSchema, structureSchema,
} from "./schemas";

/** Business setup actions. Every one runs through defineAction (session → Zod → permission → RLS tx) and audits in the service. */

const actor = (ctx: ActionContext): Actor => ({ orgId: ctx.auth.orgId, userId: ctx.auth.userId, ip: ctx.info.ip, userAgent: ctx.info.userAgent, requestId: ctx.info.requestId });
const today = () => istDateString(new Date());
const done = () => revalidatePath("/", "layout");

export const saveBusinessProfileAction = defineAction({ schema: profileSchema, permission: "business.setup" }, async (input, ctx) => {
  await saveProfile(ctx.tx, actor(ctx), input);
  done();
  return { ok: true };
});

export const setLegalStructureAction = defineAction({ schema: structureSchema, permission: "business.setup" }, async ({ legalStructure }, ctx) => {
  await setLegalStructure(ctx.tx, actor(ctx), legalStructure);
  done();
  return { legalStructure };
});

export const saveStakeholderAction = defineAction({ schema: ownerSchema, permission: "business.setup" }, async (input, ctx) => {
  const row = await saveOwner(ctx.tx, actor(ctx), input);
  done();
  return { id: row.id };
});

export const confirmStakeholderAction = defineAction({ schema: ownerIdSchema, permission: "business.setup" }, async ({ id }, ctx) => {
  await confirmOwner(ctx.tx, actor(ctx), id);
  done();
  return { id };
});

export const setStakeholderActiveAction = defineAction({ schema: ownerActiveSchema, permission: "business.setup" }, async ({ id, active }, ctx) => {
  await setOwnerActive(ctx.tx, actor(ctx), id, active);
  done();
  return { id };
});

export const setGstStatusAction = defineAction({ schema: gstSchema, permission: "accounting.policy.manage" }, async (input, ctx) => {
  const value = input.status === "REGULAR" || input.status === "COMPOSITION" ? { status: input.status, gstin: input.gstin, stateCode: input.gstin.slice(0, 2) } : { status: input.status };
  await setPolicy(ctx.tx, actor(ctx), "tax.gst.registration", value, today(), "setup wizard");
  done();
  return { status: input.status };
});

export const setFyStartMonthAction = defineAction({ schema: fyMonthSchema, permission: "period.manage" }, async ({ month }, ctx) => {
  await setPolicy(ctx.tx, actor(ctx), "fy.startMonth", month, today(), "setup wizard");
  done();
  return { month };
});

export const createFiscalYearAction = defineAction({ schema: fyCreateSchema, permission: "period.manage" }, async ({ startYear }, ctx) => {
  const month = await getLatestPolicy(ctx.tx, ctx.auth.orgId, "fy.startMonth");
  if (!month) throw new AppError("CONFLICT", "setup_issue_fy_month");
  const fy = await createFiscalYear(ctx.tx, actor(ctx), { startYear, startMonth: month.value });
  done();
  return { id: fy.id };
});

export const createMoneyAccountAction = defineAction({ schema: moneyAccountSchema, permission: "cashbank.manage" }, async (input, ctx) => {
  const row = input.kind === "CASH"
    ? await createMoneyAccount(ctx.tx, actor(ctx), { kind: "CASH", name: input.name, nameGu: input.nameGu })
    : await createMoneyAccount(ctx.tx, actor(ctx), { kind: "BANK", name: input.name, nameGu: input.nameGu, bankName: input.bankName!, branch: input.branch, bankKind: input.bankKind, accountLast4: input.accountLast4, ifsc: input.ifsc });
  done();
  return { id: row.id };
});

export const provisionChartAction = defineAction({ schema: provisionSchema, permission: "coa.manage" }, async ({ includeOptional }, ctx) => {
  const r = await provisionChart(ctx.tx, actor(ctx), { includeOptional });
  done();
  return { created: r.created.length };
});

/** Records the CA's approval of the provisioned draft chart (gate G1). Sensitive: needs step-up. */
export const recordChartApprovalAction = defineAction({ schema: chartApprovalSchema, permission: "accounting.policy.manage", stepUp: true }, async (input, ctx) => {
  const provisioned = await ctx.tx.policySetting.findFirst({ where: { organizationId: ctx.auth.orgId, key: "coa.provisioned" } });
  if (!provisioned) throw new AppError("CONFLICT", "setup_coa_not_provisioned");
  const p = provisioned.value as { templateKey: keyof typeof CHART_TEMPLATES; templateVersion: string };
  await setPolicy(ctx.tx, actor(ctx), "coa.templateApproval", { templateKey: p.templateKey, templateVersion: p.templateVersion ?? TEMPLATE_VERSION, ...input }, today(), "CA approval recorded");
  done();
  return { ok: true };
});

export const registerSourceAction = defineAction({ schema: sourceSchema, permission: "import.run" }, async (input, ctx) => {
  const row = await registerSource(ctx.tx, actor(ctx), input);
  done();
  return { id: row.id };
});

/** Switches accounting on. Irreversible locks: needs step-up; the service re-checks every step. */
export const activateAccountingAction = defineAction({ schema: emptySchema, permission: "accounting.policy.manage", stepUp: true }, async (_input, ctx) => {
  const r = await activateAccounting(ctx.tx, actor(ctx));
  done();
  return r;
});
