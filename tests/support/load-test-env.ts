import { config } from "dotenv";

/** Points the app at the dedicated test database. Never touches the development database. */
export function loadTestEnv() {
  config({ quiet: true });
  const app = process.env.TEST_DATABASE_URL;
  const owner = process.env.TEST_MIGRATION_DATABASE_URL;
  if (!app || !owner) throw new Error("TEST_DATABASE_URL and TEST_MIGRATION_DATABASE_URL are required (see .env.example)");
  if (!/\/siteledger_test(\?|$)/u.test(app) || !/\/siteledger_test(\?|$)/u.test(owner)) {
    throw new Error("Refusing to run integration tests against a database not named siteledger_test");
  }
  process.env.DATABASE_URL = app;
  process.env.MIGRATION_DATABASE_URL = owner;
  process.env.STORAGE_DRIVER = "local";
  process.env.STORAGE_LOCAL_DIR = process.env.TEST_STORAGE_DIR ?? "./storage-test";
  process.env.LOG_LEVEL = "silent";
  process.env.TRUST_PROXY = "true";
  (process.env as Record<string, string>).NODE_ENV = "test";
}
