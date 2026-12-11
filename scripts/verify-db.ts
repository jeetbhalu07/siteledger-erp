/**
 * Structural verification of a SiteLedger database (live, restored, or test):
 * migrations applied, row-level security on every tenant table, application-role privileges,
 * UTC sessions, and every audit hash chain intact.
 *   npx tsx --conditions=react-server scripts/verify-db.ts [owner-connection-url] [--storage <dir>]
 * With --storage, every attachment is also read, decrypted and checked against its SHA-256.
 * Exits non-zero on any failure. Phase 1 adds the ledger invariants (verify:ledger).
 */
import "dotenv/config";
import { readdirSync } from "node:fs";
import pg from "pg";
import { assertSiteLedgerDatabaseUrl } from "../src/config/database-guard";

const TENANT_TABLES = ["organization", "membership", "role", "role_permission", "membership_role", "site", "membership_site", "policy_setting", "attachment", "audit_log",
  "book", "account", "fiscal_year", "accounting_period", "journal_entry", "journal_line", "number_sequence",
  "business_profile", "business_owner", "account_role_map", "bank_account", "voucher", "voucher_line", "import_batch", "import_row", "import_source",
  "party", "site_milestone", "site_progress", "site_change_order", "site_status_change",
  "cost_head", "entry_category", "site_budget_revision", "site_budget_line",
  "approval_rule", "recurring_template", "recurring_occurrence", "cash_day_close"];
// N9 (ADR-0040): cash counts and entries never share a transaction; the marks are not writable by the app role.
const N9_TRIGGERS = ["cash_day_close_mark_tx", "cash_day_close_no_posting", "journal_entry_no_cash_count", "journal_line_no_cash_count", "voucher_no_cash_count"];
// Ledger safeguards that must exist (migration 20261209120000_ledger_core).
const LEDGER_TRIGGERS = ["journal_entry_guard", "journal_line_guard", "journal_entry_balanced", "journal_line_balanced",
  "account_guard", "fiscal_year_guard", "accounting_period_guard",
  "voucher_guard", "voucher_line_guard", "import_batch_guard", "account_role_map_guard", "bank_account_guard", "business_owner_guard",
  "party_guard", "site_guard", "site_progress_guard", "site_status_change_guard", "site_status_guard",
  "cost_head_guard", "entry_category_guard", "entry_category_mapping", "site_budget_revision_guard", "site_budget_revision_freeze", "site_budget_line_guard"];

