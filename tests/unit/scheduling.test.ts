import { describe, expect, it } from "vitest";
import {
  addDays,
  diffDays,
  isIsoDate,
  lagosDateOf,
  lagosDayRange,
  lagosMidnightInstant,
} from "@/backend/core/dates";
import {
  applyReviewEvent,
  isDue,
  isEligibleNextRun,
  replayReviewEvents,
  type ReviewState,
} from "@/backend/core/scheduling";

describe("Lagos dates", () => {
  it("uses Lagos midnight (UTC+1), not UTC midnight", () => {
    // 23:30 UTC on 10 Jan is 00:30 on 11 Jan in Lagos.
    expect(lagosDateOf("2026-01-10T23:30:00Z")).toBe("2026-01-11");
    // 22:59 UTC is still 23:59 on 10 Jan in Lagos.
    expect(lagosDateOf("2026-01-10T22:59:59Z")).toBe("2026-01-10");
    // 00:00 WAT is 23:00 UTC the previous day.
    expect(lagosMidnightInstant("2026-01-11").toISOString()).toBe("2026-01-10T23:00:00.000Z");
  });

  it("handles a leap-year boundary", () => {
    expect(lagosDateOf("2028-02-28T23:00:00Z")).toBe("2028-02-29");
    expect(lagosDateOf("2028-02-29T22:59:59Z")).toBe("2028-02-29");
    expect(lagosDateOf("2028-02-29T23:00:00Z")).toBe("2028-03-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2028-02-28", 2)).toBe("2028-03-01");
  });

  it("validates ISO dates", () => {
    expect(isIsoDate("2026-01-01")).toBe(true);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("01-01-2026")).toBe(false);
    expect(isIsoDate("2026-1-1")).toBe(false);
  });

  it("builds day ranges that start at Lagos midnight", () => {
    const { start, end } = lagosDayRange("2026-03-01");
    expect(start.toISOString()).toBe("2026-02-28T23:00:00.000Z");
    expect(end.toISOString()).toBe("2026-03-01T23:00:00.000Z");
    expect(diffDays("2026-03-01", "2026-03-03")).toBe(2);
  });
});

