import "dotenv/config";
import { defineConfig } from "prisma/config";
import { assertSiteLedgerDatabaseUrl } from "./src/config/database-guard";

const url = process.env.MIGRATION_DATABASE_URL ?? "";
// Migrations must never run against a database that is not SiteLedger's (infrastructure isolation).
if (url) assertSiteLedgerDatabaseUrl(url, "MIGRATION_DATABASE_URL");

// The Prisma CLI (migrate, studio) connects as the schema OWNER role.
// The running application connects as the restricted APP role (see src/server/db).
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx --conditions=react-server prisma/seed.ts",
  },
  datasource: {
    url,
  },
});
