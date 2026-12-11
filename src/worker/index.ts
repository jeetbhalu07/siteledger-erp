/**
 * Background worker: runs scheduled jobs from pg-boss. Connects as the restricted app role
 * (no DDL): the job schema and queues are created beforehand by `npm run jobs:setup`.
 */
import { PgBoss } from "pg-boss";
import { env } from "@/server/env";
import { logger } from "@/server/logger";
import { JOB_SCHEMA, QUEUES } from "@/server/jobs/queues";
import { runAuditVerify, runCleanup, runRecurringDrafts } from "@/server/jobs/handlers";

async function main() {
  const boss = new PgBoss({
    connectionString: env().DATABASE_URL,
    schema: JOB_SCHEMA,
    migrate: false,
    createSchema: false,
    max: 3,
    application_name: "siteledger-worker",
  });
  boss.on("error", (err) => logger.error({ err }, "job system error"));
  await boss.start();

  await boss.work(QUEUES.auditVerify, async () => {
    await runAuditVerify();
  });
  await boss.work(QUEUES.cleanup, async () => {
    await runCleanup();
  });
  await boss.work(QUEUES.recurringDrafts, async () => {
    await runRecurringDrafts();
  });
  logger.info("worker started");

  const stop = async (signal: string) => {
    logger.info({ signal }, "worker stopping");
    await boss.stop({ graceful: true, timeout: 20_000 });
    process.exit(0);
  };
  process.on("SIGTERM", () => void stop("SIGTERM"));
  process.on("SIGINT", () => void stop("SIGINT"));
}

main().catch((err) => {
  logger.fatal({ err }, "worker failed to start");
  process.exit(1);
});
