import { afterAll, describe, expect, it } from "vitest";
import { completeLogin, startLogin } from "@/server/auth/login-service";
import { totp } from "@/server/security/totp";
import { db } from "@/server/db";
import { addMember, createOrg, createUser, info, ownerDb } from "../support/fixtures";

afterAll(async () => {
  await ownerDb.$disconnect();
});

async function login(email: string, password: string, ip = info.ip) {
  return startLogin({ email, password }, { ...info, ip });
}

describe("authentication", () => {
  it("signs in with email + password and opens a DB session in the user's organization", async () => {
    const { org } = await createOrg("Auth A");
    const m = await addMember(org.id, ["data_entry"]);
    const start = await login(m.user.email.toUpperCase(), m.password!);
    expect(start).toMatchObject({ ok: true, mfaRequired: false });
    if (!start.ok) throw new Error("unreachable");
    const done = await completeLogin({ challengeToken: start.challengeToken }, info);
    expect(done).toMatchObject({ ok: true, orgId: org.id, userId: m.user.id });
    if (!done.ok) throw new Error("unreachable");
    const session = await db.session.findUniqueOrThrow({ where: { id: done.sessionId } });
    expect(session.revokedAt).toBeNull();
    expect(session.activeOrgId).toBe(org.id);
    // A challenge is single-use.
    expect(await completeLogin({ challengeToken: start.challengeToken }, info)).toEqual({ ok: false, reason: "INVALID_CHALLENGE" });
  });

  it("rejects wrong passwords and unknown emails with the same answer", async () => {
    const { org } = await createOrg("Auth B");
    const m = await addMember(org.id, ["read_only"]);
    expect(await login(m.user.email, "not-the-password", "203.0.113.20")).toMatchObject({ ok: false, reason: "INVALID_CREDENTIALS" });
    expect(await login("missing@example.test", "whatever-123", "203.0.113.20")).toMatchObject({ ok: false, reason: "INVALID_CREDENTIALS" });
  });

  it("locks the account after repeated failures, even for the right password", async () => {
    const { org } = await createOrg("Auth C");
    const m = await addMember(org.id, ["read_only"]);
    let last;
    for (let i = 0; i < 5; i++) last = await login(m.user.email, `wrong-${i}-password`, "203.0.113.30");
    expect(last).toMatchObject({ ok: false });
    expect(await login(m.user.email, m.password!, "203.0.113.30")).toMatchObject({ ok: false, reason: "LOCKED" });
    const u = await ownerDb.user.findUniqueOrThrow({ where: { id: m.user.id } });
    expect(u.lockedUntil).not.toBeNull();
  });

  it("rate-limits by IP address", async () => {
    let result;
    for (let i = 0; i < 31; i++) result = await login(`nobody${i}@example.test`, "x-password-x", "203.0.113.99");
    expect(result).toMatchObject({ ok: false, reason: "RATE_LIMITED" });
  });

  it("refuses users without an active organization", async () => {
    const lonely = await createUser();
    expect(await login(lonely.user.email, lonely.password, "203.0.113.40")).toMatchObject({ ok: false, reason: "NO_ORGANIZATION" });
    const { org } = await createOrg("Auth D");
    const m = await addMember(org.id, ["read_only"], { active: false });
    expect(await login(m.user.email, m.password!, "203.0.113.40")).toMatchObject({ ok: false, reason: "NO_ORGANIZATION" });
  });

  it("requires a valid, unused TOTP code when 2FA is on", async () => {
    const { org } = await createOrg("Auth E");
    const m = await addMember(org.id, ["accountant"], { totp: true });
    const start = await login(m.user.email, m.password!, "203.0.113.50");
    expect(start).toMatchObject({ ok: true, mfaRequired: true });
    if (!start.ok) throw new Error("unreachable");
    expect(await completeLogin({ challengeToken: start.challengeToken, code: "000000" }, info)).toEqual({ ok: false, reason: "INVALID_CODE" });
    expect(await completeLogin({ challengeToken: start.challengeToken }, info)).toEqual({ ok: false, reason: "INVALID_CODE" });
    const code = totp(m.totpSecret!);
    expect(await completeLogin({ challengeToken: start.challengeToken, code }, info)).toMatchObject({ ok: true });
    // Replay of the same code in a new sign-in is rejected.
    const again = await login(m.user.email, m.password!, "203.0.113.50");
    if (!again.ok) throw new Error("unreachable");
    expect(await completeLogin({ challengeToken: again.challengeToken, code }, info)).toEqual({ ok: false, reason: "INVALID_CODE" });
  });

  it("accepts each recovery code exactly once", async () => {
    const { org } = await createOrg("Auth F");
    const u = await createUser({ totp: true, recoveryCodes: ["abcde-12345"] });
    await addMember(org.id, ["read_only"], { userId: u.user.id });
    const s1 = await login(u.user.email, u.password, "203.0.113.60");
    if (!s1.ok) throw new Error("unreachable");
    expect(await completeLogin({ challengeToken: s1.challengeToken, recoveryCode: "ABCDE 12345" }, info)).toMatchObject({ ok: true });
    const s2 = await login(u.user.email, u.password, "203.0.113.60");
    if (!s2.ok) throw new Error("unreachable");
    expect(await completeLogin({ challengeToken: s2.challengeToken, recoveryCode: "abcde-12345" }, info)).toEqual({ ok: false, reason: "INVALID_CODE" });
  });

  it("accepts a TOTP code or recovery code only once even for concurrent sign-ins", async () => {
    const { org } = await createOrg("Auth F2");
    const u = await createUser({ totp: true, recoveryCodes: ["fghij-67890"] });
    await addMember(org.id, ["read_only"], { userId: u.user.id });
    const challenges = async (n: number) =>
      Promise.all(Array.from({ length: n }, async () => {
        const s = await login(u.user.email, u.password, "203.0.113.61");
        if (!s.ok) throw new Error("unreachable");
        return s.challengeToken;
      }));
    const code = totp(u.totpSecret!);
    const byCode = await Promise.all((await challenges(4)).map((t) => completeLogin({ challengeToken: t, code }, info)));
    expect(byCode.filter((r) => r.ok)).toHaveLength(1);
    const byRecovery = await Promise.all((await challenges(4)).map((t) => completeLogin({ challengeToken: t, recoveryCode: "fghij-67890" }, info)));
    expect(byRecovery.filter((r) => r.ok)).toHaveLength(1);
  });

    it("expires challenges", async () => {
    const { org } = await createOrg("Auth G");
    const m = await addMember(org.id, ["read_only"]);
    const start = await login(m.user.email, m.password!, "203.0.113.70");
    if (!start.ok) throw new Error("unreachable");
    const later = new Date(Date.now() + 6 * 60_000);
    expect(await completeLogin({ challengeToken: start.challengeToken }, info, later)).toEqual({ ok: false, reason: "INVALID_CHALLENGE" });
  });

  it("records sign-in events in the audit log without secrets", async () => {
    const rows = await ownerDb.auditLog.findMany({ where: { action: { startsWith: "auth." } }, take: 200 });
    expect(rows.length).toBeGreaterThan(0);
    const text = JSON.stringify(rows.map((r) => [r.before, r.after]));
    expect(text).not.toMatch(/"(password|passwordHash|totpSecretEnc|recoveryCodeHashes|tokenHash|challengeToken)"/u);
  });
});
