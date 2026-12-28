/**
 * GET /api/library/[id], a library pack's current approved content, ready to
 * study. Returns a `pack_ref` ("lib:<id>") and the frozen cards with stable
 * ids "<library_pack_id>:<card_id>".
 */


import { z } from "zod";
import { ApiError, json, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { getUserClient } from "@/backend/server/supabase";
import { throwIfError } from "@/backend/server/rpc";
import type { LibrarySnapshot } from "@/backend/core/types";

export const dynamic = "force-dynamic";

interface Ctx {
  params: Promise<{ id: string }>;
}

export const GET = route<Ctx>(async (req, ctx) => {
  const auth = await requireAuth(req);
  const id = z.string().uuid().parse((await ctx.params).id);
  const supabase = getUserClient(auth.token);

  // Explicit two-step read: the current approved version id, then its snapshot.
  const { data: lib, error } = await supabase
    .from("library_packs")
    .select("id, current_version_id, updated_at")
    .eq("id", id)
    .eq("hidden", false)
    .maybeSingle();
  throwIfError(error);
  if (!lib || !lib.current_version_id) throw new ApiError("NOT_FOUND", "Library pack not found.");

  const { data: version, error: versionError } = await supabase
    .from("library_versions")
    .select("id, snapshot, approved_at")
    .eq("id", lib.current_version_id)
    .eq("library_pack_id", lib.id)
    .maybeSingle();
  throwIfError(versionError);
  if (!version) throw new ApiError("NOT_FOUND", "Library pack not found.");

  const snapshot = version.snapshot as LibrarySnapshot;
  const cardRefs = (snapshot.cards ?? []).map((c) => c.id).filter(Boolean);
  let cardStats: Array<{
    card_ref: string;
    total: number;
    wrong: number;
    wrong_pct: number;
    answered_by_me: boolean;
  }> = [];
  if (cardRefs.length > 0) {
    const { data: statsData, error: statsError } = await supabase.rpc("crudd_library_card_stats", { p_refs: cardRefs });
    if (!statsError && Array.isArray(statsData)) cardStats = statsData as typeof cardStats;
  }

  return json({
    library_pack_id: lib.id,
    version_id: version.id,
    pack_ref: `lib:${lib.id}`,
    approved_at: version.approved_at,
    snapshot,
    card_stats: cardStats,
  });
});
