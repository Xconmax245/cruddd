/**
 * Rate limiting for sign-up, login, resets, submissions and feedback
 * (BUILD_DIRECTIVE §3). Two layers:
 *
 *  1. An in-memory per-instance sliding window (cheap, blocks bursts).
 *  2. A Postgres-backed window (`crudd_rate_limit_hit` RPC) so limits hold
 *     across serverless instances.
 *
 * Keys are hashed so raw emails/IPs are not stored in the limiter table.
 */

import { createHash } from "node:crypto";
import { getAdminClient } from "./supabase";
import { ApiError } from "./http";

export interface RateLimitRule {
  bucket: string;
  limit: number;
  windowSeconds: number;
  /** If the database check fails, deny (true) or allow (false). Auth buckets deny. */
  failClosed?: boolean;
}

export const RATE_LIMITS = {
  signUpIp: { bucket: "signup_ip", limit: 5, windowSeconds: 3600, failClosed: true },
  signUpEmail: { bucket: "signup_email", limit: 3, windowSeconds: 3600, failClosed: true },
  loginIp: { bucket: "login_ip", limit: 30, windowSeconds: 900, failClosed: true },
  loginEmail: { bucket: "login_email", limit: 8, windowSeconds: 900, failClosed: true },
  accessCodeIp: { bucket: "access_code_ip", limit: 30, windowSeconds: 900, failClosed: true },
  accessCodeHash: { bucket: "access_code_hash", limit: 12, windowSeconds: 900, failClosed: true },
  passwordChange: { bucket: "password_change", limit: 10, windowSeconds: 900, failClosed: true },
  sessionRefresh: { bucket: "session_refresh", limit: 120, windowSeconds: 900, failClosed: true },
  adminReset: { bucket: "admin_reset", limit: 40, windowSeconds: 3600, failClosed: true },
  submission: { bucket: "submission", limit: 5, windowSeconds: 3600, failClosed: false },
  feedback: { bucket: "feedback", limit: 5, windowSeconds: 3600, failClosed: false },
  rating: { bucket: "rating", limit: 5, windowSeconds: 3600, failClosed: false },
  report: { bucket: "report", limit: 20, windowSeconds: 3600, failClosed: false },
  challengeCreate: { bucket: "challenge_create", limit: 30, windowSeconds: 3600, failClosed: false },
  challengeAttempt: { bucket: "challenge_attempt", limit: 60, windowSeconds: 3600, failClosed: false },
  sync: { bucket: "sync", limit: 240, windowSeconds: 60, failClosed: false },
  imageUpload: { bucket: "image_upload", limit: 60, windowSeconds: 3600, failClosed: false },
  adminAction: { bucket: "admin_action", limit: 300, windowSeconds: 3600, failClosed: true },
  libraryGuest: { bucket: "library_guest", limit: 180, windowSeconds: 60, failClosed: false },
} as const satisfies Record<string, RateLimitRule>;

export function hashKey(value: string): string {
  return createHash("sha256").update(value.normalize("NFKC").trim().toLowerCase()).digest("hex").slice(0, 40);
}

/* ---------------- in-memory layer ---------------- */

const memory = new Map<string, number[]>();
const MEMORY_MAX_KEYS = 10_000;

function memoryHit(key: string, limit: number, windowSeconds: number, now: number): boolean {
  const windowMs = windowSeconds * 1000;
  const cutoff = now - windowMs;
  const hits = (memory.get(key) ?? []).filter((t) => t > cutoff);
  if (hits.length >= limit) {
    memory.set(key, hits);
    return false;
  }
  hits.push(now);
  memory.set(key, hits);
  if (memory.size > MEMORY_MAX_KEYS) {
    // Evict expired keys; entries are tiny.
    for (const [k, v] of memory) {
      if (!v.length || v[v.length - 1] <= cutoff) memory.delete(k);
    }
  }
  return true;
}

/**
 * Record a hit against a rule and return whether it is allowed. Throws a
 * 429 ApiError (with Retry-After) when the limit is exceeded.
 */
export async function enforceRateLimit(rule: RateLimitRule, subject: string): Promise<void> {
  const key = `${rule.bucket}:${hashKey(subject)}`;
  const now = Date.now();
  if (!memoryHit(key, rule.limit, rule.windowSeconds, now)) {
    throw new ApiError("RATE_LIMITED", "Too many attempts. Please wait a little and try again.", {
      headers: { "Retry-After": String(Math.min(rule.windowSeconds, 900)) },
    });
  }

  try {
    const { data, error } = await getAdminClient().rpc("crudd_rate_limit_hit", {
      p_bucket: rule.bucket,
      p_key: key,
      p_limit: rule.limit,
      p_window_seconds: rule.windowSeconds,
    });
    if (error) throw new Error(error.message);
    if (data === false) {
      throw new ApiError("RATE_LIMITED", "Too many attempts. Please wait a little and try again.", {
        headers: { "Retry-After": String(Math.min(rule.windowSeconds, 900)) },
      });
    }
  } catch (err) {
    if (err instanceof ApiError) throw err;
    console.error("[rate-limit] database limiter unavailable:", err instanceof Error ? err.message : err);
    if (rule.failClosed) {
      throw new ApiError("SERVICE_UNAVAILABLE", "Service is temporarily unavailable. Please try again shortly.");
    }
  }
}

/** Test-only reset of the in-memory layer. */
export function resetMemoryRateLimits(): void {
  memory.clear();
}
