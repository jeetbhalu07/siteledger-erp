import type { EntryAnswer, SendOutcome, Transport } from "./sync";

/**
 * Browser transport for the offline queue. Same-origin requests with the session cookie only; no token is read or kept.
 * A request that gets no usable answer counts as "network": the item stays and is sent again with the same id.
 */
async function answer<T>(res: Response): Promise<SendOutcome<T>> {
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { kind: "network" };
  }
  const b = body as { ok?: boolean; data?: T; error?: { code?: string; messageKey?: string } };
  if (b && b.ok === true) return { kind: "ok", data: b.data as T };
  if (b && b.ok === false && b.error?.code) return { kind: "error", code: b.error.code, messageKey: b.error.messageKey ?? b.error.code };
  return { kind: "network" };
}

async function send<T>(input: RequestInfo, init: RequestInit): Promise<SendOutcome<T>> {
  let res: Response;
  try {
    res = await fetch(input, { ...init, credentials: "same-origin", cache: "no-store", redirect: "error" });
  } catch {
    return { kind: "network" };
  }
  if (res.status >= 500) return { kind: "network" };
  return answer<T>(res);
}

export const browserTransport: Transport = {
  uploadPhoto: ({ key, blob, name }) => {
    const body = new FormData();
    body.append("file", blob, name);
    body.append("purpose", "entry-document");
    body.append("clientKey", key);
    return send<{ id: string }>("/api/files", { method: "POST", body });
  },
  sendEntry: (input) =>
    send<EntryAnswer>("/api/offline/sync", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) }),
};
