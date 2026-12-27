/**
 * GET  /api/challenges?scope=mine, challenges the caller created (codes + results).
 * POST /api/challenges, freeze cards, order and timer at creation.
 *      Body: { pack_ref | library_pack_id, settings: { mode, count, timer_seconds, card_ids? } }
 *
 * The creator must complete a run first; other signed-in users cannot open the
 * link until that first attempt exists (enforced in crudd_get_challenge).
 */

import type { NextRequest } from "next/server";
import { challengeCreateSchema } from "@/backend/core/validation";
import { ApiError, json, readJson, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { enforceRateLimit, RATE_LIMITS } from "@/backend/server/rate-limit";
import { getUserClient } from "@/backend/server/supabase";
import { rpcError, throwIfError } from "@/backend/server/rpc";

export const dynamic = "force-dynamic";

export const GET = route(async (req: NextRequest) => {
  const auth = await requireAuth(req);
  const supabase = getUserClient(auth.token);
  const { data, error } = await supabase
    .from("challenges")
    .select("code, snapshot, settings, revoked, created_at")
    .eq("creator_id", auth.user.id)
    .order("created_at", { ascending: false })
    .limit(100);
  throwIfError(error);
  return json({
    challenges: (data ?? []).map((c) => ({
      code: c.code,
      title: (c.snapshot as { title?: string }).title ?? "Challenge",
      course: (c.snapshot as { course?: string }).course ?? "",
      card_count: ((c.snapshot as { cards?: unknown[] }).cards ?? []).length,
      settings: c.settings,
      revoked: c.revoked,
      created_at: c.created_at,
    })),
  });
});

export const POST = route(async (req: NextRequest) => {
  const auth = await requireAuth(req);
  await enforceRateLimit(RATE_LIMITS.challengeCreate, auth.user.id);
  const body = await readJson(req, challengeCreateSchema, 16 * 1024);

  // Determine source: private pack ("pack:<id>") or a library pack id.
  let kind: "pack" | "lib";
  let packId: string;
  if (body.library_pack_id) {
    kind = "lib";
    packId = body.library_pack_id;
  } else if (body.pack_ref?.startsWith("pack:") || body.pack_id) {
    kind = "pack";
    packId = body.pack_id ?? body.pack_ref!.slice("pack:".length);
    if (body.pack_ref && body.pack_id && body.pack_ref !== `pack:${body.pack_id}`) {
      throw new ApiError("VALIDATION_ERROR", "Pack reference does not match the pack id.");
    }
  } else {
    throw new ApiError("VALIDATION_ERROR", "Choose one of your packs or a library pack to challenge with.");
  }

  const supabase = getUserClient(auth.token);
  const { data, error } = await supabase.rpc("crudd_create_challenge", {
    p_kind: kind,
    p_pack_id: packId,
    p_mode: body.settings.mode,
    p_count: body.settings.count,
    p_timer_seconds: body.settings.timer_seconds,
    p_card_ids: body.settings.card_ids ?? null,
  });
  if (error) throw rpcError(error);

  // Tell the creator explicitly that anyone signed in with the link can see those cards.
  return json(
    {
      challenge: {
        code: data.code,
        title: (data.snapshot as { title?: string }).title ?? "Challenge",
        course: (data.snapshot as { course?: string }).course ?? "",
        card_count: ((data.snapshot as { cards?: unknown[] }).cards ?? []).length,
        settings: data.settings,
        revoked: data.revoked,
        created_at: data.created_at,
      },
      notice:
        "Anyone who is signed in and has this link can see these cards. Do not share it outside your department. You must finish your own run before others can play.",
    },
    { status: 201 },
  );
});
