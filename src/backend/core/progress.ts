/**
 * Progress analytics (BUILD_DIRECTIVE §6): exam countdown, weak topics,
 * streak calendar and scoreboards. Pure, Lagos-date aware, fully testable.
 */

import { addDays, diffDays, isIsoDate, lagosDateOf, type IsoDate } from "./dates";
import { effectiveCorrect } from "./grade";

/* ------------------------------------------------------------------ */
/* Scoreboard                                                          */
/* ------------------------------------------------------------------ */

export interface AttemptSummary {
  run_id: string;
  pack_ref: string;
  strict_correct: boolean;
  overridden: boolean;
  answered_at: string;
  topic?: string | null;
}

export interface Scoreboard {
  runs: number;
  cardsAnswered: number;
  strictCorrect: number;
  overriddenCorrect: number;
  /** 0..1 accuracy using overridden results (the scheduling figure). */
  accuracy: number;
  strictAccuracy: number;
  /** Best run per pack: highest strict score, then highest overridden score, then shortest duration. */
  bestRunPerPack: Array<{
    pack_ref: string;
    run_id: string;
    strictCorrect: number;
    overriddenCorrect: number;
    answered: number;
    durationMs: number;
  }>;
}

export interface RunForScoreboard {
  id: string;
  pack_ref: string;
  started_at: string;
  finished_at: string | null;
  card_refs?: readonly string[];
}

export function computeScoreboard(
  runs: readonly RunForScoreboard[],
  attempts: readonly AttemptSummary[],
): Scoreboard {
  const attemptsByRun = new Map<string, AttemptSummary[]>();
  for (const a of attempts) {
    const list = attemptsByRun.get(a.run_id);
    if (list) list.push(a);
    else attemptsByRun.set(a.run_id, [a]);
  }

  let strictCorrect = 0;
  let overriddenCorrect = 0;
  for (const a of attempts) {
    if (a.strict_correct) strictCorrect += 1;
    if (effectiveCorrect(a.strict_correct, a.overridden)) overriddenCorrect += 1;
  }

  // Only completed runs with at least one attempt count as runs.
  const completed = runs.filter((r) => r.finished_at !== null && (attemptsByRun.get(r.id)?.length ?? 0) > 0);

  const best = new Map<string, Scoreboard["bestRunPerPack"][number]>();
  for (const run of completed) {
    const runAttempts = attemptsByRun.get(run.id) ?? [];
    const candidate = {
      pack_ref: run.pack_ref,
      run_id: run.id,
      strictCorrect: runAttempts.filter((a) => a.strict_correct).length,
      overriddenCorrect: runAttempts.filter((a) => effectiveCorrect(a.strict_correct, a.overridden)).length,
      answered: runAttempts.length,
      durationMs: run.finished_at ? Math.max(0, new Date(run.finished_at).getTime() - new Date(run.started_at).getTime()) : 0,
    };
    const existing = best.get(run.pack_ref);
    if (!existing || isBetterRun(candidate, existing)) best.set(run.pack_ref, candidate);
  }

  return {
    runs: completed.length,
    cardsAnswered: attempts.length,
    strictCorrect,
    overriddenCorrect,
    accuracy: attempts.length ? overriddenCorrect / attempts.length : 0,
    strictAccuracy: attempts.length ? strictCorrect / attempts.length : 0,
    bestRunPerPack: Array.from(best.values()),
  };
}

export function isBetterRun(
  a: Pick<Scoreboard["bestRunPerPack"][number], "strictCorrect" | "overriddenCorrect" | "answered" | "durationMs">,
  b: Pick<Scoreboard["bestRunPerPack"][number], "strictCorrect" | "overriddenCorrect" | "answered" | "durationMs">,
): boolean {
  if (a.strictCorrect !== b.strictCorrect) return a.strictCorrect > b.strictCorrect;
  if (a.overriddenCorrect !== b.overriddenCorrect) return a.overriddenCorrect > b.overriddenCorrect;
  if (a.answered !== b.answered) return a.answered > b.answered;
  return a.durationMs < b.durationMs;
}

