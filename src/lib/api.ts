/**
 * Browser API client for the signed-in routes. The access token lives in
 * localStorage and is sent as a Bearer token. Every call is wrapped so a
 * network failure becomes a readable error rather than a thrown TypeError.
 */

"use client";

import type { Role } from "@/backend/core/types";

export type { Role };

export interface SessionUser {
  id: string;
  email: string;
}

export interface Profile {
  id: string;
  name: string;
  role: Role;
  disabled: boolean;
  must_change_password: boolean;
  created_at: string;
}

export interface AuthSession {
  access_token: string;
  refresh_token: string;
  expires_at: number | null;
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
  }

  get isNetwork(): boolean {
    return this.code === "NETWORK";
  }

  get isUnauthenticated(): boolean {
    return this.status === 401;
  }

  get isForbidden(): boolean {
    return this.status === 403;
  }
}

const STORAGE_KEY = "crudd.session.v1";

export function loadStoredSession(): AuthSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthSession> | null;
    if (parsed && typeof parsed.access_token === "string" && typeof parsed.refresh_token === "string") {
      return {
        access_token: parsed.access_token,
        refresh_token: parsed.refresh_token,
        expires_at: typeof parsed.expires_at === "number" ? parsed.expires_at : null,
      };
    }
  } catch {
    // Fall through.
  }
  return null;
}

export function saveStoredSession(session: AuthSession | null): void {
  if (typeof window === "undefined") return;
  try {
    if (session) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage unavailable, the session still works for this tab.
  }
}

function authHeader(): Record<string, string> {
  const session = loadStoredSession();
  return session ? { Authorization: `Bearer ${session.access_token}` } : {};
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  /** Skip JSON content-type (used for FormData uploads). */
  formData?: boolean;
  signal?: AbortSignal;
}

async function rawRequest(path: string, options: RequestOptions = {}): Promise<Response> {
  const headers: Record<string, string> = { ...authHeader() };
  let body: BodyInit | undefined;
  if (options.formData) {
    body = options.body as FormData;
  } else if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.body);
  }
  try {
    return await fetch(path, {
      method: options.method ?? "GET",
      headers,
      body,
      signal: options.signal,
      cache: "no-store",
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiClientError(0, "NETWORK", "You appear to be offline. Check your connection and try again.");
  }
}

async function parse<T>(response: Response): Promise<T> {
  const text = await response.text();
  let data: unknown = null;
  if (text.length > 0) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    const envelope = data as { error?: { code?: string; message?: string; details?: unknown } } | null;
    const code = envelope?.error?.code ?? "INTERNAL_ERROR";
    const message =
      envelope?.error?.message ??
      (response.status === 401
        ? "Sign in to continue."
        : response.status === 404
          ? "Not found."
          : "Something went wrong on our side. Please try again.");
    throw new ApiClientError(response.status, code, message, envelope?.error?.details);
  }
  return data as T;
}

/**
 * Paths that must never trigger a token refresh retry (sign-in flows and the
 * refresh call itself).
 */
const NO_REFRESH_PATHS = new Set([
  "/api/auth/login",
  "/api/auth/signup",
  "/api/auth/refresh",
  "/api/auth/logout",
  "/api/auth/forgot-password",
  "/api/auth/access-code",
]);

let refreshInFlight: Promise<boolean> | null = null;

/** Exchange the stored refresh token for a new session. Single-flight. */
async function refreshStoredSession(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    const session = loadStoredSession();
    if (!session?.refresh_token) return false;
    let response: Response;
    try {
      response = await fetch("/api/auth/refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: session.refresh_token }),
        cache: "no-store",
      });
    } catch {
      return false;
    }
    if (!response.ok) {
      if (response.status === 401) {
        // Refresh token is no longer valid: clear the dead session and let the
        // app show its "session expired" notice instead of failing silently.
        saveStoredSession(null);
        window.dispatchEvent(new Event("crudd:session-expired"));
      }
      return false;
    }
    let data: { session?: AuthSession } | null = null;
    try {
      data = (await response.json()) as { session?: AuthSession } | null;
    } catch {
      data = null;
    }
    if (!data?.session?.access_token || !data.session.refresh_token) return false;
    saveStoredSession(data.session);
    return true;
  })().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

/** Refresh ahead of expiry when the access token is about to lapse. */
async function refreshIfExpiring(path: string): Promise<void> {
  if (NO_REFRESH_PATHS.has(path)) return;
  const session = loadStoredSession();
  if (!session || session.expires_at === null) return;
  const msLeft = session.expires_at * 1000 - Date.now();
  if (msLeft > 30_000) return;
  await refreshStoredSession();
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  await refreshIfExpiring(path);
  const response = await rawRequest(path, options);
  if (response.status === 401 && !NO_REFRESH_PATHS.has(path) && loadStoredSession()) {
    const refreshed = await refreshStoredSession();
    if (refreshed) {
      // Retry once with the fresh access token.
      const retried = await rawRequest(path, options);
      return parse<T>(retried);
    }
  }
  return parse<T>(response);
}

