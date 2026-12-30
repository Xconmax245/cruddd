/**
 * GET /api/library/[id], a library pack's current approved content, ready to
 * study. Returns a `pack_ref` ("lib:<id>") and the frozen cards with stable
 * ids "<library_pack_id>:<card_id>".
 */


import { z } from "zod";
import { ApiError, bearerToken, clientIp, json, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { getUserClient } from "@/backend/server/supabase";
import { throwIfError } from "@/backend/server/rpc";
import { enforceRateLimit, RATE_LIMITS } from "@/backend/server/rate-limit";
import { loadPublicPack } from "@/backend/server/public-pack";
import type { LibrarySnapshot } from "@/backend/core/types";

export const dynamic = "force-dynamic";

interface Ctx {
  params: Promise<{ id: string }>;
}

export const GET = route<Ctx>(async (req, ctx) => {
  const id = z.string().uuid().parse((await ctx.params).id);

  // Guests read the approved pack through the public projection (same shape as
  // the signed-in response minus class stats), read-only.
  if (!bearerToken(req)) {
    await enforceRateLimit(RATE_LIMITS.libraryGuest, clientIp(req));
    const pack = await loadPublicPack(id);
    if (!pack) throw new ApiError("NOT_FOUND", "Library pack not found.");
    return json({
      library_pack_id: pack.libraryPackId,
      version_id: "",
      pack_ref: `lib:${pack.libraryPackId}`,
      approved_at: pack.approvedAt ?? "",
      snapshot: {
        version: 1,
        pack: { title: pack.title, course: pack.course, description: pack.description },
        cards: pack.cards.map((c) => ({
          id: c.id,
          pack_ref: `lib:${pack.libraryPackId}`,
          type: c.type,
          question: c.question,
          answer: c.answer,
          alternatives: c.alternatives,
          source: c.source,
          topic: c.topic,
          reversible: c.reversible,
          image_id: null,
          image_path: c.imageUrl,
        })),
      },
      card_stats: [],
    });
  }

  const auth = await requireAuth(req);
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
