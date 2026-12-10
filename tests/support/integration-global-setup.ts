import { execFileSync } from "node:child_process";
import { loadTestEnv } from "./load-test-env";
import { acquireTestDbLock } from "./test-db-lock";

/** Takes the test-database lock (one suite at a time), then rebuilds the test database from migrations once per run. */
export default async function setup() {
  loadTestEnv();
  const release = await acquireTestDbLock("integration");
  try {
    execFileSync("./scripts/db/reset-test-db.sh", { stdio: "inherit", env: { ...process.env, SITELEDGER_CONFIRM: "siteledger_test" } });
  } catch (e) {
    await release();
    throw e;
  }
  return release;
}
