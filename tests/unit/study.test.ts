import { describe, expect, it } from "vitest";
import {
  effectiveOrder,
  eligibleForMode,
  isTimedOut,
  isValidTimerSeconds,
  mulberry32,
  orderBucket,
  orderCardsByPriority,
  remainingMs,
  selectRunCards,
  shuffle,
} from "@/backend/core/study";
import {
  buildRetryRun,
  createRunState,
  currentItem,
  gradeChallengeAttempt,
  nextCard,
  overrideCurrent,
  rankChallengeAttempts,
  resumeRunState,
  submitCurrent,
  summariseRun,
  timeLeftMs,
  type RunItem,
} from "@/backend/core/run-engine";

const items: RunItem[] = [
  { card_ref: "c1", question: "Q1?", answer: "A1", alternatives: ["alt1"], source: "S1", topic: "T", type: "text", reversible: true },
  { card_ref: "c2", question: "Q2?", answer: "A2", alternatives: [], source: "S2", topic: "T", type: "text", reversible: true },
  { card_ref: "c3", question: "Q3?", answer: "A3", alternatives: [], source: "S3", topic: "T", type: "text", reversible: false },
];

describe("priority order", () => {
  const day = "2026-02-01";
  const now = "2026-01-31T10:00:00Z";

  it("classifies sure-but-wrong, other mistakes, due, new and the rest", () => {
    expect(orderBucket({ card_ref: "a", review_state: null, last_attempt: { confidence: "sure", strict_correct: false, overridden: false, answered_at: now } }, day)).toBe("sure_wrong");
    expect(orderBucket({ card_ref: "a", review_state: null, last_attempt: { confidence: "guessing", strict_correct: false, overridden: false, answered_at: now } }, day)).toBe("new");
    expect(orderBucket({ card_ref: "a", review_state: { stage: 0, due_on: "2026-02-02", in_mistake_deck: true }, last_attempt: null }, day)).toBe("other_mistake");
    expect(orderBucket({ card_ref: "a", review_state: { stage: 1, due_on: "2026-02-01", in_mistake_deck: false }, last_attempt: null }, day)).toBe("due");
    expect(orderBucket({ card_ref: "a", review_state: null, last_attempt: null }, day)).toBe("new");
    expect(orderBucket({ card_ref: "a", review_state: { stage: 2, due_on: "2026-02-10", in_mistake_deck: false }, last_attempt: null }, day)).toBe("rest");
  });

  it("treats an overridden miss as not a mistake", () => {
    expect(
      orderBucket(
        {
          card_ref: "a",
          review_state: { stage: 1, due_on: "2026-02-04", in_mistake_deck: false },
          last_attempt: { confidence: "sure", strict_correct: false, overridden: true, answered_at: now },
        },
        day,
      ),
    ).toBe("rest");
  });

  it("orders cards sure-but-wrong > other mistakes > due > new > rest", () => {
    const ordered = orderCardsByPriority(
      [
        { card_ref: "rest", review_state: { stage: 2, due_on: "2026-02-10", in_mistake_deck: false }, last_attempt: null },
        { card_ref: "new", review_state: null, last_attempt: null },
        { card_ref: "due", review_state: { stage: 1, due_on: "2026-02-01", in_mistake_deck: false }, last_attempt: null },
        { card_ref: "mistake", review_state: { stage: 0, due_on: "2026-02-02", in_mistake_deck: true }, last_attempt: { confidence: "guessing", strict_correct: false, overridden: false, answered_at: now } },
        { card_ref: "sure", review_state: { stage: 0, due_on: "2026-02-02", in_mistake_deck: true }, last_attempt: { confidence: "sure", strict_correct: false, overridden: false, answered_at: now } },
      ],
      day,
    );
    expect(ordered.map((o) => o.card_ref)).toEqual(["sure", "mistake", "due", "new", "rest"]);
  });

  it("guests always get shuffled order", () => {
    expect(effectiveOrder("priority", false)).toBe("shuffled");
    expect(effectiveOrder("priority", true)).toBe("priority");
  });

  it("shuffles deterministically from a seed and selects the requested count", () => {
    const a = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], mulberry32(42));
    const b = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], mulberry32(42));
    expect(a).toEqual(b);
    expect(a.slice().sort((x, y) => x - y)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

    const picked = selectRunCards(
      Array.from({ length: 10 }, (_, i) => ({ card_ref: `c${i}`, review_state: null, last_attempt: null })),
      { order: "shuffled", count: 4 },
      day,
      mulberry32(7),
    );
    expect(picked).toHaveLength(4);
  });
});

