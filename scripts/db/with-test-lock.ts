/**
 * Runs a command while holding the test-database lock (tests/support/test-db-lock.ts) for its whole duration.
 * Used by scripts/db/reset-test-db.sh when it is started on its own (not by a test suite that already holds the lock),
 * so the check and the destructive reset cannot be separated by another suite starting in between.
 *
 * Usage: tsx scripts/db/with-test-lock.ts <label> <command> [args...]
 */
import { spawnSync } from "node:child_process";
import { acquireTestDbLock } from "../../tests/support/test-db-lock";

async function main(): Promise<number> {
  const [label, command, ...args] = process.argv.slice(2);
  if (!label || !command) {
    console.error("usage: with-test-lock.ts <label> <command> [args...]");
    return 2;
  }
  let release: () => Promise<void>;
  try {
    release = await acquireTestDbLock(label);
  } catch (e) {
    console.error(`Refusing: ${(e as Error).message}`);
    return 1;
  }
  try {
    return spawnSync(command, args, { stdio: "inherit", env: process.env }).status ?? 1;
  } finally {
    await release();
  }
}

void main().then((code) => process.exit(code));
