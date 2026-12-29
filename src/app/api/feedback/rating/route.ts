/**
 * POST /api/feedback/rating, submit a rating from the first-run pop-up,
 * guests included. Validated, rate-limited per IP and stored with
 * user_id = null. Signed-in clients post to /api/feedback, which attaches
 * their account.
 */

import type { NextRequest } from "next/server";
import { feedbackRatingSchema } from "@/backend/core/validation";
import { clientIp, json, readJson, route } from "@/backend/server/http";
import { enforceRateLimit, RATE_LIMITS } from "@/backend/server/rate-limit";
import { getAdminClient } from "@/backend/server/supabase";
import { throwIfError } from "@/backend/server/rpc";

export const dynamic = "force-dynamic";

export const POST = route(async (req: NextRequest) => {
  await enforceRateLimit(RATE_LIMITS.rating, clientIp(req));
  const { rating, message } = await readJson(req, feedbackRatingSchema, 16 * 1024);
  const cleanMessage = message && message.length > 0 ? message : null;

  const { data, error } = await getAdminClient()
    .from("feedback")
    .insert({ user_id: null, rating, message: cleanMessage })
    .select("id, rating, message, status, created_at")
    .single();
  if (error) throwIfError(error, "Could not send your rating. Please try again.");
  return json({ feedback: data }, { status: 201 });
});
