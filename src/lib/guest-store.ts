import type { CardFields } from "@/backend/core/types";
import { addDays, lagosDateOf } from "@/backend/core/dates";
import { applyReviewEvent, type ReviewState } from "@/backend/core/scheduling";

export interface LocalMask {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  answer: string;
}

export interface LocalCard extends CardFields {
  id: string;
  type: "text" | "picture";
  reversible: boolean;
  updatedAt: string;
  /** Picture cards: the compressed data URL stored on this device. */
  imageDataUrl?: string;
  imageWidth?: number;
  imageHeight?: number;
  /** Picture cards: one answer box per highlighted region (fractions of image size). */
  masks?: LocalMask[];
}

export interface LocalPack {
  id: string;
  title: string;
  course: string;
  description: string;
  cards: LocalCard[];
  updatedAt: string;
}

export interface LocalAttempt {
  cardId: string;
  cardRef: string;
  packId: string;
  packTitle: string;
  mode: "normal" | "reverse";
  typed: string;
  strictCorrect: boolean;
  confidence: "sure" | "guessing" | null;
  timedOut: boolean;
  durationMs: number;
  answeredAt: string;
  question: string;
  answer: string;
  source: string;
  topic: string;
}

export interface LocalRun {
  id: string;
  packId: string;
  packTitle: string;
  mode: "normal" | "reverse";
  timerSeconds: number | null;
  cardCount: number;
  startedAt: string;
  finishedAt: string;
  strictScore: number;
  overriddenScore: number;
  answered: number;
  durationMs: number;
  /** True when the run covered every queued card. */
  completed: boolean;
}

export interface LocalExam {
  id: string;
  name: string;
  date: string;
  packIds: string[];
  createdAt: string;
  archivedAt: string | null;
}

export type Screen =
  | "home"
  | "packs"
  | "create"
  | "import"
  | "picture"
  | "library"
  | "progress"
  | "mistakes"
  | "night-before"
  | "settings"
  | "feedback"
  | "support"
  | "setup"
  | "study"
  | "summary"
  | "auth"
  | "change-password"
  | "challenges"
  | "challenge"
  | "leaderboard"
  | "review"
  | "reports"
  | "admin-users"
  | "admin-library"
  | "admin-feedback"
  | "admin-access-codes"
  | "admin-overview";

const STORAGE = {
  packs: "crudd.guest.packs.v1",
  attempts: "crudd.guest.attempts.v1",
  runs: "crudd.guest.runs.v1",
  review: "crudd.guest.review.v1",
  exams: "crudd.guest.exams.v1",
} as const;

const MAX_ATTEMPTS = 2000;
const MAX_RUNS = 300;

export function makeId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage quota full or unavailable, fail silently without crashing the UI.
  }
}

/* ------------------------------- packs ------------------------------- */

export function loadGuestPacks(): LocalPack[] {
  const parsed = readJson<unknown>(STORAGE.packs, []);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(
    (item): item is LocalPack =>
      typeof item === "object" &&
      item !== null &&
      typeof (item as LocalPack).id === "string" &&
      typeof (item as LocalPack).title === "string" &&
      Array.isArray((item as LocalPack).cards),
  );
}

export function saveGuestPacks(packs: LocalPack[]): void {
  writeJson(STORAGE.packs, packs);
}

/** Re-read from storage (used when a screen needs the freshest copy). */
export function reloadGuestPacks(): LocalPack[] {
  return loadGuestPacks();
}

/* ------------------------------ attempts ----------------------------- */

export function loadGuestAttempts(): LocalAttempt[] {
  const parsed = readJson<unknown>(STORAGE.attempts, []);
  return Array.isArray(parsed) ? (parsed as LocalAttempt[]) : [];
}

export function saveGuestAttempts(attempts: LocalAttempt[]): void {
  writeJson(STORAGE.attempts, attempts.slice(-MAX_ATTEMPTS));
}

/* -------------------------------- runs ------------------------------- */

export function loadGuestRuns(): LocalRun[] {
  const parsed = readJson<unknown>(STORAGE.runs, []);
  return Array.isArray(parsed) ? (parsed as LocalRun[]) : [];
}

