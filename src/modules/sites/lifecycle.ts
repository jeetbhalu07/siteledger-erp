/**
 * Site status lifecycle (doc 13 Phase 2; ADR in phase-2-plan §0).
 * UPCOMING (planned, not started) → ACTIVE ⇄ ON_HOLD → COMPLETED (work finished).
 * COMPLETED can be reopened to ACTIVE with a reason. CLOSED is financial closure (Phase 7, with a frozen
 * closure report) and is not reachable in Phase 2 — work completion is not financial closure.
 */
export const SITE_STATUSES = ["UPCOMING", "ACTIVE", "ON_HOLD", "COMPLETED", "CLOSED"] as const;
export type SiteStatusKey = (typeof SITE_STATUSES)[number];

const NEXT: Record<SiteStatusKey, readonly SiteStatusKey[]> = {
  UPCOMING: ["ACTIVE", "ON_HOLD"],
  ACTIVE: ["ON_HOLD", "COMPLETED"],
  ON_HOLD: ["ACTIVE", "COMPLETED"],
  COMPLETED: ["ACTIVE"],
  CLOSED: [],
};

export function allowedNextStatuses(from: SiteStatusKey): readonly SiteStatusKey[] {
  return NEXT[from];
}

export function canMoveSite(from: SiteStatusKey, to: SiteStatusKey): boolean {
  return NEXT[from].includes(to);
}

/** Moves that need a written reason (anything that is not the normal forward path). */
export function statusNeedsReason(from: SiteStatusKey, to: SiteStatusKey): boolean {
  return to === "ON_HOLD" || (from === "COMPLETED" && to === "ACTIVE");
}
