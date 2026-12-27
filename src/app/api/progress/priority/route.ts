/**
 * POST /api/progress/priority, order a pack's cards for a priority run
 * (BUILD_DIRECTIVE §6):
 *   sure but wrong > other mistakes > due > new > the rest
 *
 * Signed-in users only; guests get shuffled order on the device.
 * Returns the ordered card refs so run setup can slice the first `count`.
 *
 * Body: { pack_ref: "pack:<id>" | "lib:<id>", mode?: "normal" | "reverse" }
 */

import type { NextRequest } from "next/server";
import { z } from "zod";
import { packModeSchema, packRefSchema } from "@/backend/core/validation";
import { json, readJson, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { getUserClient } from "@/backend/server/supabase";
import { throwIfError } from "@/backend/server/rpc";
import { orderCardsByPriority, type OrderingInput } from "@/backend/core/study";
import { lagosDateOf } from "@/backend/core/dates";
import type { Confidence, ReviewStage } from "@/backend/core/types";

const bodySchema = z.object({
  pack_ref: packRefSchema,
  mode: packModeSchema.default("normal"),
});

interface RefCard {
  id: string;
  type: "text" | "picture";
  reversible: boolean;
}

export const POST = route(async (req: NextRequest) => {
  const auth = await requireAuth(req);
  const body = await readJson(req, bodySchema, 4 * 1024);
  const supabase = getUserClient(auth.token);

  // Collect the pack's cards (private or library current version).
  let cards: RefCard[] = [];
  if (body.pack_ref.startsWith("pack:")) {
    const packId = body.pack_ref.slice(5);
    const { data, error } = await supabase
      .from("cards")
      .select("id, type, reversible, position")
      .eq("pack_id", packId)
      .is("deleted_at", null)
      .order("position", { ascending: true });
    throwIfError(error);
    cards = (data ?? []).map((c) => ({ id: c.id, type: c.type, reversible: c.reversible }));
  } else {
    const libId = body.pack_ref.slice(4);
    const { data: lib, error } = await supabase
      .from("library_packs")
      .select("current_version_id")
      .eq("id", libId)
      .eq("hidden", false)
      .maybeSingle();
    throwIfError(error);
    if (lib?.current_version_id) {
      const { data: version } = await supabase
        .from("library_versions")
        .select("snapshot")
        .eq("id", lib.current_version_id)
        .maybeSingle();
      const snapCards = ((version?.snapshot as { cards?: Array<{ id: string; type: "text" | "picture"; reversible: boolean }> })?.cards) ?? [];
      cards = snapCards.map((c) => ({ id: c.id, type: c.type, reversible: !!c.reversible }));
    }
  }

  if (body.mode === "reverse") cards = cards.filter((c) => c.type === "text" && c.reversible);
  const refs = cards.map((c) => c.id);
  if (refs.length === 0) return json({ pack_ref: body.pack_ref, ordered: [] });

  const { data: states, error: sError } = await supabase
    .from("review_state")
    .select("card_ref, stage, due_on, in_mistake_deck")
    .eq("user_id", auth.user.id)
    .in("card_ref", refs);
  throwIfError(sError);
  const stateByRef = new Map((states ?? []).map((s) => [s.card_ref, s]));

  // Most recent attempt per card (including overrides).
  const { data: attempts, error: aError } = await supabase
    .from("attempts")
    .select("card_ref, confidence, strict_correct, overridden, answered_at")
    .eq("user_id", auth.user.id)
    .in("card_ref", refs)
    .order("answered_at", { ascending: false })
    .limit(5000);
  throwIfError(aError);
  const lastByRef = new Map<string, OrderingInput["last_attempt"]>();
  for (const a of attempts ?? []) {
    if (!lastByRef.has(a.card_ref)) {
      lastByRef.set(a.card_ref, {
        confidence: (a.confidence as Confidence | null) ?? null,
        strict_correct: a.strict_correct,
        overridden: a.overridden,
        answered_at: a.answered_at,
      });
    }
  }

  const day = lagosDateOf(Date.now());
  const inputs: OrderingInput[] = refs.map((ref) => {
    const s = stateByRef.get(ref);
    return {
      card_ref: ref,
      review_state: s ? { stage: s.stage as ReviewStage, due_on: s.due_on, in_mistake_deck: s.in_mistake_deck } : null,
      last_attempt: lastByRef.get(ref) ?? null,
    };
  });
  const ordered = orderCardsByPriority(inputs, day);
  return json({
    pack_ref: body.pack_ref,
    day,
    ordered: ordered.map((o) => o.card_ref),
  });
});
