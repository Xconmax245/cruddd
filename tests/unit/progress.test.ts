import { describe, expect, it } from "vitest";
import {
  computeExamPlan,
  computeScoreboard,
  computeStreak,
  computeWeakTopics,
} from "@/backend/core/progress";

describe("scoreboard", () => {
  const runs = [
    { id: "r1", pack_ref: "pack:a", started_at: "2026-01-01T10:00:00Z", finished_at: "2026-01-01T10:05:00Z" },
    { id: "r2", pack_ref: "pack:a", started_at: "2026-01-02T10:00:00Z", finished_at: "2026-01-02T10:03:00Z" },
    { id: "r3", pack_ref: "pack:b", started_at: "2026-01-03T10:00:00Z", finished_at: null },
  ];
  const attempts = [
    { run_id: "r1", pack_ref: "pack:a", strict_correct: true, overridden: false, answered_at: "2026-01-01T10:01:00Z" },
    { run_id: "r1", pack_ref: "pack:a", strict_correct: false, overridden: false, answered_at: "2026-01-01T10:02:00Z" },
    { run_id: "r2", pack_ref: "pack:a", strict_correct: true, overridden: false, answered_at: "2026-01-02T10:01:00Z" },
    { run_id: "r2", pack_ref: "pack:a", strict_correct: false, overridden: true, answered_at: "2026-01-02T10:02:00Z" },
    { run_id: "r3", pack_ref: "pack:b", strict_correct: true, overridden: false, answered_at: "2026-01-03T10:01:00Z" },
  ];

  it("counts runs, answered cards and both accuracies", () => {
    const sb = computeScoreboard(runs, attempts);
    expect(sb.runs).toBe(2); // r3 is unfinished
    expect(sb.cardsAnswered).toBe(5);
    expect(sb.strictCorrect).toBe(3);
    expect(sb.overriddenCorrect).toBe(4);
    expect(sb.strictAccuracy).toBeCloseTo(3 / 5);
    expect(sb.accuracy).toBeCloseTo(4 / 5);
  });

  it("finds the best run per pack by strict score, then overridden, then time", () => {
    const sb = computeScoreboard(runs, attempts);
    const best = sb.bestRunPerPack.find((b) => b.pack_ref === "pack:a");
    // r1: 1 strict of 2; r2: 1 strict of 2 but 2 overridden -> r2 wins.
    expect(best?.run_id).toBe("r2");
    expect(best?.strictCorrect).toBe(1);
    expect(best?.overriddenCorrect).toBe(2);
  });

  it("returns zeroed figures with no attempts", () => {
    const sb = computeScoreboard([], []);
    expect(sb).toEqual({
      runs: 0,
      cardsAnswered: 0,
      strictCorrect: 0,
      overriddenCorrect: 0,
      accuracy: 0,
      strictAccuracy: 0,
      bestRunPerPack: [],
    });
  });
});

describe("weak topics", () => {
  it("ranks only topics with 5+ attempts and uses the last 20 attempts", () => {
    const attempts: Array<{ topic: string; strict_correct: boolean; overridden: boolean; answered_at: string }> = [];
    // Topic A: 25 attempts, all wrong except the last 20 (mostly correct) -> accuracy over last 20.
    for (let i = 0; i < 25; i += 1) {
      attempts.push({
        topic: "A",
        strict_correct: i >= 10, // last 15 are correct; first 5 of last-20 window (i=5..9) wrong
        overridden: false,
        answered_at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
      });
    }
    // Topic B: 5 attempts, 1 correct -> 0.2 accuracy (weakest).
    for (let i = 0; i < 5; i += 1) {
      attempts.push({
        topic: "B",
        strict_correct: i === 0,
        overridden: false,
        answered_at: new Date(Date.UTC(2026, 0, 2, 0, i)).toISOString(),
      });
    }
    // Topic C: only 4 attempts -> excluded.
    for (let i = 0; i < 4; i += 1) {
      attempts.push({ topic: "C", strict_correct: false, overridden: false, answered_at: new Date(Date.UTC(2026, 0, 3, 0, i)).toISOString() });
    }
    // Blank topics are ignored.
    attempts.push({ topic: "", strict_correct: false, overridden: false, answered_at: "2026-01-04T00:00:00Z" });

    const stats = computeWeakTopics(attempts);
    expect(stats.map((s) => s.topic)).toEqual(["B", "A"]);
    const a = stats.find((s) => s.topic === "A")!;
    expect(a.attempts).toBe(20);
    expect(a.overriddenCorrect).toBe(15);
    expect(a.accuracy).toBeCloseTo(0.75);
    const b = stats.find((s) => s.topic === "B")!;
    expect(b.attempts).toBe(5);
    expect(b.accuracy).toBeCloseTo(0.2);
  });

  it("counts overridden correct answers toward accuracy", () => {
    const attempts = Array.from({ length: 5 }, (_, i) => ({
      topic: "T",
      strict_correct: false,
      overridden: true,
      answered_at: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
    }));
    expect(computeWeakTopics(attempts)[0].accuracy).toBe(1);
  });
});

