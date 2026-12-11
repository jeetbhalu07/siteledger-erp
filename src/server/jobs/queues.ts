/** Background job catalogue. Queues are created by `npm run jobs:setup` (owner role). */
export const QUEUES = {
  auditVerify: "audit-verify",
  cleanup: "cleanup",
  recurringDrafts: "recurring-drafts",
} as const;

/** Schedules use the organization timezone of the deployment (IST). */
export const SCHEDULES: { queue: string; cron: string }[] = [
  { queue: QUEUES.auditVerify, cron: "30 2 * * *" },
  { queue: QUEUES.cleanup, cron: "0 3 * * *" },
  // Recurring templates become drafts early in the morning (IST); a missed run catches up on the next one.
  { queue: QUEUES.recurringDrafts, cron: "15 5 * * *" },
];

export const JOB_TZ = "Asia/Kolkata";
export const JOB_SCHEMA = "pgboss";
