import { describe, expect, it } from "vitest";
import { computeLeaderboard, computeXp, levelForXp, signInXp, xpForLevel, type XpInput } from "@/backend/core/xp";

describe("levels", () => {
  it("starts at level 1 and climbs with triangular thresholds", () => {
    expect(xpForLevel(1)).toBe(0);
    expect(xpForLevel(2)).toBe(100);
    expect(xpForLevel(3)).toBe(300);
    expect(levelForXp(0)).toMatchObject({ level: 1, title: "Starter", floor: 0, next: 100, progress: 0 });
    expect(levelForXp(99).level).toBe(1);
    expect(levelForXp(100)).toMatchObject({ level: 2, title: "Regular", progress: 0 });
    expect(levelForXp(200).progress).toBeCloseTo(0.5);
    expect(levelForXp(99999).title).toBe("Legend");
  });
});

describe("signInXp", () => {
  it("awards 10 per day plus a capped consecutive bonus", () => {
    const s = signInXp(["2026-12-27", "2026-12-28", "2026-12-29"], "2026-12-29");
    // 10 + 12 + 14
    expect(s.xp).toBe(36);
    expect(s.bonusXp).toBe(6);
    expect(s.days).toBe(3);
    expect(s.currentStreak).toBe(3);
    expect(s.longestStreak).toBe(3);
  });

  it("deduplicates days, breaks streaks across gaps and caps the bonus", () => {
    const days = ["2026-12-01", "2026-12-01", "2026-12-02", "2026-12-10"];
    const s = signInXp(days, "2026-12-10");
    expect(s.days).toBe(3);
    expect(s.xp).toBe(10 + 12 + 10);
    expect(s.currentStreak).toBe(1);
    expect(s.longestStreak).toBe(2);
    // A 30-day streak: bonus caps at 20 per day after day 11.
    const long = Array.from({ length: 30 }, (_, i) => {
      const d = new Date(Date.UTC(2026, 0, 1 + i));
      return d.toISOString().slice(0, 10);
    });
    const l = signInXp(long, "2026-01-30");
    expect(l.currentStreak).toBe(30);
    expect(l.xp).toBe(10 * 30 + (2 + 4 + 6 + 8 + 10 + 12 + 14 + 16 + 18 + 20 * 20));
  });

  it("keeps yesterday's streak alive but not older ones", () => {
    expect(signInXp(["2026-12-27", "2026-12-28"], "2026-12-29").currentStreak).toBe(2);
    expect(signInXp(["2026-12-26", "2026-12-27"], "2026-12-29").currentStreak).toBe(0);
  });
});

function input(over: Partial<XpInput> = {}): XpInput {
  return {
    userId: "u1",
    name: "Ada",
    createdAt: "2026-12-01T10:00:00Z",
    lastSignInAt: null,
    signInDays: [],
    completedRuns: 0,
    strictCorrect: 0,
    overrideCorrect: 0,
    challengeScores: [],
    challengesCreated: 0,
    packsCreated: 0,
    libraryApproved: 0,
    ...over,
  };
}

describe("computeXp", () => {
  it("sums every source and falls back to creation/last sign-in days without a ledger", () => {
    const r = computeXp(
      input({
        lastSignInAt: "2026-12-28T08:00:00Z",
        completedRuns: 2,
        strictCorrect: 5,
        overrideCorrect: 1,
        challengeScores: [{ score: 3 }, { score: 1 }],
        challengesCreated: 2,
        packsCreated: 3,
        libraryApproved: 1,
      }),
      "2026-12-28",
    );
    expect(r.breakdown.signInDays).toBe(2);
    expect(r.breakdown.signInXp).toBe(20);
    expect(r.breakdown.studySessionXp).toBe(40);
    expect(r.breakdown.answerXp).toBe(11);
    expect(r.breakdown.challengeXp).toBe(30 + 12);
    expect(r.breakdown.createdXp).toBe(10);
    expect(r.breakdown.packXp).toBe(15);
    expect(r.breakdown.libraryXp).toBe(25);
    expect(r.xp).toBe(20 + 40 + 11 + 42 + 10 + 15 + 25);
  });

  it("uses ledger days when present and caps farm-able sources", () => {
    const r = computeXp(
      input({
        createdAt: null,
        signInDays: ["2026-12-27", "2026-12-28"],
        challengesCreated: 500,
        packsCreated: 500,
        libraryApproved: 500,
      }),
      "2026-12-28",
    );
    expect(r.breakdown.signInDays).toBe(2);
    expect(r.breakdown.challengesCreated).toBe(20);
    expect(r.breakdown.packsCreated).toBe(20);
    expect(r.breakdown.libraryApproved).toBe(10);
  });
});

describe("computeLeaderboard", () => {
  it("ranks by xp then strict answers and flags the viewer", () => {
    const board = computeLeaderboard(
      [
        input({ userId: "a", name: "Ada", strictCorrect: 10 }), // 20 xp
        input({ userId: "b", name: "Bola", completedRuns: 2 }), // 40 xp
        input({ userId: "c", name: "Chidi", strictCorrect: 10, completedRuns: 1 }), // 20+20 = 40, ties Bola but has more strict
      ],
      "a",
      "2026-12-28",
    );
    expect(board.rows.map((r) => r.name)).toEqual(["Chidi", "Bola", "Ada"]);
    expect(board.rows.map((r) => r.rank)).toEqual([1, 2, 3]);
    expect(board.me?.rank).toBe(3);
    expect(board.rows[0].is_me).toBe(false);
    expect(board.total_players).toBe(3);
  });
});
