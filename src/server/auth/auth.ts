import "server-only";
import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { z } from "zod";
import { completeLogin } from "./login-service";
import { requestInfoFrom } from "../security/request-info";

class InvalidChallenge extends CredentialsSignin {
  override code = "invalid_challenge";
}
class InvalidCode extends CredentialsSignin {
  override code = "invalid_code";
}

const credentialsSchema = z.object({
  challengeToken: z.string().min(20).max(200),
  code: z.string().max(10).optional().nullable(),
  recoveryCode: z.string().max(20).optional().nullable(),
});

declare module "next-auth" {
  interface Session {
    sid?: string;
  }
  interface User {
    sid?: string;
  }
}

/**
 * Auth.js handles the signed/encrypted session cookie and its own CSRF protection.
 * The cookie carries only a session id; the authoritative session (expiry, idle timeout,
 * revocation, active organization) lives in the `session` table and is checked on every request.
 */
export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  session: { strategy: "jwt", maxAge: Number(process.env.SESSION_ABSOLUTE_HOURS ?? 168) * 3600 },
  pages: { signIn: "/en/login", error: "/en/login" },
  providers: [
    Credentials({
      credentials: { challengeToken: {}, code: {}, recoveryCode: {} },
      async authorize(raw, request) {
        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) throw new InvalidChallenge();
        const result = await completeLogin(parsed.data, requestInfoFrom(request.headers));
        if (!result.ok) throw result.reason === "INVALID_CODE" ? new InvalidCode() : new InvalidChallenge();
        return { id: result.userId, sid: result.sessionId };
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user?.sid) token.sid = user.sid;
      return token;
    },
    session({ session, token }) {
      session.sid = typeof token.sid === "string" ? token.sid : undefined;
      return session;
    },
  },
});
