/**
 * XP and leaderboard rules (owner request 2026-12-28).
 *
 * Pure and deterministic so the same numbers can be tested and rendered
 * anywhere. XP is always derived from real activity rows:
 *  - sign-in days (one per Lagos day, persisted in `sign_ins` when the
 *    migration is applied; falls back to account creation + last sign-in),
 *  - completed study sessions (finished runs with at least one answer),
 *  - correct answers (strict +2, "I was right" override +1),
 *  - challenge attempts (+15, +3 per correct answer),
 *  - creating challenges (+5 each, up to 20 counted),
 *  - creating packs (+5 each, up to 20 counted),
 *  - approved library submissions (+25 each, up to 10 counted).
 */

import { addDays, lagosDateOf, type IsoDate } from "./dates";

export const XP_RULES = {
  signInBase: 10,
  signInStreakStep: 2,
  signInStreakCap: 20,
  studySession: 20,
  strictCorrect: 2,
  overrideCorrect: 1,
  challengeAttemptBase: 15,
  challengeCorrect: 3,
  challengeCreated: 5,
  challengeCreatedCap: 20,
  packCreated: 5,
  packCreatedCap: 20,
  libraryApproved: 25,
  libraryApprovedCap: 10,
} as const;

export const LEVEL_TITLES = ["Starter", "Regular", "Sharp", "Scholar", "Professor", "Legend"] as const;

/** Total XP needed to reach `level` (level 1 starts at 0). */
export function xpForLevel(level: number): number {
  const l = Math.max(1, Math.floor(level));
  return (100 * (l - 1) * l) / 2;
}

export interface LevelInfo {
  level: number;
  title: string;
  /** XP at which the current level started. */
  floor: number;
  /** XP needed to reach the next level (null at the top title's floor? always defined). */
  next: number;
  /** 0..1 progress from floor to next. */
  progress: number;
}

export function levelForXp(xp: number): LevelInfo {
  const safe = Math.max(0, Math.floor(xp));
  let level = 1;
  while (xpForLevel(level + 1) <= safe) level += 1;
  const floor = xpForLevel(level);
  const next = xpForLevel(level + 1);
  const title = LEVEL_TITLES[Math.min(level - 1, LEVEL_TITLES.length - 1)];
  return {
    level,
    title,
    floor,
    next,
    progress: next > floor ? Math.min(1, Math.max(0, (safe - floor) / (next - floor))) : 1,
  };
}

export interface SignInStats {
  days: number;
  xp: number;
  bonusXp: number;
  /** Consecutive sign-in days ending today or yesterday (Lagos). */
  currentStreak: number;
  longestStreak: number;
}

/** XP for a set of distinct sign-in days: +10 per day, plus a streak bonus of +2 per extra consecutive day (max +20). */
export function signInXp(days: readonly IsoDate[], today: IsoDate): SignInStats {
  const unique = Array.from(new Set(days.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))).sort();
  let xp = 0;
  let bonusXp = 0;
  let longest = 0;
  let run = 0;
  let prev: IsoDate | null = null;
  for (const day of unique) {
    run = prev !== null && addDays(prev, 1) === day ? run + 1 : 1;
    prev = day;
    if (run > longest) longest = run;
    const bonus = Math.min(XP_RULES.signInStreakStep * (run - 1), XP_RULES.signInStreakCap);
    bonusXp += bonus;
    xp += XP_RULES.signInBase + bonus;
  }
  // Current streak: only counts if the latest day is today or yesterday.
  let current = 0;
  if (unique.length > 0) {
    const last = unique[unique.length - 1];
    if (last === today || last === addDays(today, -1)) current = run;
  }
  return { days: unique.length, xp, bonusXp, currentStreak: current, longestStreak: longest };
}

export interface XpInput {
  userId: string;
  name: string;
  createdAt: string | null;
  lastSignInAt: string | null;
  /** Persisted sign-in ledger days (may be empty before migration 0012 is applied). */
  signInDays: readonly IsoDate[];
  completedRuns: number;
  strictCorrect: number;
  overrideCorrect: number;
  challengeScores: ReadonlyArray<{ score: number }>;
  challengesCreated: number;
  packsCreated: number;
  libraryApproved: number;
  lastActiveAt?: string | null;
}

export interface XpBreakdown {
  signInXp: number;
  signInDays: number;
  signInStreak: number;
  longestSignInStreak: number;
  studySessionXp: number;
  completedSessions: number;
  answerXp: number;
  strictCorrect: number;
  overrideCorrect: number;
  challengeXp: number;
  challengeAttempts: number;
  challengeCorrect: number;
  createdXp: number;
  challengesCreated: number;
  packXp: number;
  packsCreated: number;
  libraryXp: number;
  libraryApproved: number;
}