/* ------------------------------------------------------------------ */
/* Auth                                                                 */
/* ------------------------------------------------------------------ */

export const authApi = {
  async login(email: string, password: string) {
    const result = await api<{ session: AuthSession; user: SessionUser; profile: Profile; must_change_password: boolean }>(
      "/api/auth/login",
      { method: "POST", body: { email, password } },
    );
    saveStoredSession(result.session);
    return result;
  },

  async signup(name: string, email: string, password: string, accessCode?: string) {
    const result = await api<{
      user: { id: string; email: string | null; name: string } | null;
      session: AuthSession | null;
      needsEmailConfirmation: boolean;
    }>("/api/auth/signup", { method: "POST", body: { name, email, password, ...(accessCode ? { access_code: accessCode } : {}) } });
    if (result.session) saveStoredSession(result.session);
    return result;
  },

  async me() {
    return api<{
      user: SessionUser;
      profile: Profile;
      must_change_password: boolean;
      sign_in?: { recorded: boolean; day: string; days: number } | null;
    }>("/api/auth/me");
  },

  async changePassword(currentPassword: string, newPassword: string) {
    return api<{ ok: true; must_change_password: false }>("/api/auth/password", {
      method: "POST",
      body: { current_password: currentPassword, new_password: newPassword },
    });
  },

  async logout() {
    try {
      await api<{ ok: true }>("/api/auth/logout", { method: "POST" });
    } catch {
      // Server-side revocation is best-effort; the local session is always cleared.
    }
    saveStoredSession(null);
  },

  async forgotPassword(email: string) {
    return api<{ ok: true; message: string }>("/api/auth/forgot-password", { method: "POST", body: { email } });
  },

  async accessCode(code: string, name?: string) {
    const result = await api<{
      state?: "name_required";
      session?: AuthSession;
      user?: SessionUser;
      profile?: Profile;
      must_change_password?: boolean;
    }>("/api/auth/access-code", { method: "POST", body: { code, name } });
    if (result.session) saveStoredSession(result.session);
    return result;
  },

  async updateName(name: string) {
    return api<{ profile: Profile }>("/api/profile", { method: "PATCH", body: { name } });
  },
};

/* ------------------------------------------------------------------ */
/* Response shapes used by screens                                      */
/* ------------------------------------------------------------------ */

export interface LibraryListItem {
  library_pack_id: string;
  current_version_id: string;
  title: string;
  course: string;
  description: string;
  card_count: number;
  topics: string[];
  updated_at: string;
}

export interface LibraryCard {
  id: string;
  pack_ref: string;
  type: "text" | "picture";
  question: string;
  answer: string;
  alternatives: string[];
  source: string;
  topic: string;
  reversible: boolean;
  image_id: string | null;
  image_path: string | null;
}

export interface LibraryCardStat {
  card_ref: string;
  /** Distinct people who have answered this card (first attempt each). */
  total: number;
  wrong: number;
  wrong_pct: number;
  /** True when the signed-in caller has already answered this card. */
  answered_by_me: boolean;
}

export interface LibraryDetail {
  library_pack_id: string;
  version_id: string;
  pack_ref: string;
  approved_at: string;
  snapshot: {
    version: number;
    pack: { title: string; course: string; description: string };
    cards: LibraryCard[];
  };
  /** Totals only, for cards with at least 5 distinct answers. */
  card_stats?: LibraryCardStat[];
}

export interface SubmissionRow {
  id: string;
  pack_id: string;
  status: "pending" | "approved" | "rejected" | "withdrawn";
  reason: string | null;
  note: string | null;
  reviewed_at: string | null;
  created_at: string;
  content_hash?: string | null;
  submitted_by?: string;
  submitted_by_name?: string;
  snapshot?: unknown;
  library?: { library_pack_id: string; current_version_id: string | null; hidden: boolean } | null;
}

export interface ReportRow {
  id: string;
  card_ref: string;
  reason: string;
  note: string | null;
  status: "open" | "resolved" | "dismissed";
  resolution_note: string | null;
  resolved_at: string | null;
  created_at: string;
  library_pack_id?: string | null;
  pack_title?: string | null;
  card?: { question: string; answer: string; source?: string } | null;
}

export interface HistoryRun {
  run_id: string;
  pack_ref: string;
  pack_title: string;
  mode: "normal" | "reverse";
  strict_score: number;
  overridden_score: number;
  answered: number;
  card_count: number;
  strict_accuracy: number;
  overridden_accuracy: number;
  duration_ms: number | null;
  started_at: string;
  finished_at: string | null;
  completed: boolean;
}

export interface NightBeforeCard {
  card_ref: string;
  question: string;
  answer: string;
  alternatives: string[];
  source: string;
  topic: string;
  typed: string | null;
  last_miss_at: string | null;
  due_on: string | null;
  stage: number | null;
}