/* ------------------------------------------------------------------ */
/* Weak topics                                                         */
/* ------------------------------------------------------------------ */

export const WEAK_TOPIC_WINDOW = 20;
export const WEAK_TOPIC_MIN_ATTEMPTS = 5;

export interface TopicStat {
  topic: string;
  attempts: number;
  strictCorrect: number;
  overriddenCorrect: number;
  /** Accuracy over the last 20 attempts (overridden results). */
  accuracy: number;
}

/**
 * Weak topics: accuracy over the last 20 attempts per topic; rank only topics
 * with 5 or more attempts; show counts. `attempts` may be in any order; they
 * are sorted by answered_at before taking the window.
 */
export function computeWeakTopics(
  attempts: ReadonlyArray<{ topic?: string | null; strict_correct: boolean; overridden: boolean; answered_at: string }>,
): TopicStat[] {
  const byTopic = new Map<string, typeof attempts[number][]>();
  for (const a of attempts) {
    const topic = (a.topic ?? "").trim();
    if (!topic) continue;
    const list = byTopic.get(topic);
    if (list) list.push(a);
    else byTopic.set(topic, [a]);
  }

  const stats: TopicStat[] = [];
  for (const [topic, list] of byTopic) {
    const sorted = list
      .slice()
      .sort((a, b) => (a.answered_at < b.answered_at ? -1 : a.answered_at > b.answered_at ? 1 : 0));
    const windowed = sorted.slice(-WEAK_TOPIC_WINDOW);
    if (windowed.length < WEAK_TOPIC_MIN_ATTEMPTS) continue;
    const overriddenCorrect = windowed.filter((a) => effectiveCorrect(a.strict_correct, a.overridden)).length;
    const strictCorrect = windowed.filter((a) => a.strict_correct).length;
    stats.push({
      topic,
      attempts: windowed.length,
      strictCorrect,
      overriddenCorrect,
      accuracy: overriddenCorrect / windowed.length,
    });
  }

  stats.sort((a, b) => {
    if (a.accuracy !== b.accuracy) return a.accuracy - b.accuracy;
    if (a.attempts !== b.attempts) return b.attempts - a.attempts;
    return a.topic.localeCompare(b.topic);
  });
  return stats;
}

/* ------------------------------------------------------------------ */
/* Streak calendar                                                     */
/* ------------------------------------------------------------------ */

export interface StreakInfo {
  current: number;
  longest: number;
  /** Most recent active Lagos date, or null when there is no activity. */
  lastActive: IsoDate | null;
  activeDates: IsoDate[];
}

/**
 * A day counts when there is at least one non-blank answer, using Lagos dates
 * and the time answered. Computed from attempt data (not synced).
 * `today` is the Lagos date of "now".
 */
export function computeStreak(
  attempts: ReadonlyArray<{ typed: string | null; answered_at: string }>,
  today: IsoDate,
): StreakInfo {
  if (!isIsoDate(today)) throw new RangeError(`Invalid ISO date: ${today}`);
  const dates = new Set<IsoDate>();
  for (const a of attempts) {
    if (!a.typed || a.typed.trim() === "") continue;
    const d = new Date(a.answered_at);
    if (Number.isNaN(d.getTime())) continue;
    dates.add(lagosDateOf(d));
  }
  const sorted = Array.from(dates).sort();
  if (sorted.length === 0) return { current: 0, longest: 0, lastActive: null, activeDates: [] };

  let longest = 1;
  let run = 1;
  for (let i = 1; i < sorted.length; i += 1) {
    if (diffDays(sorted[i - 1], sorted[i]) === 1) run += 1;
    else run = 1;
    if (run > longest) longest = run;
  }

  // Current streak: active today, or active yesterday (the day is still open).
  const last = sorted[sorted.length - 1];
  const gap = diffDays(last, today);
  let current = 0;
  if (gap === 0 || gap === 1) {
    current = 1;
    for (let i = sorted.length - 1; i > 0; i -= 1) {
      if (diffDays(sorted[i - 1], sorted[i]) === 1) current += 1;
      else break;
    }
  }

  return { current, longest, lastActive: last, activeDates: sorted };
}

