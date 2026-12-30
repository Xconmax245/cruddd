"use client";

/**
 * One-time "make cards with AI" guide (owner request 2026-12-29).
 *
 * Auto-opens once on Home for a user who has no packs, then never opens by
 * itself again. Any dismissal marks it seen; it stays reachable from the Home
 * start card and the AI import screen.
 *
 * Decision helpers are pure so they can be unit tested; storage access is
 * guarded because private mode can throw.
 */

export const AI_GUIDE_KEY = "crudd.aiCardsGuide.v1";
/** The old inline guide on the import screen: anyone who saw it doesn't need the modal. */
export const AI_GUIDE_LEGACY_KEY = "crudd.createAiGuide.v1";

export interface AiGuideInput {
  hydrated: boolean;
  /** Packs the user currently has in the app. */
  packCount: number;
  seen: boolean;
}

/** Auto-open only for a hydrated user with no packs who hasn't seen the guide. */
export function shouldAutoOpenAiGuide({ hydrated, packCount, seen }: AiGuideInput): boolean {
  return hydrated && packCount === 0 && !seen;
}

/** Unreadable storage counts as "seen" so the modal never nags on every page load. */
export function readAiGuideSeen(storage: Pick<Storage, "getItem"> | null): boolean {
  if (!storage) return true;
  try {
    return storage.getItem(AI_GUIDE_KEY) === "1" || storage.getItem(AI_GUIDE_LEGACY_KEY) === "1";
  } catch {
    return true;
  }
}

export function hasSeenAiGuide(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return readAiGuideSeen(window.localStorage);
  } catch {
    return true;
  }
}

export function markAiGuideSeen(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(AI_GUIDE_KEY, "1");
  } catch {
    // Storage unavailable: the guide still works for this session.
  }
}
