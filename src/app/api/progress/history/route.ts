/**
 * GET /api/progress/history?limit=&before=, run history (BUILD_DIRECTIVE §6):
 * date, pack, mode, strict score, overridden score, duration.
 */

import type { NextRequest } from "next/server";
import { json, intParam, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { getUserClient } from "@/backend/server/supabase";
import { throwIfError } from "@/backend/server/rpc";

export const dynamic = "force-dynamic";

export const GET = route(async (req: NextRequest) => {
  const auth = await requireAuth(req);
  const url = new URL(req.url);
  const limit = intParam(url, "limit", 30, 1, 100);
  const before = url.searchParams.get("before");
  const supabase = getUserClient(auth.token);

  let query = supabase
    .from("runs")
    .select("id, pack_ref, mode, settings, started_at, finished_at")
    .eq("user_id", auth.user.id)
    .order("started_at", { ascending: false })
    .limit(limit + 1);
  if (before && !Number.isNaN(new Date(before).getTime())) query = query.lt("started_at", before);
  const { data: runs, error } = await query;
  throwIfError(error);

  const page = (runs ?? []).slice(0, limit);
  const hasMore = (runs ?? []).length > limit;
  const runIds = page.map((r) => r.id);

  const attemptsByRun = new Map<string, Array<{ strict_correct: boolean; overridden: boolean }>>();
  if (runIds.length > 0) {
    const { data: attempts, error: aError } = await supabase
      .from("attempts")
      .select("run_id, strict_correct, overridden")
      .in("run_id", runIds);
    throwIfError(aError);
    for (const a of attempts ?? []) {
      const list = attemptsByRun.get(a.run_id) ?? [];
      list.push({ strict_correct: a.strict_correct, overridden: a.overridden });
      attemptsByRun.set(a.run_id, list);
    }
  }

  // Attach pack titles for private packs.
  const privatePackIds = Array.from(
    new Set(page.map((r) => r.pack_ref).filter((p) => p.startsWith("pack:")).map((p) => p.slice(5))),
  );
  const titleByPack = new Map<string, string>();
  if (privatePackIds.length > 0) {
    const { data: packs } = await supabase.from("packs").select("id, title").in("id", privatePackIds);
    for (const p of packs ?? []) titleByPack.set(`pack:${p.id}`, p.title);
  }

  const history = page.map((r) => {
    const list = attemptsByRun.get(r.id) ?? [];
    const strict = list.filter((a) => a.strict_correct).length;
    const overridden = list.filter((a) => a.strict_correct || a.overridden).length;
    const answered = list.length;
    const settings = (r.settings ?? {}) as { count?: number; timer_seconds?: number | null; order?: string };
    return {
      run_id: r.id,
      pack_ref: r.pack_ref,
      pack_title: titleByPack.get(r.pack_ref) ?? (r.pack_ref.startsWith("lib:") ? "Library pack" : r.pack_ref),
      mode: r.mode,
      strict_score: strict,
      overridden_score: overridden,
      answered,
      card_count: typeof settings.count === "number" ? settings.count : answered,
      strict_accuracy: answered ? strict / answered : 0,
      overridden_accuracy: answered ? overridden / answered : 0,
      duration_ms: r.finished_at ? Math.max(0, new Date(r.finished_at).getTime() - new Date(r.started_at).getTime()) : null,
      started_at: r.started_at,
      finished_at: r.finished_at,
      completed: r.finished_at !== null,
    };
  });

  const nextBefore = hasMore && page.length > 0 ? page[page.length - 1].started_at : null;
  return json({ history, has_more: hasMore, next_before: nextBefore });
});