export interface NightBeforeSheet {
  generated_at: string;
  name: string;
  sure_wrong: NightBeforeCard[];
  mistakes: NightBeforeCard[];
}

export interface MistakeRow {
  card_ref: string;
  stage: number;
  due_on: string;
  correct_days: string[];
  days_correct_since_miss: number;
  last_miss_at: string | null;
  last_correct_at: string | null;
  card: {
    question: string;
    answer: string;
    source?: string;
    topic?: string;
    type?: string;
    image_id?: string | null;
    pack_id?: string;
  } | null;
}

export interface TopicStatRow {
  topic: string;
  attempts: number;
  strictCorrect: number;
  overriddenCorrect: number;
  accuracy: number;
}

export interface StreakResponse {
  today: string;
  current: number;
  longest: number;
  lastActive: string | null;
  activeDates: string[];
}

export interface ExamPlanJson {
  exam_id: string;
  name: string;
  date: string;
  today: string;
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
}

export interface ExamRow {
  id: string;
  name: string;
  date: string;
  pack_refs: string[];
  created_at: string;
  updated_at: string;
  archived_at: string | null;
  plan: ExamPlanJson | null;
}

export interface AdminUserRow {
  id: string;
  name: string;
  email: string;
  role: Role;
  disabled: boolean;
  must_change_password: boolean;
  created_at: string;
  last_sign_in_at: string | null;
}

export interface AdminLibraryRow {
  id: string;
  source_pack_id: string | null;
  current_version_id: string | null;
  hidden: boolean;
  created_at: string;
  updated_at: string;
  title: string;
  course: string;
  card_count: number;
}

export interface AccessCodeListItem {
  id: string;
  label: string;
  created_at: string;
  expires_at: string | null;
  revoked_at: string | null;
  bound_user_id: string | null;
  bound_name: string | null;
  bound_email: string | null;
  last_used_at: string | null;
  created_by_name: string | null;
}

export interface FeedbackRow {
  id: string;
  message: string | null;
  /** First-run pop-up rating (1-10); null for plain feedback messages. */
  rating?: number | null;
  status: "new" | "read" | "closed";
  created_at: string;
  user_id?: string | null;
  /** Admin view only: profile name, or null for a guest submission. */
  name?: string | null;
}

export interface FeedbackRatingSummary {
  average: number | null;
  count: number;
}

export interface ChallengeListItem {
  code: string;
  title: string;
  course: string;
  card_count: number;
  settings: { mode: "normal" | "reverse"; count: number; timer_seconds: number | null };
  revoked: boolean;
  created_at: string;
}

export interface ChallengeCardView {
  id: string;
  type: "text" | "picture";
  prompt?: string;
  question: string | null;
  answer: string | null;
  alternatives?: string[];
  source?: string;
  topic?: string;
  image_url?: string | null;
  image_path?: string | null;
}

export interface LeaderboardRow {
  rank: number;
  user_id: string;
  name: string;
  score: number;
  total: number;
  duration_ms: number;
  is_me: boolean;
  is_creator: boolean;
  attempted_at: string;
}

export interface ChallengeView {
  state: "ready" | "not_found" | "revoked" | "not_ready";
  id?: string;
  code?: string;
  title?: string;
  course?: string;
  settings?: { mode: "normal" | "reverse"; count: number; timer_seconds: number | null };
  is_creator?: boolean;
  creator_done?: boolean;
  cards?: ChallengeCardView[];
  my_attempt?: {
    id: string;
    score: number;
    total: number;
    duration_ms: number;
    created_at: string;
    answers: Record<string, string>;
    results?: Array<{ card_ref: string; strict_correct: boolean; timed_out: boolean; typed?: string }>;
  } | null;
  leaderboard?: LeaderboardRow[];
}

export interface ChallengeAttemptResponse {
  attempt: { id: string; score: number; total: number; duration_ms: number; created_at: string };
  idempotent: boolean;
  review: Array<{
    card_ref: string;
    typed: string;
    strict_correct: boolean;
    timed_out: boolean;
    question: string;
    answer: string;
    alternatives: string[];
    source: string;
  }>;
  leaderboard: LeaderboardRow[];
}

/* ------------------------------------------------------------------ */
/* Leaderboard + XP                                                     */
/* ------------------------------------------------------------------ */

export interface XpBreakdownView {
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

export interface LeaderboardEntryView {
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
  breakdown: XpBreakdownView;
  last_active_at: string | null;
}

export interface LeaderboardResponse {
  leaderboard: {
    today: string;
    rows: LeaderboardEntryView[];
    me: LeaderboardEntryView | null;
    total_players: number;
    total_xp: number;
  };
  rules: Record<string, number>;
}

export interface CheckInResponse extends LeaderboardResponse {
  sign_in: { recorded: boolean; day: string; days: number } | null;
}
