import { execFileSync } from "node:child_process";
import { config } from "dotenv";
import { acquireTestDbLock } from "../support/test-db-lock";

/**
 * Takes the test-database lock for the whole E2E run (one suite at a time on siteledger_test), then resets and seeds.
 * The returned function releases the lock when the run ends (Playwright global teardown).
 */
export default async function globalSetup() {
  config({ quiet: true });
  const release = await acquireTestDbLock("e2e");
  // E2E_REUSE_DB=1 runs against the current test database (used by the backup/restore drill).
  if (process.env.E2E_REUSE_DB === "1") return release;
  try {
    execFileSync("./scripts/db/reset-test-db.sh", { stdio: "inherit", env: { ...process.env, SITELEDGER_CONFIRM: "siteledger_test" } });
    execFileSync("npx", ["tsx", "--conditions=react-server", "--tsconfig", "tsconfig.json", "tests/e2e/seed-e2e.ts"], { stdio: "inherit" });
  } catch (e) {
    await release();
    throw e;
  }
  return release;
}