/* ------------------------------------------------------------------ */
/* Exam countdown                                                      */
/* ------------------------------------------------------------------ */

export const EXAM_DAILY_WARN_THRESHOLD = 100;

export interface ExamPlanInput {
  /** Exam date (Lagos calendar date). */
  date: IsoDate;
  /** Today's Lagos date. */
  today: IsoDate;
  /** Packs selected for the exam. */
  pack_refs: readonly string[];
  /** Cards that belong to the selected packs right now (including deleted cards until removed). */
  cards: ReadonlyArray<{ id: string; pack_ref: string }>;
  /**
   * Cards already answered correctly since the exam was created, keyed by card_ref,
   * with the instant of the latest such correct answer.
   */
  correctSinceCreated: ReadonlyMap<string, string>;
  examCreatedAt: string;
  /** Review states for the user's cards (for due count). */
  reviewStates: ReadonlyArray<{ card_ref: string; due_on: IsoDate }>;
  /** In-scope cards answered correctly today (Lagos date), for daily task progress. */
  answeredToday?: ReadonlySet<string>;
  /** Optional: whether the exam is archived (date passed). */
  archived?: boolean;
}

export interface ExamPlan {
  daysLeft: number;
  archived: boolean;
  totalCards: number;
  /** Not yet answered correctly since the exam was created (due cards included once). */
  remaining: number;
  dueCount: number;
  /** Cards not yet answered correctly since creation. */
  unseenSinceCreated: number;
  dailyTarget: number;
  /** True when daily target exceeds 100 (show a warning). */
  warnHighDaily: boolean;
  completedToday: number;
  remainingToday: number;
}

/**
 * Exam countdown math (BUILD_DIRECTIVE §6):
 *   daily target = ceiling(remaining cards / days left, minimum 1)
 *   remaining = not yet answered correctly since the exam was created, plus cards due.
 * Recalculated on every call (daily). Archived after the date.
 */
export function computeExamPlan(input: ExamPlanInput): ExamPlan {
  const daysLeftRaw = diffDays(input.today, input.date);
  const archived = input.archived === true || daysLeftRaw < 0;
  const packSet = new Set(input.pack_refs);
  const inScope = input.cards.filter((c) => packSet.has(c.pack_ref));
  const totalCards = inScope.length;

  const createdMs = new Date(input.examCreatedAt).getTime();
  const notYetCorrect = new Set<string>();
  for (const card of inScope) {
    const at = input.correctSinceCreated.get(card.id);
    if (!at) {
      notYetCorrect.add(card.id);
    } else {
      const t = new Date(at).getTime();
      if (Number.isNaN(t) || t < createdMs) notYetCorrect.add(card.id);
    }
  }

  const inScopeIds = new Set(inScope.map((c) => c.id));
  const dueSet = new Set<string>();
  for (const rs of input.reviewStates) {
    if (!inScopeIds.has(rs.card_ref)) continue;
    if (rs.due_on <= input.today) dueSet.add(rs.card_ref);
  }

  const remainingSet = new Set<string>([...notYetCorrect, ...dueSet]);
  const remaining = remainingSet.size;
  const daysLeft = Math.max(0, daysLeftRaw);
  const dailyTarget = archived || daysLeft === 0 ? 0 : Math.max(1, Math.ceil(remaining / daysLeft));

  const answeredToday = input.answeredToday ?? new Set<string>();
  let completedToday = 0;
  for (const id of answeredToday) {
    if (inScopeIds.has(id)) completedToday += 1;
  }

  return {
    daysLeft,
    archived,
    totalCards,
    remaining,
    dueCount: dueSet.size,
    unseenSinceCreated: notYetCorrect.size,
    dailyTarget,
    warnHighDaily: dailyTarget > EXAM_DAILY_WARN_THRESHOLD,
    completedToday,
    remainingToday: Math.max(0, dailyTarget - completedToday),
  };
}

/** Next date helper re-exported for planner UIs. */
export function examWeekDates(today: IsoDate, days: number): IsoDate[] {
  return Array.from({ length: Math.max(0, days) }, (_, i) => addDays(today, i + 1));
}