export function saveGuestRuns(runs: LocalRun[]): void {
  writeJson(STORAGE.runs, runs.slice(0, MAX_RUNS));
}

/* ---------------------------- review state --------------------------- */

export type ReviewStateMap = Record<string, ReviewState>;

export function loadGuestReview(): ReviewStateMap {
  const parsed = readJson<ReviewStateMap>(STORAGE.review, {});
  return parsed && typeof parsed === "object" ? parsed : {};
}

export function saveGuestReview(map: ReviewStateMap): void {
  writeJson(STORAGE.review, map);
}

/**
 * Apply a batch of attempts to the local review state (client-side guest mode).
 * The installed app mirrors the server rule set: the same shared scheduling
 * function drives both.
 */
export function applyAttemptsToReview(
  map: ReviewStateMap,
  attempts: Array<{ cardRef: string; correct: boolean; answeredAt: string }>,
): ReviewStateMap {
  const next = { ...map };
  const ordered = attempts
    .slice()
    .sort((a, b) => new Date(a.answeredAt).getTime() - new Date(b.answeredAt).getTime());
  for (const a of ordered) {
    const day = lagosDateOf(a.answeredAt);
    next[a.cardRef] = applyReviewEvent(a.cardRef, next[a.cardRef] ?? null, { correct: a.correct, day });
  }
  return next;
}

/* ------------------------------- exams ------------------------------- */

export function loadGuestExams(): LocalExam[] {
  const parsed = readJson<unknown>(STORAGE.exams, []);
  return Array.isArray(parsed) ? (parsed as LocalExam[]) : [];
}

export function saveGuestExams(exams: LocalExam[]): void {
  writeJson(STORAGE.exams, exams);
}

/** Exam plan for a guest exam using the same rules as the server RPC. */
export function computeLocalExamPlan(
  exam: LocalExam,
  packs: LocalPack[],
  attempts: LocalAttempt[],
  review: ReviewStateMap,
  today: string,
): {
  days_left: number;
  archived: boolean;
  total_cards: number;
  remaining: number;
  due_count: number;
  unseen_since_created: number;
  daily_target: number;
  warn_high_daily: boolean;
  completed_today: number;
  remaining_today: number;
} {
  const daysLeftRaw = Math.round(
    (Date.parse(`${exam.date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000,
  );
  const archived = exam.archivedAt !== null || daysLeftRaw < 0;
  const daysLeft = Math.max(0, daysLeftRaw);
  const inScope = packs.filter((p) => exam.packIds.includes(p.id));
  const cards = inScope.flatMap((p) => p.cards.map((c) => ({ id: c.id, packId: p.id })));
  const createdMs = new Date(exam.createdAt).getTime();

  const correctSince = new Map<string, number>();
  for (const a of attempts) {
    if (!a.strictCorrect) continue;
    const t = new Date(a.answeredAt).getTime();
    if (t < createdMs) continue;
    const prev = correctSince.get(a.cardId) ?? 0;
    if (t > prev) correctSince.set(a.cardId, t);
  }
  const notYetCorrect = new Set(cards.filter((c) => !correctSince.has(c.id)).map((c) => c.id));
  const dueSet = new Set(
    cards.filter((c) => review[c.id] && review[c.id].due_on <= today).map((c) => c.id),
  );
  const remainingSet = new Set([...notYetCorrect, ...dueSet]);
  const answeredToday = new Set(
    attempts
      .filter((a) => lagosDateOf(a.answeredAt) === today)
      .map((a) => a.cardId)
      .filter((id) => remainingSet.has(id)),
  );
  const dailyTarget = archived || daysLeft === 0 ? 0 : Math.max(1, Math.ceil(remainingSet.size / daysLeft));

  return {
    days_left: daysLeft,
    archived,
    total_cards: cards.length,
    remaining: remainingSet.size,
    due_count: dueSet.size,
    unseen_since_created: notYetCorrect.size,
    daily_target: dailyTarget,
    warn_high_daily: dailyTarget > 100,
    completed_today: answeredToday.size,
    remaining_today: Math.max(0, dailyTarget - answeredToday.size),
  };
}

/** Next exam date helper (used by the planner summary). */
export function nextExamDate(from: string, days: number): string {
  return addDays(from, days);
}
