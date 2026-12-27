/**
 * GET /api/progress/scoreboard, personal scoreboard (BUILD_DIRECTIVE §6).
 * Runs, cards answered, accuracy (strict and overridden), best run per pack.
 */

import type { NextRequest } from "next/server";
import { json, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { getUserClient } from "@/backend/server/supabase";
import { throwIfError } from "@/backend/server/rpc";
import { computeScoreboard } from "@/backend/core/progress";

export const dynamic = "force-dynamic";

export const GET = route(async (req: NextRequest) => {
  const auth = await requireAuth(req);
  const supabase = getUserClient(auth.token);

  const [{ data: runs, error: runError }, { data: attempts, error: attemptError }] = await Promise.all([
    supabase
      .from("runs")
      .select("id, pack_ref, started_at, finished_at")
      .eq("user_id", auth.user.id)
      .order("started_at", { ascending: false })
      .limit(2000),
    supabase
      .from("attempts")
      .select("run_id, card_ref, strict_correct, overridden, answered_at")
      .eq("user_id", auth.user.id)
      .limit(20000),
  ]);
  throwIfError(runError);
  throwIfError(attemptError);

  const packByRun = new Map((runs ?? []).map((r) => [r.id, r.pack_ref]));
  const attemptsWithPack = (attempts ?? []).map((a) => ({
    run_id: a.run_id,
    pack_ref: packByRun.get(a.run_id) ?? "",
    strict_correct: a.strict_correct,
    overridden: a.overridden,
    answered_at: a.answered_at,
  }));

  const scoreboard = computeScoreboard(runs ?? [], attemptsWithPack);
  return json({ scoreboard });
});
