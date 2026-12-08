import { execFileSync } from "node:child_process";
import { loadTestEnv } from "./load-test-env";

/** Rebuilds the test database from migrations once per run. */
export default function setup() {
  loadTestEnv();
  execFileSync("./scripts/db/reset-test-db.sh", { stdio: "inherit", env: { ...process.env, SITELEDGER_CONFIRM: "siteledger_test" } });
}
