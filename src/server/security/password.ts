import "server-only";
import { hash, verify } from "@node-rs/argon2";


// Argon2id (OWASP recommended parameters: m=64 MiB, t=3, p=1).
const OPTIONS = { algorithm: 2 /* Argon2id */, memoryCost: 65536, timeCost: 3, parallelism: 1 } as const;

// A valid hash of a random string, used to equalise timing when the user does not exist.
let dummyHash: Promise<string> | undefined;

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

export async function verifyPassword(passwordHash: string | null, password: string): Promise<boolean> {
  if (!passwordHash) {
    dummyHash ??= hash("dummy-password-for-timing", OPTIONS);
    await verify(await dummyHash, password).catch(() => false);
    return false;
  }
  return verify(passwordHash, password).catch(() => false);
}

export { passwordSchema } from "@/lib/validation";
