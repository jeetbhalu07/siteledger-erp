/**
 * FU-1: recomputes party.name_key with the current partyNameKey() (which keeps Gujarati vowel signs).
 * name_key is a derived search key for the duplicate-party warning (non-unique index); no party data changes.
 *   npm run db:party-keys [-- --apply] [-- owner-connection-url]
 * Dry run by default: prints how many keys per organization are out of date. --apply updates only those rows,
 * in one transaction. Idempotent: a second run finds nothing to change.
 */
import "dotenv/config";
import pg from "pg";
import { assertSiteLedgerDatabaseUrl } from "../src/config/database-guard";
import { partyNameKey } from "../src/modules/parties/schemas";

export function staleKeys(rows: { id: string; name: string; name_key: string | null }[]) {
  return rows.flatMap((r) => {
    const key = partyNameKey(r.name);
    return key === r.name_key ? [] : [{ id: r.id, key }];
  });
}

async function main() {
  const apply = process.argv.includes("--apply");
  const url = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? process.env.MIGRATION_DATABASE_URL;
  if (!url) throw new Error("owner connection URL required");
  assertSiteLedgerDatabaseUrl(url);
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    await c.query("BEGIN");
    const { rows } = await c.query<{ id: string; organization_id: string; name: string; name_key: string | null }>(
      "SELECT id, organization_id, name, name_key FROM party ORDER BY organization_id FOR UPDATE",
    );
    const stale = staleKeys(rows);
    const byOrg = new Map<string, number>();
    const orgOf = new Map(rows.map((r) => [r.id, r.organization_id]));
    for (const s of stale) byOrg.set(orgOf.get(s.id)!, (byOrg.get(orgOf.get(s.id)!) ?? 0) + 1);
    console.log(`parties: ${rows.length}, keys out of date: ${stale.length}`);
    for (const [org, n] of byOrg) console.log(`  organization ${org}: ${n}`);
    if (apply) {
      for (const s of stale) await c.query("UPDATE party SET name_key = $1 WHERE id = $2", [s.key, s.id]);
      await c.query("COMMIT");
      console.log(stale.length ? `updated ${stale.length} keys` : "nothing to update");
    } else {
      await c.query("ROLLBACK");
      if (stale.length) console.log("dry run: run with --apply to update");
    }
  } catch (e) {
    await c.query("ROLLBACK").catch(() => undefined);
    throw e;
  } finally {
    await c.end();
  }
}

if (process.argv[1]?.endsWith("recompute-party-name-keys.ts")) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
