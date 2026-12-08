import { execFileSync } from "node:child_process";

export default function globalSetup() {
  execFileSync("./scripts/db/reset-test-db.sh", { stdio: "inherit" });
  execFileSync("npx", ["tsx", "--conditions=react-server", "--tsconfig", "tsconfig.json", "tests/e2e/seed-e2e.ts"], { stdio: "inherit" });
}
