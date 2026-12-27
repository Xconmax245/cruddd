/**
 * Study-run flow (BUILD_DIRECTIVE §5). A pure, framework-free state machine
 * shared by the study UI, offline queue and tests.
 *
 * Flow: card -> type -> (confidence for signed-in) -> submit -> result with
 * correct answer and source -> next. Timer is timestamp-based, so background
 * tabs never pause it. Interrupted runs can resume from persisted state.
 */

import { isTimedOut, remainingMs } from "./study";
import { gradeCard } from "./grade";
import type { ChallengeSnapshot, Confidence, PackMode, RunSettings } from "./types";

export type RunPhase = "question" | "result" | "finished";

export interface RunItem {
  /** For private/library runs this is the card id; for challenges the frozen item id. */
  card_ref: string;
  question: string;
  answer: string;
  alternatives: string[];
  source: string;
  topic: string;
  type: "text" | "picture";
  reversible: boolean;
  image_path?: string | null;
}

export interface AttemptRecord {
  card_ref: string;
  typed: string;
  strict_correct: boolean;
  overridden: boolean;
  confidence: Confidence | null;
  duration_ms: number;
  answered_at: string;
  timed_out: boolean;
  /** Display-only source/topic captured at answer time. */
  source: string;
  topic: string;
  correct_answer: string;
}

export interface RunState {
  runId: string | null;
  mode: PackMode;
  settings: RunSettings;
  items: RunItem[];
  index: number;
  phase: RunPhase;
  /** Epoch ms when the current card became visible. */
  cardShownAt: number;
  /** Epoch ms when the run began. */
  startedAt: number;
  attempts: AttemptRecord[];
  /** Current typed text, persisted on interrupt. */
  draft: string;
  /** Current confidence selection for signed-in users. */
  confidence: Confidence | null;
}

export interface RunSummary {
  total: number;
  strictCorrect: number;
  overriddenCorrect: number;
  missed: number;
  strictAccuracy: number;
  overriddenAccuracy: number;
  durationMs: number;
  misses: AttemptRecord[];
}

export function createRunState(params: {
  runId: string | null;
  settings: RunSettings;
  items: RunItem[];
  now: number;
}): RunState {
  return {
    runId: params.runId,
    mode: params.settings.mode,
    settings: params.settings,
    items: params.items,
    index: 0,
    phase: params.items.length === 0 ? "finished" : "question",
    cardShownAt: params.now,
    startedAt: params.now,
    attempts: [],
    draft: "",
    confidence: null,
  };
}

export function currentItem(state: RunState): RunItem | null {
  return state.items[state.index] ?? null;
}

export function isTimedOutNow(state: RunState, now: number): boolean {
  return isTimedOut(state.cardShownAt, now, state.settings.timer_seconds);
}

export function timeLeftMs(state: RunState, now: number): number | null {
  return remainingMs(state.cardShownAt, now, state.settings.timer_seconds);
}

/**
 * Submit the current card. Signed-in users pass confidence ("sure" or
 * "guessing"); guests submit with the single Submit button (no confidence).
 * Submitting after the deadline is a timeout and counts as missed.
 */
export function submitCurrent(
  state: RunState,
  params: {
    typed: string;
    confidence: Confidence | null;
    now: number;
    /** Guests have no confidence selector. */
    signedIn: boolean;
  },
): RunState {
  if (state.phase !== "question") return state;
  const item = currentItem(state);
  if (!item) return { ...state, phase: "finished" };

  const timedOut = isTimedOut(state.cardShownAt, params.now, state.settings.timer_seconds);
  const typed = params.typed ?? "";
  const strict = !timedOut && typed.trim() !== "" && gradeCard(typed, item, state.mode);
  const confidence = params.signedIn ? params.confidence : null;
  const capMs = state.settings.timer_seconds !== null ? state.settings.timer_seconds * 1000 : Number.MAX_SAFE_INTEGER;

  const attempt: AttemptRecord = {
    card_ref: item.card_ref,
    typed,
    strict_correct: strict,
    overridden: false,
    confidence,
    duration_ms: Math.max(0, Math.min(params.now - state.cardShownAt, capMs)),
    answered_at: new Date(params.now).toISOString(),
    timed_out: timedOut,
    source: item.source,
    topic: item.topic,
    correct_answer: state.mode === "reverse" ? item.question : item.answer,
  };

  return { ...state, phase: "result", attempts: [...state.attempts, attempt], draft: typed, confidence };
}

