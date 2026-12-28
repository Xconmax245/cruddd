/**
 * GET  /api/leaderboard, department leaderboard ranked by XP (every active account).
 * POST /api/leaderboard, daily check-in: records today's sign-in (Lagos day) and
 *      returns the refreshed leaderboard. Idempotent per day.
 */

import type { NextRequest } from "next/server";
import { json, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { getUserClient } from "@/backend/server/supabase";
import { loadLeaderboard, recordSignIn } from "@/backend/server/xp";
import { XP_RULES } from "@/backend/core/xp";

export const dynamic = "force-dynamic";

export const GET = route(async (req: NextRequest) => {
  const auth = await requireAuth(req);
  const supabase = getUserClient(auth.token);
  const leaderboard = await loadLeaderboard(supabase, auth.user.id);
  return json({ leaderboard, rules: XP_RULES });
});

export const POST = route(async (req: NextRequest) => {
  const auth = await requireAuth(req);
  const supabase = getUserClient(auth.token);
  const signIn = await recordSignIn(supabase);
  const leaderboard = await loadLeaderboard(supabase, auth.user.id);
  return json({ sign_in: signIn, leaderboard, rules: XP_RULES });
});
