"use client";

/**
 * Owner-requested prompts:
 *  - Rating pop-up: once, after a new user's first completed study run
 *    (guests too), on the summary screen. Never shown again after either
 *    Send or Not now.
 *  - Creator support: from the 3rd completed run, at least 14 days apart,
 *    at most 3 times. Stops permanently after Follow or Don't show again.
 *  - Session rule: only one pop-up or share card per browser session, in
 *    the order rating → support → share.
 *
 * Decision helpers are pure so they can be unit tested; storage access is
 * guarded because private mode can throw.
 */

export type SummaryModal = "rating" | "support" | "share";

export interface PromptPrefs {
  ratingDone: boolean;
  supportFollowed: boolean;
  supportDismissed: boolean;
  supportShownCount: number;
  supportLastShownAt: string | null;
}

export const EMPTY_PROMPT_PREFS: PromptPrefs = {
  ratingDone: false,
  supportFollowed: false,
  supportDismissed: false,
  supportShownCount: 0,
  supportLastShownAt: null,
};

export const SUPPORT_MIN_COMPLETED_RUNS = 3;
export const SUPPORT_MAX_SHOWS = 3;
export const SUPPORT_MIN_GAP_DAYS = 14;
const SUPPORT_MIN_GAP_MS = SUPPORT_MIN_GAP_DAYS * 24 * 60 * 60 * 1000;
const PREFS_PREFIX = "crudd.prompts.v1:";
const SESSION_MODAL_KEY = "crudd.modalSession.v1";

export function promptIdentity(authUserId: string | null | undefined): string {
  return authUserId ? `user:${authUserId}` : "guest";
}

export function promptPrefsKey(identity: string): string {
  return `${PREFS_PREFIX}${identity}`;
}

export function normalizePromptPrefs(raw: unknown): PromptPrefs {
  if (!raw || typeof raw !== "object") return { ...EMPTY_PROMPT_PREFS };
  const value = raw as Partial<PromptPrefs>;
  const shown = typeof value.supportShownCount === "number" && Number.isFinite(value.supportShownCount)
    ? Math.max(0, Math.min(SUPPORT_MAX_SHOWS, Math.floor(value.supportShownCount)))
    : 0;
  return {
    ratingDone: value.ratingDone === true,
    supportFollowed: value.supportFollowed === true,
    supportDismissed: value.supportDismissed === true,
    supportShownCount: shown,
    supportLastShownAt:
      typeof value.supportLastShownAt === "string" && Number.isFinite(Date.parse(value.supportLastShownAt))
        ? value.supportLastShownAt
        : null,
  };
}

export function loadPromptPrefs(identity: string): PromptPrefs {
  if (typeof window === "undefined") return { ...EMPTY_PROMPT_PREFS };
  try {
    const raw = window.localStorage.getItem(promptPrefsKey(identity));
    return raw ? normalizePromptPrefs(JSON.parse(raw)) : { ...EMPTY_PROMPT_PREFS };
  } catch {
    return { ...EMPTY_PROMPT_PREFS };
  }
}

export function savePromptPrefs(identity: string, prefs: PromptPrefs): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(promptPrefsKey(identity), JSON.stringify(prefs));
  } catch {
    // Storage unavailable: the prompt still works for this session.
  }
}

export function shouldShowRating(prefs: PromptPrefs, completedRuns: number): boolean {
  return !prefs.ratingDone && completedRuns === 1;
}

export function shouldShowSupport(prefs: PromptPrefs, completedRuns: number, nowMs: number): boolean {
  if (prefs.supportFollowed || prefs.supportDismissed) return false;
  if (completedRuns < SUPPORT_MIN_COMPLETED_RUNS) return false;
  if (prefs.supportShownCount >= SUPPORT_MAX_SHOWS) return false;
  if (prefs.supportLastShownAt) {
    const last = Date.parse(prefs.supportLastShownAt);
    if (Number.isFinite(last) && nowMs - last < SUPPORT_MIN_GAP_MS) return false;
  }
  return true;
}

export interface SummaryModalInput {
  prefs: PromptPrefs;
  completedRuns: number;
  nowMs: number;
  hasShareCard: boolean;
  sessionModalUsed: boolean;
}

/** Pick at most one modal for a run summary: rating first, then support, then share. */
export function pickSummaryModal(input: SummaryModalInput): SummaryModal | null {
  if (input.sessionModalUsed) return null;
  if (shouldShowRating(input.prefs, input.completedRuns)) return "rating";
  if (shouldShowSupport(input.prefs, input.completedRuns, input.nowMs)) return "support";
  return input.hasShareCard ? "share" : null;
}

export function markRatingDone(prefs: PromptPrefs): PromptPrefs {
  return { ...prefs, ratingDone: true };
}

export function markSupportShown(prefs: PromptPrefs, nowMs: number): PromptPrefs {
  return {
    ...prefs,
    supportShownCount: Math.min(SUPPORT_MAX_SHOWS, prefs.supportShownCount + 1),
    supportLastShownAt: new Date(nowMs).toISOString(),
  };
}

export function markSupportFollowed(prefs: PromptPrefs): PromptPrefs {
  return { ...prefs, supportFollowed: true };
}

export function markSupportDismissed(prefs: PromptPrefs): PromptPrefs {
  return { ...prefs, supportDismissed: true };
}

export function getSessionModal(): SummaryModal | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_MODAL_KEY);
    return raw === "rating" || raw === "support" || raw === "share" ? raw : null;
  } catch {
    return null;
  }
}

export function setSessionModal(modal: SummaryModal): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(SESSION_MODAL_KEY, modal);
  } catch {
    // Without sessionStorage the prompt is still shown once per summary mount.
  }
}
