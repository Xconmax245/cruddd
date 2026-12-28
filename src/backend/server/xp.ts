/**
 * Server side of the XP system.
 *
 * `recordSignIn` writes today's Lagos day into the sign-in ledger (migration
 * 0012). The ledger is optional at runtime: if 0012 has not been applied yet
 * the call returns null and XP falls back to the account creation day plus the
 * last sign-in day recorded by Supabase Auth.
 *
 * `loadLeaderboard` reads aggregate activity for every active account (via the
 * `crudd_leaderboard` RPC when present, otherwise straight from the tables
 * with the service role) and turns it into ranked XP with the shared rules in
 * src/backend/core/xp.ts.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { lagosDateOf } from "@/backend/core/dates";
import { computeLeaderboard, type LeaderboardResult, type XpInput } from "@/backend/core/xp";
import { getAdminClient } from "./supabase";

export interface SignInRecord {
  recorded: boolean;
  day: string;
  days: number;
}

interface LeaderboardAggregateRow {
  user_id: string;
  name: string | null;
  created_at: string | null;
  last_sign_in_at: string | null;
  sign_in_days: string[] | null;
  completed_runs: number | string | null;
  strict_correct: number | string | null;
  override_correct: number | string | null;
  challenge_scores: Array<number | string> | null;
  challenges_created: number | string | null;
  packs_created: number | string | null;
  library_approved: number | string | null;
  last_active_at: string | null;
}

function num(value: number | string | null | undefined): number {
  const n = typeof value === "string" ? Number(value) : value ?? 0;
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
}

function toXpInput(row: LeaderboardAggregateRow): XpInput {
  return {
    userId: row.user_id,
    name: row.name ?? "Student",
    createdAt: row.created_at,
    lastSignInAt: row.last_sign_in_at,
    signInDays: (row.sign_in_days ?? []).filter((d): d is string => typeof d === "string"),
    completedRuns: num(row.completed_runs),
    strictCorrect: num(row.strict_correct),
    overrideCorrect: num(row.override_correct),
    challengeScores: (row.challenge_scores ?? []).map((s) => ({ score: num(s) })),
    challengesCreated: num(row.challenges_created),
    packsCreated: num(row.packs_created),
    libraryApproved: num(row.library_approved),
    lastActiveAt: row.last_active_at,
  };
}

/** Record today's sign-in for the caller. Returns null when the ledger migration is not applied yet. */
export async function recordSignIn(user: SupabaseClient): Promise<SignInRecord | null> {
  const { data, error } = await user.rpc("crudd_record_sign_in");
  if (error || !data) {
    if (error && error.code !== "PGRST202" && error.code !== "42883") {
      console.error("[xp] recordSignIn failed:", error.code, error.message);
    }
    return null;
  }
  const result = data as { recorded?: boolean; day?: string; days?: number };
  return {
    recorded: result.recorded === true,
    day: result.day ?? lagosDateOf(Date.now()),
    days: num(result.days),
  };
}

/** Aggregate rows for every active account via the RPC (authenticated client). */
async function loadAggregates(user: SupabaseClient): Promise<LeaderboardAggregateRow[] | null> {
  const { data, error } = await user.rpc("crudd_leaderboard");
  if (error) {
    if (error.code !== "PGRST202" && error.code !== "42883") {
      console.error("[xp] crudd_leaderboard failed:", error.code, error.message);
    }
    return null;
  }
  return Array.isArray(data) ? (data as LeaderboardAggregateRow[]) : [];
}

/** Read every row of a table in PostgREST's 1000-row pages (fallback before migration 0012). */
type Row = Record<string, unknown>;

/** Page through every row of an arbitrary table/column list with the service-role client. */
async function fetchAll(table: string, columns: string, filter?: { column: string; op: "is" | "eq"; value: unknown }): Promise<Row[]> {
  const out: Row[] = [];
  const PAGE = 1000;
  const from = () => getAdminClient().from(table).select(columns);
  for (let offset = 0; offset < 50000; offset += PAGE) {
    const base = from();
    const scoped = filter ? (filter.op === "is" ? base.is(filter.column, filter.value as null) : base.eq(filter.column, filter.value)) : base;
    const { data, error } = await scoped.range(offset, offset + PAGE - 1);
    if (error || !data || data.length === 0) break;
    out.push(...(data as unknown as Row[]));
    if (data.length < PAGE) break;
  }
  return out;
}

