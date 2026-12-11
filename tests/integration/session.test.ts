import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const current: { sid?: string } = {};
vi.mock("@/server/auth/auth", () => ({ auth: async () => (current.sid ? { sid: current.sid } : null) }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), connection: async () => undefined }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "user-agent": "vitest", "x-request-id": "session" }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const { getCurrentSession, getRequestContext } = await import("@/server/auth/session");
const { runRecurringNowAction } = await import("@/features/recurring/actions");
const { addMember, createOrg, ownerDb } = await import("../support/fixtures");

async function newSession(overrides: { lastSeenAt?: Date; expiresAt?: Date } = {}) {
  const { org } = await createOrg("Session");
  const m = await addMember(org.id, ["read_only"]);
  const s = await ownerDb.session.create({
    data: {
      userId: m.user.id, activeOrgId: org.id, mfaVerified: false,
      expiresAt: overrides.expiresAt ?? new Date(Date.now() + 3_600_000),
      lastSeenAt: overrides.lastSeenAt ?? new Date(),
    },
  });
  current.sid = s.id;
  return { s, userId: m.user.id };
}

describe("server-side session validation (every request)", () => {
  beforeEach(() => {
    current.sid = undefined;
  });
  afterAll(() => ownerDb.$disconnect());

  it("accepts a live session and refuses a missing cookie", async () => {
    expect(await getCurrentSession()).toBeNull();
    const { s } = await newSession();
    expect((await getCurrentSession())?.sessionId).toBe(s.id);
  });

  it("refuses a revoked session immediately (sign-out, password change, admin action)", async () => {
    const { s } = await newSession();
    await ownerDb.session.update({ where: { id: s.id }, data: { revokedAt: new Date(), revokedReason: "test" } });
    expect(await getCurrentSession()).toBeNull();
  });

  it("refuses and revokes idle and expired sessions", async () => {
    const idle = await newSession({ lastSeenAt: new Date(Date.now() - 13 * 3_600_000) }); // default idle limit 12 h
    expect(await getCurrentSession()).toBeNull();
    expect((await ownerDb.session.findUniqueOrThrow({ where: { id: idle.s.id } })).revokedReason).toBe("expired");
    await newSession({ expiresAt: new Date(Date.now() - 1000) });
    expect(await getCurrentSession()).toBeNull();
  });

  it("refuses sessions of deactivated users", async () => {
    const { userId } = await newSession();
    await ownerDb.user.update({ where: { id: userId }, data: { isActive: false } });
    expect(await getCurrentSession()).toBeNull();
  });

  it("a suspended organization gets no request context, so no action runs (e.g. Make due drafts now)", async () => {
    const { org } = await createOrg("Session suspended");
    const m = await addMember(org.id, ["owner"], { allSites: true });
    const s = await ownerDb.session.create({ data: { userId: m.user.id, activeOrgId: org.id, mfaVerified: true, expiresAt: new Date(Date.now() + 3_600_000), lastSeenAt: new Date() } });
    current.sid = s.id;
    expect((await getRequestContext())?.org.id).toBe(org.id);
    await ownerDb.organization.update({ where: { id: org.id }, data: { status: "SUSPENDED" } });
    // The user session itself stays valid (it is user-level); the organization context is refused.
    expect((await getCurrentSession())?.sessionId).toBe(s.id);
    expect(await getRequestContext()).toBeNull();
    expect(await runRecurringNowAction({ id: crypto.randomUUID() })).toMatchObject({ ok: false, error: { code: "UNAUTHENTICATED" } });
  });
});
