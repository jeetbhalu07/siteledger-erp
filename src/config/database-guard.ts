/**
 * Infrastructure isolation guard (see docs/runbooks/infrastructure-isolation.md).
 * SiteLedger code and tooling only ever connect to databases named `siteledger` or `siteledger_<suffix>`.
 * Used by the runtime env validation, prisma.config.ts and the ops scripts (TypeScript side).
 */
export const SITELEDGER_DB_NAME = /^siteledger(_[a-z0-9_]+)?$/u;

export function databaseNameOf(url: string): string {
  try {
    return decodeURIComponent(new URL(url).pathname.replace(/^\//u, ""));
  } catch {
    return "";
  }
}

export function isSiteLedgerDatabaseUrl(url: string): boolean {
  return SITELEDGER_DB_NAME.test(databaseNameOf(url));
}

export function assertSiteLedgerDatabaseUrl(url: string, label = "database URL"): void {
  if (!isSiteLedgerDatabaseUrl(url)) {
    throw new Error(`Refusing to use ${label}: database "${databaseNameOf(url)}" is not a SiteLedger database (expected siteledger or siteledger_*)`);
  }
}