describe("reverse-mode eligibility", () => {
  it("offers only reversible text cards in reverse mode", () => {
    const cards = [
      { id: "1", type: "text" as const, reversible: true },
      { id: "2", type: "text" as const, reversible: false },
      { id: "3", type: "picture" as const, reversible: true },
    ];
    expect(eligibleForMode(cards, "reverse").map((c) => c.id)).toEqual(["1"]);
    expect(eligibleForMode(cards, "normal")).toHaveLength(3);
  });
});

describe("timers", () => {
  it("validates presets, custom range and off", () => {
    expect(isValidTimerSeconds(null)).toBe(true);
    expect(isValidTimerSeconds(15)).toBe(true);
    expect(isValidTimerSeconds(30)).toBe(true);
    expect(isValidTimerSeconds(60)).toBe(true);
    expect(isValidTimerSeconds(45)).toBe(true);
    expect(isValidTimerSeconds(4)).toBe(false);
    expect(isValidTimerSeconds(601)).toBe(false);
    expect(isValidTimerSeconds(15.5)).toBe(false);
  });

  it("is based on timestamps so backgrounding does not pause it", () => {
    const start = 1_000_000;
    expect(remainingMs(start, start + 10_000, 30)).toBe(20_000);
    // Tab backgrounded for two minutes: the timer has expired.
    expect(remainingMs(start, start + 120_000, 30)).toBe(0);
    expect(remainingMs(start, start + 120_000, null)).toBeNull();
    expect(isTimedOut(start, start + 29_999, 30)).toBe(false);
    expect(isTimedOut(start, start + 30_000, 30)).toBe(true);
    expect(isTimedOut(start, start + 999_999, null)).toBe(false);
  });
});

describe("study run flow", () => {
  const settings = { mode: "normal" as const, order: "shuffled" as const, count: 3, timer_seconds: null };
  const t0 = Date.UTC(2026, 0, 1, 10, 0, 0);

  it("grades, records confidence for signed-in users and supports overrides", () => {
    let s = createRunState({ runId: "r1", settings, items, now: t0 });
    expect(currentItem(s)?.card_ref).toBe("c1");

    // Signed-in: wrong answer marked "sure" -> strict false.
    s = submitCurrent(s, { typed: "Nope", confidence: "sure", now: t0 + 2000, signedIn: true });
    expect(s.phase).toBe("result");
    expect(s.attempts[0]).toMatchObject({ strict_correct: false, overridden: false, confidence: "sure", duration_ms: 2000 });
    expect(s.attempts[0].correct_answer).toBe("A1");

    // "I was right" stores an override separately from the strict result.
    s = overrideCurrent(s, { signedIn: true });
    expect(s.attempts[0]).toMatchObject({ strict_correct: false, overridden: true });
    expect(s.attempts[0].strict_correct).toBe(false);

    s = nextCard(s, t0 + 3000);
    // Case/space/punctuation-insensitive exact match (" A2. " -> "a2").
    s = submitCurrent(s, { typed: " A2. ", confidence: null, now: t0 + 5000, signedIn: true });
    expect(s.attempts[1]).toMatchObject({ strict_correct: true, confidence: null });
  });

  it("accepts any alternative answer in normal mode", () => {
    let s = createRunState({ runId: "r1b", settings: { ...settings, count: 1 }, items: [items[0]], now: t0 });
    s = submitCurrent(s, { typed: "ALT1.", confidence: "guessing", now: t0 + 1000, signedIn: true });
    expect(s.attempts[0]).toMatchObject({ strict_correct: true, confidence: "guessing" });
  });

  it("guests have one Submit button and no confidence or override", () => {
    let s = createRunState({ runId: null, settings, items, now: t0 });
    s = submitCurrent(s, { typed: "wrong", confidence: "sure", now: t0 + 1000, signedIn: false });
    expect(s.attempts[0].confidence).toBeNull();
    s = overrideCurrent(s, { signedIn: false });
    expect(s.attempts[0].overridden).toBe(false);
  });

  it("timeout counts as missed even if the typed text is correct", () => {
    let s = createRunState({ runId: "r2", settings: { ...settings, timer_seconds: 15 }, items, now: t0 });
    expect(timeLeftMs(s, t0 + 5000)).toBe(10_000);
    s = submitCurrent(s, { typed: "A1", confidence: "sure", now: t0 + 15_000, signedIn: true });
    expect(s.attempts[0]).toMatchObject({ strict_correct: false, timed_out: true, duration_ms: 15_000 });
    // A timed-out card cannot be overridden into a correct answer.
    s = overrideCurrent(s, { signedIn: true });
    expect(s.attempts[0].overridden).toBe(false);
  });

  it("runs to completion, summarises, and builds a retry-misses run", () => {
    let s = createRunState({ runId: "r3", settings, items, now: t0 });
    s = submitCurrent(s, { typed: "A1", confidence: "sure", now: t0 + 1000, signedIn: true });
    s = nextCard(s, t0 + 2000);
    s = submitCurrent(s, { typed: "wrong", confidence: "guessing", now: t0 + 4000, signedIn: true });
    s = nextCard(s, t0 + 5000);
    // Reverse of a reversible card is not the default; normal mode expects the answer.
    s = submitCurrent(s, { typed: "", confidence: "guessing", now: t0 + 6000, signedIn: true });
    s = nextCard(s, t0 + 7000);
    expect(s.phase).toBe("finished");

    const summary = summariseRun(s, t0 + 8000);
    expect(summary).toMatchObject({ total: 3, strictCorrect: 1, overriddenCorrect: 1, missed: 2, durationMs: 8000 });
    expect(summary.misses.map((m) => m.card_ref)).toEqual(["c2", "c3"]);
    expect(summary.strictAccuracy).toBeCloseTo(1 / 3);

    const retry = buildRetryRun(s);
    expect(retry.items.map((i) => i.card_ref)).toEqual(["c2", "c3"]);
    expect(retry.settings.count).toBe(2);
  });

  it("reverse mode expects the question text", () => {
    const reverseSettings = { ...settings, mode: "reverse" as const, count: 1 };
    let s = createRunState({ runId: "r4", settings: reverseSettings, items: [items[0]], now: t0 });
    s = submitCurrent(s, { typed: "A1", confidence: "sure", now: t0 + 1000, signedIn: true });
    expect(s.attempts[0].strict_correct).toBe(false);
    expect(s.attempts[0].correct_answer).toBe("Q1?");
    s = nextCard(s, t0 + 2000);
    let s2 = createRunState({ runId: "r5", settings: reverseSettings, items: [items[0]], now: t0 });
    s2 = submitCurrent(s2, { typed: "q1", confidence: "sure", now: t0 + 1000, signedIn: true });
    expect(s2.attempts[0].strict_correct).toBe(true);
  });

  it("can resume an interrupted run without resetting the timer", () => {
    let s = createRunState({ runId: "r6", settings: { ...settings, timer_seconds: 30 }, items, now: t0 });
    s = { ...s, draft: "A" };
    const resumed = resumeRunState(s);
    expect(resumed.cardShownAt).toBe(t0);
    expect(resumed.draft).toBe("A");
    expect(timeLeftMs(resumed, t0 + 31_000)).toBe(0);
  });
});