/** Fallback before migration 0012: compute the same aggregates from the base tables. */
async function loadAggregatesFallback(): Promise<LeaderboardAggregateRow[]> {
  const admin = getAdminClient();
  const [profileRows, runRows, attemptRows, challengeAttemptRows, challengeRows, packRows, submissionRows] = await Promise.all([
    fetchAll("profiles", "id, name, role, disabled, created_at", { column: "disabled", op: "eq", value: false }),
    fetchAll("runs", "id, user_id", { column: "finished_at", op: "is", value: null }),
    fetchAll("attempts", "run_id, user_id, strict_correct, overridden, answered_at, created_at"),
    fetchAll("challenge_attempts", "user_id, score, created_at"),
    fetchAll("challenges", "creator_id"),
    fetchAll("packs", "owner_id"),
    fetchAll("submissions", "submitted_by", { column: "status", op: "eq", value: "approved" }),
  ]);

  // Last sign-in times come from Supabase Auth (paged).
  const lastSignIn = new Map<string, string | null>();
  try {
    for (let page = 1; page <= 20; page += 1) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
      if (error || !data?.users?.length) break;
      for (const u of data.users) lastSignIn.set(u.id, u.last_sign_in_at ?? null);
      if (data.users.length < 1000) break;
    }
  } catch {
    // Auth listing unavailable: XP still works without last sign-in bonuses.
  }

  const runsByUser = new Map<string, string[]>();
  for (const r of runRows) {
    const uid = String(r.user_id);
    const list = runsByUser.get(uid) ?? [];
    list.push(String(r.id));
    runsByUser.set(uid, list);
  }
  const answeredRuns = new Set<string>();
  const strictByUser = new Map<string, number>();
  const overrideByUser = new Map<string, number>();
  const lastAttemptByUser = new Map<string, string>();
  for (const a of attemptRows) {
    const uid = String(a.user_id);
    answeredRuns.add(String(a.run_id));
    if (a.strict_correct === true) strictByUser.set(uid, (strictByUser.get(uid) ?? 0) + 1);
    else if (a.overridden === true) overrideByUser.set(uid, (overrideByUser.get(uid) ?? 0) + 1);
    const at = (a.answered_at as string | null) ?? (a.created_at as string | null);
    const prev = lastAttemptByUser.get(uid);
    if (at && (!prev || at > prev)) lastAttemptByUser.set(uid, at);
  }
  const scoresByUser = new Map<string, number[]>();
  const lastChallengeByUser = new Map<string, string>();
  for (const c of challengeAttemptRows) {
    const uid = String(c.user_id);
    const list = scoresByUser.get(uid) ?? [];
    list.push(num(c.score as number | string | null));
    scoresByUser.set(uid, list);
    const at = c.created_at as string | null;
    const prev = lastChallengeByUser.get(uid);
    if (at && (!prev || at > prev)) lastChallengeByUser.set(uid, at);
  }
  const countBy = (rows: Row[], column: string) => {
    const m = new Map<string, number>();
    for (const row of rows) {
      const id = row[column] as string | null;
      if (id) m.set(id, (m.get(id) ?? 0) + 1);
    }
    return m;
  };
  const createdChallenges = countBy(challengeRows, "creator_id");
  const createdPacks = countBy(packRows, "owner_id");
  const approvedLib = countBy(submissionRows, "submitted_by");

  return profileRows
    .filter((p) => p.role === "student" || p.role === "reviewer" || p.role === "admin")
    .map((p) => {
      const id = String(p.id);
      const runIds = runsByUser.get(id) ?? [];
      const completed = runIds.filter((rid) => answeredRuns.has(rid)).length;
      const lastActive =
        [lastAttemptByUser.get(id), lastChallengeByUser.get(id), lastSignIn.get(id) ?? null]
          .filter((v): v is string => Boolean(v))
          .sort()
          .pop() ?? null;
      return {
        user_id: id,
        name: (p.name as string | null) ?? null,
        created_at: (p.created_at as string | null) ?? null,
        last_sign_in_at: lastSignIn.get(id) ?? null,
        sign_in_days: [],
        completed_runs: completed,
        strict_correct: strictByUser.get(id) ?? 0,
        override_correct: overrideByUser.get(id) ?? 0,
        challenge_scores: scoresByUser.get(id) ?? [],
        challenges_created: createdChallenges.get(id) ?? 0,
        packs_created: createdPacks.get(id) ?? 0,
        library_approved: approvedLib.get(id) ?? 0,
        last_active_at: lastActive,
      };
    });
}

export async function loadLeaderboard(user: SupabaseClient, viewerId: string, today = lagosDateOf(Date.now())): Promise<LeaderboardResult> {
  const rows = (await loadAggregates(user)) ?? (await loadAggregatesFallback());
  return computeLeaderboard(rows.map(toXpInput), viewerId, today);
}