export interface LeaderboardEntry {
  rank: number;
  user_id: string;
  name: string;
  is_me: boolean;
  xp: number;
  level: number;
  level_title: string;
  level_progress: number;
  level_floor: number;
  level_next: number;
  breakdown: XpBreakdown;
  last_active_at: string | null;
}

export interface XpResult {
  xp: number;
  level: LevelInfo;
  breakdown: XpBreakdown;
  last_active_at: string | null;
}

export function computeXp(input: XpInput, today: IsoDate): XpResult {
  // Fallback when the sign-in ledger is not available yet: account creation
  // day plus the last sign-in day are known for certain.
  const days = new Set<IsoDate>(input.signInDays);
  if (input.createdAt) days.add(lagosDateOf(input.createdAt));
  if (input.lastSignInAt) days.add(lagosDateOf(input.lastSignInAt));
  const signIn = signInXp(Array.from(days), today);

  const completedSessions = Math.max(0, input.completedRuns);
  const strictCorrect = Math.max(0, input.strictCorrect);
  const overrideCorrect = Math.max(0, input.overrideCorrect);
  const challengeScores = input.challengeScores.slice(0, 500);
  const challengeCorrect = challengeScores.reduce((sum, c) => sum + Math.max(0, c.score), 0);
  const challengesCreated = Math.min(Math.max(0, input.challengesCreated), XP_RULES.challengeCreatedCap);
  const packsCreated = Math.min(Math.max(0, input.packsCreated), XP_RULES.packCreatedCap);
  const libraryApproved = Math.min(Math.max(0, input.libraryApproved), XP_RULES.libraryApprovedCap);

  const breakdown: XpBreakdown = {
    signInXp: signIn.xp,
    signInDays: signIn.days,
    signInStreak: signIn.currentStreak,
    longestSignInStreak: signIn.longestStreak,
    studySessionXp: completedSessions * XP_RULES.studySession,
    completedSessions,
    answerXp: strictCorrect * XP_RULES.strictCorrect + overrideCorrect * XP_RULES.overrideCorrect,
    strictCorrect,
    overrideCorrect,
    challengeXp: challengeScores.length * XP_RULES.challengeAttemptBase + challengeCorrect * XP_RULES.challengeCorrect,
    challengeAttempts: challengeScores.length,
    challengeCorrect,
    createdXp: challengesCreated * XP_RULES.challengeCreated,
    challengesCreated,
    packXp: packsCreated * XP_RULES.packCreated,
    packsCreated,
    libraryXp: libraryApproved * XP_RULES.libraryApproved,
    libraryApproved,
  };

  const xp =
    breakdown.signInXp +
    breakdown.studySessionXp +
    breakdown.answerXp +
    breakdown.challengeXp +
    breakdown.createdXp +
    breakdown.packXp +
    breakdown.libraryXp;

  return {
    xp,
    level: levelForXp(xp),
    breakdown,
    last_active_at: input.lastActiveAt ?? input.lastSignInAt ?? null,
  };
}

export interface LeaderboardResult {
  today: IsoDate;
  rows: LeaderboardEntry[];
  me: LeaderboardEntry | null;
  total_players: number;
  total_xp: number;
}

/** Rank everyone by XP (tie-break: more strict correct answers, then name). */
export function computeLeaderboard(inputs: readonly XpInput[], viewerId: string, today: IsoDate): LeaderboardResult {
  const scored = inputs.map((input) => {
    const result = computeXp(input, today);
    return { input, result };
  });
  scored.sort((a, b) => {
    if (b.result.xp !== a.result.xp) return b.result.xp - a.result.xp;
    if (b.result.breakdown.strictCorrect !== a.result.breakdown.strictCorrect) {
      return b.result.breakdown.strictCorrect - a.result.breakdown.strictCorrect;
    }
    return a.input.name.localeCompare(b.input.name, "en", { sensitivity: "base" });
  });
  const rows: LeaderboardEntry[] = scored.map(({ input, result }, index) => ({
    rank: index + 1,
    user_id: input.userId,
    name: input.name || "Student",
    is_me: input.userId === viewerId,
    xp: result.xp,
    level: result.level.level,
    level_title: result.level.title,
    level_progress: result.level.progress,
    level_floor: result.level.floor,
    level_next: result.level.next,
    breakdown: result.breakdown,
    last_active_at: result.last_active_at,
  }));
  return {
    today,
    rows,
    me: rows.find((r) => r.is_me) ?? null,
    total_players: rows.length,
    total_xp: rows.reduce((sum, r) => sum + r.xp, 0),
  };
}