async function main() {
  const args = process.argv.slice(2);
  const storageIdx = args.indexOf("--storage");
  const storageDir = storageIdx >= 0 ? args[storageIdx + 1] : undefined;
  const positional = args.filter((_, i) => i !== storageIdx && i !== storageIdx + 1);
  const url = positional[0] ?? process.env.MIGRATION_DATABASE_URL;
  if (!url) throw new Error("owner connection URL required");
  assertSiteLedgerDatabaseUrl(url);
  const appRole = new URL(process.env.DATABASE_URL ?? "postgres://siteledger_app@x/y").username;
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  const checks: { name: string; ok: boolean; detail?: string }[] = [];
  const check = (name: string, ok: boolean, detail?: string) => checks.push({ name, ok, detail });

  const expected = readdirSync("prisma/migrations", { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  const applied = (await c.query("SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY 1")).rows.map((r) => r.migration_name as string);
  check("migrations applied", JSON.stringify(applied) === JSON.stringify(expected), `${applied.length}/${expected.length}`);

  const rls = await c.query("SELECT relname, relrowsecurity FROM pg_class WHERE relname = ANY($1) AND relkind = 'r'", [TENANT_TABLES]);
  const missing = TENANT_TABLES.filter((t) => !rls.rows.find((r) => r.relname === t && r.relrowsecurity));
  check("row-level security on tenant tables", missing.length === 0, missing.join(", ") || `${TENANT_TABLES.length} tables`);

  const priv = await c.query(
    `SELECT has_table_privilege($1, 'audit_log', 'UPDATE') AS upd, has_table_privilege($1, 'audit_log', 'DELETE') AS del,
            has_table_privilege($1, 'audit_log', 'INSERT') AS ins, has_schema_privilege($1, 'public', 'CREATE') AS ddl,
            (SELECT rolbypassrls FROM pg_roles WHERE rolname = $1) AS bypass`,
    [appRole],
  );
  const p = priv.rows[0];
  check("app role cannot alter audit log, schema or bypass RLS", !p.upd && !p.del && !p.ins && !p.ddl && !p.bypass);

  const n9 = await c.query("SELECT tgname FROM pg_trigger WHERE tgname = ANY($1) AND tgenabled = 'O'", [N9_TRIGGERS]);
  const n9Missing = N9_TRIGGERS.filter((t) => !n9.rows.find((r) => r.tgname === t));
  const gp = (await c.query(
    `SELECT has_table_privilege($1, 'guard_tx', 'SELECT') OR has_table_privilege($1, 'guard_tx', 'INSERT')
       OR has_table_privilege($1, 'guard_tx', 'UPDATE') OR has_table_privilege($1, 'guard_tx', 'DELETE') AS any`, [appRole])).rows[0];
  check("N9 guards: cash counts never share a transaction with entries", n9Missing.length === 0 && !gp.any,
    n9Missing.length ? `missing: ${n9Missing.join(", ")}` : gp.any ? "app role can access guard_tx" : `${N9_TRIGGERS.length} triggers`);

  const trg = await c.query("SELECT tgname FROM pg_trigger WHERE tgname = ANY($1) AND tgenabled = 'O'", [LEDGER_TRIGGERS]);
  const missingTrg = LEDGER_TRIGGERS.filter((t) => !trg.rows.find((r) => r.tgname === t));
  const lp = (await c.query(
    `SELECT has_table_privilege($1, 'journal_line', 'UPDATE') OR has_table_privilege($1, 'journal_line', 'DELETE')
         OR has_table_privilege($1, 'journal_entry', 'DELETE') AS bad`, [appRole])).rows[0];
  check("ledger guards enabled and posted rows protected", missingTrg.length === 0 && !lp.bad,
    missingTrg.length ? `missing: ${missingTrg.join(", ")}` : lp.bad ? "app role can update/delete ledger rows" : `${LEDGER_TRIGGERS.length} triggers`);

  const tz = (await c.query("SELECT setting FROM pg_db_role_setting s JOIN pg_database d ON d.oid = s.setdatabase, unnest(s.setconfig) setting WHERE d.datname = current_database()")).rows.map((r) => r.setting as string);
  check("database sessions use UTC", tz.includes("TimeZone=UTC") || tz.includes("timezone=UTC"), tz.join(", "));

  const chains = (await c.query("SELECT audit_chain_keys() AS k")).rows.map((r) => r.k as string);
  let records = 0;
  const broken: string[] = [];
  for (const k of chains) {
    const r = (await c.query("SELECT checked, broken_seq FROM audit_verify($1)", [k])).rows[0];
    records += Number(r.checked);
    if (r.broken_seq !== null) broken.push(`${k}#${r.broken_seq}`);
  }
  check("audit hash chains intact", broken.length === 0, broken.join(", ") || `${chains.length} chains, ${records} records`);

  if (storageDir) {
    const { readFile } = await import("node:fs/promises");
    const path = await import("node:path");
    const { decryptBytes, sha256Hex } = await import("../src/server/security/crypto");
    const files = (await c.query("SELECT id, storage_key, sha256 FROM attachment WHERE deleted_at IS NULL")).rows;
    const bad: string[] = [];
    for (const f of files) {
      try {
        const plain = decryptBytes(await readFile(path.join(storageDir, f.storage_key)), `file:${f.id}`);
        if (sha256Hex(plain) !== f.sha256) bad.push(f.id);
      } catch {
        bad.push(f.id);
      }
    }
    check("stored files decrypt and match checksums", bad.length === 0, bad.join(", ") || `${files.length} files`);
  }

  const counts = (await c.query("SELECT (SELECT count(*) FROM organization) o, (SELECT count(*) FROM \"user\") u, (SELECT count(*) FROM membership) m, (SELECT count(*) FROM attachment) a")).rows[0];
  await c.end();

  for (const ch of checks) console.log(`${ch.ok ? "PASS" : "FAIL"}  ${ch.name}${ch.detail ? ` (${ch.detail})` : ""}`);
  console.log(`rows: organizations=${counts.o} users=${counts.u} memberships=${counts.m} attachments=${counts.a}`);
  if (checks.some((ch) => !ch.ok)) process.exit(1);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
