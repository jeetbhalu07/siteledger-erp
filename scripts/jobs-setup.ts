/**
 * Creates/migrates the pg-boss schema, queues and schedules as the database OWNER role, then
 * grants the restricted app role only what it needs to run jobs (DML, no DDL).
 * Idempotent: run after every deploy (`npm run jobs:setup`).
 */
import "dotenv/config";
import { PgBoss } from "pg-boss";
import pg from "pg";
import { JOB_SCHEMA, JOB_TZ, QUEUES, SCHEDULES } from "../src/server/jobs/queues";

const ownerUrl = process.env.MIGRATION_DATABASE_URL;
const appUrl = process.env.DATABASE_URL;
if (!ownerUrl || !appUrl) throw new Error("MIGRATION_DATABASE_URL and DATABASE_URL are required");
const appRole = new URL(appUrl).username;

async function main() {
  const boss = new PgBoss({ connectionString: ownerUrl, schema: JOB_SCHEMA, supervise: false, schedule: false, max: 2 });
  await boss.start();
  for (const name of Object.values(QUEUES)) {
    if (!(await boss.getQueue(name))) await boss.createQueue(name, { retryLimit: 2, expireInSeconds: 30 * 60 });
  }
  for (const s of SCHEDULES) await boss.schedule(s.queue, s.cron, null, { tz: JOB_TZ });
  await boss.stop({ graceful: false });

  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  const role = pg.escapeIdentifier(appRole);
  const schema = pg.escapeIdentifier(JOB_SCHEMA);
  await client.query(`GRANT USAGE ON SCHEMA ${schema} TO ${role}`);
  await client.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${schema} TO ${role}`);
  await client.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ${schema} TO ${role}`);
  await client.query(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA ${schema} TO ${role}`);
  await client.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA ${schema} GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${role}`);
  await client.end();
  console.log(`job schema "${JOB_SCHEMA}" ready; queues: ${Object.values(QUEUES).join(", ")}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
