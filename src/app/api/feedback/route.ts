/**
 * POST /api/feedback, send product feedback (signed in, rate-limited).
 * GET  /api/feedback, the caller's own feedback history.
 */

import type { NextRequest } from "next/server";
import { feedbackInputSchema } from "@/backend/core/validation";
import { json, readJson, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { enforceRateLimit, RATE_LIMITS } from "@/backend/server/rate-limit";
import { getUserClient } from "@/backend/server/supabase";
import { throwIfError } from "@/backend/server/rpc";

export const dynamic = "force-dynamic";

export const GET = route(async (req: NextRequest) => {
  const auth = await requireAuth(req);
  const { data, error } = await getUserClient(auth.token)
    .from("feedback")
    .select("id, message, rating, status, created_at")
    .eq("user_id", auth.user.id)
    .order("created_at", { ascending: false })
    .limit(50);
  throwIfError(error);
  return json({ feedback: data ?? [] });
});

export const POST = route(async (req: NextRequest) => {
  const auth = await requireAuth(req);
  await enforceRateLimit(RATE_LIMITS.feedback, auth.user.id);
  const { rating, message } = await readJson(req, feedbackInputSchema, 16 * 1024);
  const cleanMessage = message && message.length > 0 ? message : null;
  const { data, error } = await getUserClient(auth.token)
    .from("feedback")
    .insert({ user_id: auth.user.id, rating: rating ?? null, message: cleanMessage })
    .select("id, message, rating, status, created_at")
    .single();
  if (error) throwIfError(error, "Could not send your feedback. Please try again.");
  return json({ feedback: data }, { status: 201 });
});
