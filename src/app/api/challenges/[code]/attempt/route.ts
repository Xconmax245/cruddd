/**
 * POST /api/challenges/[code]/attempt, submit the caller's first (and only)
 * attempt. Graded on the server via the SECURITY DEFINER RPC; no override.
 * Answers are revealed in the response only after grading.
 *
 * Idempotent by attempt id: retrying the same submission returns the stored
 * attempt. A second, different attempt is refused ("first attempt only counts").
 */

import { z } from "zod";
import { challengeAttemptSchema } from "@/backend/core/validation";
import { ApiError, json, readJson, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { enforceRateLimit, RATE_LIMITS } from "@/backend/server/rate-limit";
import { getUserClient } from "@/backend/server/supabase";
import { rpcError } from "@/backend/server/rpc";
import type { ChallengeSnapshot } from "@/backend/core/types";

interface Ctx {
  params: Promise<{ code: string }>;
}

const codeSchema = z.string().regex(/^[A-Za-z0-9_-]{12,64}$/, "Invalid challenge code.");

interface AttemptRow {
  id: string;
  score: number;
  total: number;
  duration_ms: number;
  results: Array<{ card_ref: string; strict_correct: boolean; timed_out: boolean; typed: string }>;
  answers: Record<string, string>;
  created_at: string;
}

export const POST = route<Ctx>(async (req, ctx) => {
  const auth = await requireAuth(req);
  await enforceRateLimit(RATE_LIMITS.challengeAttempt, auth.user.id);
  const code = codeSchema.parse((await ctx.params).code);
  const body = await readJson(req, challengeAttemptSchema, 128 * 1024);
  if (body.code !== code) throw new ApiError("VALIDATION_ERROR", "Challenge code mismatch.");

  const supabase = getUserClient(auth.token);
  const { data, error } = await supabase.rpc("crudd_submit_challenge_attempt", {
    p_code: code,
    p_attempt_id: body.id,
    p_answers: body.answers,
    p_item_ms: body.item_ms ?? {},
    p_duration_ms: body.duration_ms,
  });
  if (error) throw rpcError(error);

  const payload = data as { attempt: AttemptRow; idempotent: boolean };

  // Now that the run is graded, reveal the answers for review (BUILD_DIRECTIVE §7).
  const revealed = await supabase.rpc("crudd_get_challenge", { p_code: code });
  const detail = revealed.data as { cards?: ChallengeSnapshot["cards"]; leaderboard?: unknown[] } | null;

  const cardById = new Map((detail?.cards ?? []).map((c) => [c.id, c]));
  const review = payload.attempt.results.map((r) => {
    const card = cardById.get(r.card_ref);
    return {
      card_ref: r.card_ref,
      typed: r.typed,
      strict_correct: r.strict_correct,
      timed_out: r.timed_out,
      question: card?.question ?? "",
      answer: card?.answer ?? "",
      alternatives: card?.alternatives ?? [],
      source: card?.source ?? "",
    };
  });

  return json(
    {
      attempt: {
        id: payload.attempt.id,
        score: payload.attempt.score,
        total: payload.attempt.total,
        duration_ms: payload.attempt.duration_ms,
        created_at: payload.attempt.created_at,
      },
      idempotent: payload.idempotent,
      review,
      leaderboard: detail?.leaderboard ?? [],
    },
    { status: payload.idempotent ? 200 : 201 },
  );
});
