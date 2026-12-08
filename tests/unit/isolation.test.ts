import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { assertSiteLedgerDatabaseUrl, isSiteLedgerDatabaseUrl } from "@/config/database-guard";

describe("database isolation guard", () => {
  it("accepts SiteLedger databases only", () => {
    expect(isSiteLedgerDatabaseUrl("postgresql://siteledger_app:x@localhost:5432/siteledger")).toBe(true);
    expect(isSiteLedgerDatabaseUrl("postgresql://siteledger_app:x@db:5432/siteledger_test?sslmode=disable")).toBe(true);
    expect(isSiteLedgerDatabaseUrl("postgresql://postgres:postgres@127.0.0.1:54322/postgres")).toBe(false);
    expect(isSiteLedgerDatabaseUrl("postgresql://u:p@localhost/furniture_erp")).toBe(false);
    expect(isSiteLedgerDatabaseUrl("postgresql://u:p@localhost/siteledgerx")).toBe(false);
    expect(isSiteLedgerDatabaseUrl("not a url")).toBe(false);
    expect(() => assertSiteLedgerDatabaseUrl("postgresql://u:p@localhost/postgres")).toThrow(/not a SiteLedger database/u);
  });

  const sh = (script: string, env: Record<string, string> = {}) => {
    try {
      execFileSync("bash", ["-c", `source scripts/lib-env.sh; ${script}`], { env: { PATH: process.env.PATH!, ...env } as unknown as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"] });
      return "ok";
    } catch (e) {
      return String((e as { stderr?: Buffer }).stderr ?? e);
    }
  };

  it("shell guards refuse foreign databases, remote hosts and unconfirmed destruction", () => {
    expect(sh(`assert_siteledger_db postgresql://a:b@localhost/siteledger_test siteledger_test`)).toBe("ok");
    expect(sh(`assert_siteledger_db postgresql://a:b@127.0.0.1:54322/postgres`)).toMatch(/not a SiteLedger database/u);
    expect(sh(`assert_siteledger_db postgresql://a:b@localhost/siteledger siteledger_test`)).toMatch(/expected database/u);
    expect(sh(`assert_local_db postgresql://a:b@localhost:5432/siteledger_test`)).toBe("ok");
    expect(sh(`assert_local_db postgresql://a:b@db.example.com:5432/siteledger_test`)).toMatch(/not a local database host/u);
    expect(sh(`confirm_destructive "Drop" siteledger_test`)).toMatch(/not confirmed/u);
    expect(sh(`confirm_destructive "Drop" siteledger_test`, { SITELEDGER_CONFIRM: "siteledger" })).toMatch(/not confirmed/u);
    expect(sh(`confirm_destructive "Drop" siteledger_test`, { SITELEDGER_CONFIRM: "siteledger_test" })).toBe("ok");
  });

  it("docker build wrapper refuses a non-SiteLedger Docker context", () => {
    const out = sh(`DOCKER_CONTEXT=colima-furniture-erp scripts/docker-build.sh app`);
    expect(out).toMatch(/Refusing to build/u);
  });
});
