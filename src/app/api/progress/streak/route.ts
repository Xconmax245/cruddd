/**
 * GET /api/progress/streak, streak calendar (BUILD_DIRECTIVE §6).
 * A day counts with at least one non-blank answer, using Africa/Lagos dates
 * and the time answered. Computed from stored attempts, never synced as a
 * separate stat.
 */

import type { NextRequest } from "next/server";
import { json, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { getUserClient } from "@/backend/server/supabase";
import { throwIfError } from "@/backend/server/rpc";
import { computeStreak } from "@/backend/core/progress";
import { lagosDateOf } from "@/backend/core/dates";

export const dynamic = "force-dynamic";

export const GET = route(async (req: NextRequest) => {
  const auth = await requireAuth(req);
  const supabase = getUserClient(auth.token);
  const { data: attempts, error } = await supabase
    .from("attempts")
    .select("typed, answered_at")
    .eq("user_id", auth.user.id)
    .order("answered_at", { ascending: false })
    .limit(20000);
  throwIfError(error);

  const today = lagosDateOf(Date.now());
  const streak = computeStreak(attempts ?? [], today);
  return json({ today, ...streak });
});