/**
 * "I was right": stores an override separately from the strict result. Only
 * for signed-in users; a timed-out card is a miss and cannot be overridden
 * into a correct answer (the timeout counts as missed).
 */
export function overrideCurrent(state: RunState, params: { signedIn: boolean }): RunState {
  if (state.phase !== "result" || !params.signedIn) return state;
  const lastIndex = state.attempts.length - 1;
  const last = state.attempts[lastIndex];
  if (!last || last.timed_out) return state;
  const attempts = state.attempts.slice();
  attempts[lastIndex] = { ...last, overridden: true };
  return { ...state, attempts };
}

/** Move to the next card, or finish. */
export function nextCard(state: RunState, now: number): RunState {
  if (state.phase !== "result") return state;
  const nextIndex = state.index + 1;
  if (nextIndex >= state.items.length) {
    return { ...state, phase: "finished", draft: "", confidence: null };
  }
  return { ...state, index: nextIndex, phase: "question", cardShownAt: now, draft: "", confidence: null };
}

/** Retry misses: build a new run containing only missed cards (wrong or timed out). */
export function buildRetryRun(state: RunState): { settings: RunSettings; items: RunItem[] } {
  const missedRefs = new Set(
    state.attempts.filter((a) => !a.strict_correct && !a.overridden).map((a) => a.card_ref),
  );
  const items = state.items.filter((i) => missedRefs.has(i.card_ref));
  return { settings: { ...state.settings, order: "shuffled", count: items.length }, items };
}

export function summariseRun(state: RunState, finishedAt: number): RunSummary {
  const attempts = state.attempts;
  const strictCorrect = attempts.filter((a) => a.strict_correct).length;
  const overriddenCorrect = attempts.filter((a) => a.strict_correct || a.overridden).length;
  const total = state.items.length;
  const durationMs = Math.max(0, finishedAt - state.startedAt);
  return {
    total,
    strictCorrect,
    overriddenCorrect,
    missed: total - overriddenCorrect,
    strictAccuracy: total ? strictCorrect / total : 0,
    overriddenAccuracy: total ? overriddenCorrect / total : 0,
    durationMs,
    misses: attempts.filter((a) => !a.strict_correct && !a.overridden),
  };
}

/**
 * Restore an interrupted run from persisted state (resume support). The
 * original `cardShownAt` is kept so a timer that expired while the app was
 * backgrounded stays expired; the caller should simply re-render from the
 * returned state.
 */
export function resumeRunState(state: RunState): RunState {
  if (state.phase === "finished") return state;
  return { ...state };
}

/* ------------------------------------------------------------------ */
/* Challenge grading (server-side, no override)                        */
/* ------------------------------------------------------------------ */

export interface ChallengeGradeItem {
  card_ref: string;
  strict_correct: boolean;
  timed_out: boolean;
}

export interface ChallengeGrade {
  items: ChallengeGradeItem[];
  correct: number;
  total: number;
  duration_ms: number;
}

/**
 * Grade a challenge attempt on the server. Answers are shown only after the
 * run. Order is frozen at creation; first attempt only counts (enforced in DB).
 */
export function gradeChallengeAttempt(params: {
  snapshot: ChallengeSnapshot;
  settings: { mode: PackMode; timer_seconds: number | null };
  answers: Record<string, string>;
  item_ms?: Record<string, number>;
  durationMs: number;
  /** Client-reported start time, used to detect over-time answers when timing data exists. */
  startedAtMs?: number | null;
}): ChallengeGrade {
  const items: ChallengeGradeItem[] = params.snapshot.cards.map((card) => {
    const typed = params.answers[card.id] ?? "";
    const itemMs = params.item_ms?.[card.id];
    const timedOut =
      params.settings.timer_seconds !== null && typeof itemMs === "number" && itemMs >= params.settings.timer_seconds * 1000;
    const correct = !timedOut && typed.trim() !== "" && gradeCard(typed, card, params.settings.mode);
    return { card_ref: card.id, strict_correct: correct, timed_out: timedOut };
  });
  const correct = items.filter((i) => i.strict_correct).length;
  return { items, correct, total: items.length, duration_ms: Math.max(0, params.durationMs) };
}

/** Rank by correct count (desc), then total time (asc). */
export function rankChallengeAttempts<T extends { score: number; duration_ms: number }>(attempts: readonly T[]): T[] {
  return attempts.slice().sort((a, b) => {
    if (a.score !== b.score) return b.score - a.score;
    if (a.duration_ms !== b.duration_ms) return a.duration_ms - b.duration_ms;
    return 0;
  });
}