describe("streak calendar", () => {
  it("counts days with at least one non-blank answer using Lagos dates", () => {
    const streak = computeStreak(
      [
        // 23:30 UTC on 10 Jan = 00:30 on 11 Jan Lagos -> counts for 11 Jan.
        { typed: "nephron", answered_at: "2026-01-10T23:30:00Z" },
        { typed: "  ", answered_at: "2026-01-11T10:00:00Z" }, // blank, ignored
        { typed: "ilium", answered_at: "2026-01-12T10:00:00Z" },
        { typed: "x", answered_at: "2026-01-13T10:00:00Z" },
      ],
      "2026-01-13",
    );
    expect(streak.activeDates).toEqual(["2026-01-11", "2026-01-12", "2026-01-13"]);
    expect(streak.current).toBe(3);
    expect(streak.longest).toBe(3);
  });

  it("keeps the streak alive from yesterday but not from two days ago", () => {
    const attempts = [
      { typed: "a", answered_at: "2026-01-10T12:00:00Z" },
      { typed: "b", answered_at: "2026-01-11T12:00:00Z" },
    ];
    expect(computeStreak(attempts, "2026-01-12").current).toBe(2);
    expect(computeStreak(attempts, "2026-01-13").current).toBe(0);
    expect(computeStreak(attempts, "2026-01-13").longest).toBe(2);
  });

  it("handles no activity", () => {
    expect(computeStreak([], "2026-01-01")).toEqual({ current: 0, longest: 0, lastActive: null, activeDates: [] });
  });
});

describe("exam countdown", () => {
  const base = {
    date: "2026-01-10",
    today: "2026-01-01",
    pack_refs: ["pack:p1"],
    cards: [
      { id: "c1", pack_ref: "pack:p1" },
      { id: "c2", pack_ref: "pack:p1" },
      { id: "c3", pack_ref: "pack:p1" },
      { id: "c4", pack_ref: "pack:p1" },
      { id: "c5", pack_ref: "pack:p2" }, // not in scope
    ],
    examCreatedAt: "2025-12-30T00:00:00Z",
    reviewStates: [] as Array<{ card_ref: string; due_on: string }>,
  };

  it("computes remaining and daily target = ceil(remaining / days left), min 1", () => {
    const plan = computeExamPlan({
      ...base,
      correctSinceCreated: new Map([["c1", "2025-12-31T10:00:00Z"]]),
    });
    expect(plan.totalCards).toBe(4);
    expect(plan.unseenSinceCreated).toBe(3);
    expect(plan.remaining).toBe(3);
    expect(plan.daysLeft).toBe(9);
    expect(plan.dailyTarget).toBe(1); // ceil(3/9) = 1
    expect(plan.warnHighDaily).toBe(false);

    const plan2 = computeExamPlan({
      ...base,
      correctSinceCreated: new Map(),
      cards: Array.from({ length: 1001 }, (_, i) => ({ id: `c${i}`, pack_ref: "pack:p1" })),
    });
    expect(plan2.daysLeft).toBe(9);
    expect(plan2.dailyTarget).toBe(Math.ceil(1001 / 9));
    expect(plan2.warnHighDaily).toBe(true);
  });

  it("counts cards due as remaining, without double-counting unseen cards", () => {
    const plan = computeExamPlan({
      ...base,
      correctSinceCreated: new Map([
        ["c1", "2025-12-31T10:00:00Z"],
        ["c2", "2025-12-31T10:00:00Z"],
      ]),
      reviewStates: [
        { card_ref: "c1", due_on: "2026-01-01" }, // correct since creation, but due again -> remaining
        { card_ref: "c2", due_on: "2026-01-05" }, // correct since creation, not due -> done
        { card_ref: "c3", due_on: "2026-01-01" }, // unseen and due -> counted once
        { card_ref: "c4", due_on: "2026-01-05" }, // unseen, not due -> counted once
        { card_ref: "c5", due_on: "2026-01-01" }, // out of scope
      ],
    });
    expect(plan.dueCount).toBe(2); // c1, c3
    expect(plan.unseenSinceCreated).toBe(2); // c3, c4
    expect(plan.remaining).toBe(3); // c1 (due again), c3, c4
  });

  it("does not count correct answers from before the exam was created", () => {
    const plan = computeExamPlan({
      ...base,
      correctSinceCreated: new Map([["c1", "2025-12-01T10:00:00Z"]]),
    });
    expect(plan.unseenSinceCreated).toBe(4);
    expect(plan.remaining).toBe(4);
  });

  it("archives after the exam date and targets zero on exam day", () => {
    const after = computeExamPlan({ ...base, today: "2026-01-11", correctSinceCreated: new Map() });
    expect(after.archived).toBe(true);
    expect(after.dailyTarget).toBe(0);
    const onDay = computeExamPlan({ ...base, today: "2026-01-10", correctSinceCreated: new Map() });
    expect(onDay.archived).toBe(false);
    expect(onDay.dailyTarget).toBe(0);
  });

  it("tracks today's progress against the daily target", () => {
    const plan = computeExamPlan({
      ...base,
      correctSinceCreated: new Map(),
      answeredToday: new Set(["c1"]),
    });
    expect(plan.completedToday).toBe(1);
    expect(plan.remainingToday).toBe(0);
  });
});