describe("spaced review scheduling", () => {
  const day = "2026-05-10";

  it("first correct on a new card advances to stage 1, due in 3 days", () => {
    const s = applyReviewEvent("c1", null, { correct: true, day });
    expect(s.stage).toBe(1);
    expect(s.due_on).toBe("2026-05-13");
    expect(s.in_mistake_deck).toBe(false);
    expect(s.correct_days).toEqual([day]);
  });

  it("advances 3, 7, 14 and stays at 14", () => {
    let s: ReviewState | null = null;
    s = applyReviewEvent("c1", s, { correct: true, day: "2026-05-01" });
    expect(s.due_on).toBe("2026-05-04");
    s = applyReviewEvent("c1", s, { correct: true, day: "2026-05-04" });
    expect(s.stage).toBe(2);
    expect(s.due_on).toBe("2026-05-11");
    s = applyReviewEvent("c1", s, { correct: true, day: "2026-05-11" });
    expect(s.stage).toBe(3);
    expect(s.due_on).toBe("2026-05-25");
    s = applyReviewEvent("c1", s, { correct: true, day: "2026-05-25" });
    expect(s.stage).toBe(3);
    expect(s.due_on).toBe("2026-06-08");
  });

  it("correct before due does not change stage or due date", () => {
    const start = applyReviewEvent("c1", null, { correct: true, day: "2026-05-01" });
    const early = applyReviewEvent("c1", start, { correct: true, day: "2026-05-02" });
    expect(early.stage).toBe(1);
    expect(early.due_on).toBe("2026-05-04");
    // Still records the distinct correct day for mistake-deck clearing.
    expect(early.correct_days).toEqual(["2026-05-01", "2026-05-02"]);
  });

  it("a miss resets to stage 0, due tomorrow, and enters the mistake deck", () => {
    let s = applyReviewEvent("c1", null, { correct: true, day: "2026-05-01" });
    s = applyReviewEvent("c1", s, { correct: true, day: "2026-05-04" });
    expect(s.stage).toBe(2);
    s = applyReviewEvent("c1", s, { correct: false, day: "2026-05-12" });
    expect(s.stage).toBe(0);
    expect(s.due_on).toBe("2026-05-13");
    expect(s.in_mistake_deck).toBe(true);
    expect(s.correct_days).toEqual([]);
    expect(isEligibleNextRun(s)).toBe(true);
  });

  it("a miss on an unseen card creates stage 0 state due tomorrow", () => {
    const s = applyReviewEvent("c1", null, { correct: false, day });
    expect(s.stage).toBe(0);
    expect(s.due_on).toBe("2026-05-11");
    expect(s.in_mistake_deck).toBe(true);
  });

  it("leaves the mistake deck after correct answers on 2 different days, never on the same day twice", () => {
    let s = applyReviewEvent("c1", null, { correct: false, day: "2026-05-10" });
    expect(s.in_mistake_deck).toBe(true);
    // Two correct answers on the same day count once.
    s = applyReviewEvent("c1", s, { correct: true, day: "2026-05-11" });
    expect(s.in_mistake_deck).toBe(true);
    expect(s.stage).toBe(1); // due 2026-05-11 -> on time, advances
    s = applyReviewEvent("c1", s, { correct: true, day: "2026-05-11" });
    expect(s.in_mistake_deck).toBe(true);
    // A second different day clears it.
    s = applyReviewEvent("c1", s, { correct: true, day: "2026-05-12" });
    expect(s.in_mistake_deck).toBe(false);
  });

  it("a later miss re-enters the mistake deck and resets the day count", () => {
    let s = applyReviewEvent("c1", null, { correct: false, day: "2026-05-10" });
    s = applyReviewEvent("c1", s, { correct: true, day: "2026-05-11" });
    s = applyReviewEvent("c1", s, { correct: true, day: "2026-05-12" });
    expect(s.in_mistake_deck).toBe(false);
    s = applyReviewEvent("c1", s, { correct: false, day: "2026-05-20" });
    expect(s.in_mistake_deck).toBe(true);
    expect(s.correct_days).toEqual([]);
    s = applyReviewEvent("c1", s, { correct: true, day: "2026-05-21" });
    expect(s.in_mistake_deck).toBe(true);
  });

  it("schedules across Lagos midnight correctly", () => {
    // Answered 23:30 UTC on 10 May = 00:30 on 11 May in Lagos.
    const answeredAt = "2026-05-10T23:30:00Z";
    const answerDay = lagosDateOf(answeredAt);
    expect(answerDay).toBe("2026-05-11");
    const s = applyReviewEvent("c1", null, { correct: false, day: answerDay });
    expect(s.due_on).toBe("2026-05-12");
    // 22:30 UTC on 10 May is still 10 May in Lagos -> due 11 May.
    const earlyDay = lagosDateOf("2026-05-10T22:30:00Z");
    expect(earlyDay).toBe("2026-05-10");
    expect(applyReviewEvent("c1", null, { correct: false, day: earlyDay }).due_on).toBe("2026-05-11");
  });

  it("isDue compares due_on against the Lagos day", () => {
    const s = applyReviewEvent("c1", null, { correct: true, day: "2026-05-10" });
    expect(isDue(s, "2026-05-12")).toBe(false);
    expect(isDue(s, "2026-05-13")).toBe(true);
    expect(isDue(s, "2026-05-14")).toBe(true);
    expect(isDue(null, "2026-05-14")).toBe(false);
  });

  it("replays events chronologically", () => {
    const s = replayReviewEvents("c1", [
      { correct: false, day: "2026-05-10" },
      { correct: true, day: "2026-05-11" },
      { correct: true, day: "2026-05-12" },
    ]);
    expect(s?.in_mistake_deck).toBe(false);
    expect(s?.stage).toBe(1);
  });
});
