import "server-only";
import { headers } from "next/headers";
import { randomUUID } from "node:crypto";
import { env } from "../env";

export type RequestInfo = { ip: string | null; userAgent: string | null; requestId: string };

export function requestInfoFrom(h: Headers): RequestInfo {
  const trusted = env().TRUST_PROXY;
  const ip = trusted ? (h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null) : null;
  return {
    ip: ip || null,
    userAgent: h.get("user-agent")?.slice(0, 400) ?? null,
    requestId: h.get("x-request-id") ?? randomUUID(),
  };
}

export async function getRequestInfo(): Promise<RequestInfo> {
  return requestInfoFrom(await headers());
}
