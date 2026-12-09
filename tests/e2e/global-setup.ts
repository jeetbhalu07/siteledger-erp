import { execFileSync } from "node:child_process";

export default function globalSetup() {
  // E2E_REUSE_DB=1 runs against the current test database (used by the backup/restore drill).
  if (process.env.E2E_REUSE_DB === "1") return;
  execFileSync("./scripts/db/reset-test-db.sh", { stdio: "inherit", env: { ...process.env, SITELEDGER_CONFIRM: "siteledger_test" } });
  execFileSync("npx", ["tsx", "--conditions=react-server", "--tsconfig", "tsconfig.json", "tests/e2e/seed-e2e.ts"], { stdio: "inherit" });
}
