import { describe, expect, it } from "vitest";
import {
  EMPTY_PROMPT_PREFS,
  markRatingDone,
  markSupportDismissed,
  markSupportFollowed,
  markSupportShown,
  pickSummaryModal,
  shouldShowRating,
  shouldShowSupport,
  type PromptPrefs,
} from "../../src/lib/prompts";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-29T12:00:00.000Z");

describe("rating prompt", () => {
  it("shows only on the first completed run and never after a choice", () => {
    expect(shouldShowRating(EMPTY_PROMPT_PREFS, 1)).toBe(true);
    expect(shouldShowRating(EMPTY_PROMPT_PREFS, 0)).toBe(false);
    expect(shouldShowRating(EMPTY_PROMPT_PREFS, 2)).toBe(false);
    expect(shouldShowRating(markRatingDone(EMPTY_PROMPT_PREFS), 1)).toBe(false);
  });
});

describe("creator support prompt", () => {
  it("requires at least 3 completed runs", () => {
    expect(shouldShowSupport(EMPTY_PROMPT_PREFS, 2, NOW)).toBe(false);
    expect(shouldShowSupport(EMPTY_PROMPT_PREFS, 3, NOW)).toBe(true);
  });

  it("enforces 14 days between shows and stops after 3", () => {
    let prefs: PromptPrefs = markSupportShown(EMPTY_PROMPT_PREFS, NOW);
    expect(shouldShowSupport(prefs, 3, NOW + 5 * DAY)).toBe(false);
    expect(shouldShowSupport(prefs, 3, NOW + 14 * DAY)).toBe(true);

    prefs = markSupportShown(prefs, NOW + 14 * DAY);
    prefs = markSupportShown(prefs, NOW + 28 * DAY);
    expect(prefs.supportShownCount).toBe(3);
    expect(shouldShowSupport(prefs, 10, NOW + 90 * DAY)).toBe(false);
  });

  it("stops permanently after follow or don't show again", () => {
    expect(shouldShowSupport(markSupportFollowed(EMPTY_PROMPT_PREFS), 10, NOW + 90 * DAY)).toBe(false);
    expect(shouldShowSupport(markSupportDismissed(EMPTY_PROMPT_PREFS), 10, NOW + 90 * DAY)).toBe(false);
  });
});

describe("summary modal ordering", () => {
  it("picks rating, then support, then share", () => {
    expect(
      pickSummaryModal({ prefs: EMPTY_PROMPT_PREFS, completedRuns: 1, nowMs: NOW, hasShareCard: true, sessionModalUsed: false }),
    ).toBe("rating");
    expect(
      pickSummaryModal({
        prefs: markRatingDone(EMPTY_PROMPT_PREFS),
        completedRuns: 3,
        nowMs: NOW,
        hasShareCard: true,
        sessionModalUsed: false,
      }),
    ).toBe("support");
    expect(
      pickSummaryModal({
        prefs: markRatingDone(EMPTY_PROMPT_PREFS),
        completedRuns: 2,
        nowMs: NOW,
        hasShareCard: true,
        sessionModalUsed: false,
      }),
    ).toBe("share");
  });

  it("shows nothing when a modal was already used this session", () => {
    expect(
      pickSummaryModal({ prefs: EMPTY_PROMPT_PREFS, completedRuns: 3, nowMs: NOW, hasShareCard: true, sessionModalUsed: true }),
    ).toBeNull();
  });
});
