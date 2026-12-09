import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, Prisma } from "@/generated/prisma/client";
import { env } from "./env";

/**
 * Database access.
 *
 * The application connects as the restricted `siteledger_app` role. Every tenant table is
 * protected by PostgreSQL row-level security keyed on `app.org_id` / `app.user_id`, which
 * are set per transaction. Without a tenant context, tenant tables return no rows.
 *
 *  - `db`            platform tables only (user, session, login_challenge, rate limits, ops runs)
 *  - `tenantDb(s)`   every query runs in a transaction with the tenant context set
 *  - `withTenantTx`  interactive transaction with tenant context (use for all mutations)
 */

const globalForDb = globalThis as unknown as { __prisma?: PrismaClient };

function createClient(url: string) {
  const adapter = new PrismaPg({ connectionString: url, max: Number(process.env.DB_POOL_MAX ?? 10) });
  return new PrismaClient({ adapter, log: ["warn", "error"] });
}

function client(): PrismaClient {
  // Created on first use, not at import: `next build` must not need runtime secrets.
  globalForDb.__prisma ??= createClient(env().DATABASE_URL);
  return globalForDb.__prisma;
}

export const db: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, prop) {
    const c = client();
    const value: unknown = Reflect.get(c, prop, c);
    return typeof value === "function" ? (value as (...a: unknown[]) => unknown).bind(c) : value;
  },
});

export type TenantScope = { orgId: string; userId: string };
export type Tx = Prisma.TransactionClient;

function contextQuery(client: PrismaClient | Tx, scope: { orgId?: string | null; userId?: string | null }) {
  return client.$executeRaw`SELECT set_config('app.org_id', ${scope.orgId ?? ""}, true), set_config('app.user_id', ${scope.userId ?? ""}, true)`;
}

/** A client whose every operation runs inside a short transaction carrying the tenant context. */
export function tenantDb(scope: TenantScope) {
  return db.$extends({
    query: {
      $allModels: {
        async $allOperations({ args, query }) {
          const [, result] = await db.$transaction([contextQuery(db, scope), query(args)]);
          return result;
        },
      },
    },
  });
}

export type TenantDb = ReturnType<typeof tenantDb>;

/** Runs `fn` in one interactive transaction with the tenant context set. */
export async function withTenantTx<T>(
  scope: { orgId: string | null; userId: string | null },
  fn: (tx: Tx) => Promise<T>,
  options?: { isolationLevel?: Prisma.TransactionIsolationLevel; timeout?: number },
): Promise<T> {
  return db.$transaction(
    async (tx) => {
      await contextQuery(tx, scope);
      return fn(tx);
    },
    { isolationLevel: options?.isolationLevel, timeout: options?.timeout ?? 15_000 },
  );
}

/** Reads the user's own memberships (allowed by RLS through app.user_id). */
export async function withUserTx<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return withTenantTx({ orgId: null, userId }, fn);
}