describe("challenge grading", () => {
  const snapshot = {
    version: 1,
    title: "Cardio",
    course: "Medicine",
    cards: [
      { id: "x1", pack_ref: "pack:p", type: "text" as const, question: "Unit of kidney?", answer: "Nephron", alternatives: ["Renal tubule"], source: "", topic: "", reversible: false, image_id: null, image_path: null },
      { id: "x2", pack_ref: "pack:p", type: "text" as const, question: "Ion M+?", answer: "Na+", alternatives: [], source: "", topic: "", reversible: false, image_id: null, image_path: null },
      { id: "x3", pack_ref: "pack:p", type: "text" as const, question: "Bone of thigh?", answer: "Femur", alternatives: [], source: "", topic: "", reversible: false, image_id: null, image_path: null },
    ],
    image_paths: {},
  };

  it("grades on the server with no override and respects alternatives and symbols", () => {
    const grade = gradeChallengeAttempt({
      snapshot,
      settings: { mode: "normal", timer_seconds: null },
      answers: { x1: "renal tubule.", x2: "Na", x3: "Femur" },
      durationMs: 9000,
    });
    expect(grade.items.map((i) => i.strict_correct)).toEqual([true, false, true]);
    expect(grade.correct).toBe(2);
    expect(grade.total).toBe(3);
  });

  it("counts per-item time over the timer as a timeout", () => {
    const grade = gradeChallengeAttempt({
      snapshot,
      settings: { mode: "normal", timer_seconds: 15 },
      answers: { x1: "Nephron", x2: "Na+", x3: "Femur" },
      item_ms: { x1: 15000, x2: 1000, x3: 3000 },
      durationMs: 19000,
    });
    expect(grade.items[0]).toMatchObject({ strict_correct: false, timed_out: true });
    expect(grade.correct).toBe(2);
  });

  it("ranks by correct count, then total time", () => {
    const ranked = rankChallengeAttempts([
      { id: "a", score: 3, duration_ms: 20000 },
      { id: "b", score: 4, duration_ms: 30000 },
      { id: "c", score: 4, duration_ms: 25000 },
      { id: "d", score: 2, duration_ms: 5000 },
    ]);
    expect(ranked.map((r) => r.id)).toEqual(["c", "b", "a", "d"]);
  });
});
