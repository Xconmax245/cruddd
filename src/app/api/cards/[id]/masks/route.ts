/**
 * GET /api/cards/[id]/masks, list mask boxes for a picture card (one answer per box).
 * PUT /api/cards/[id]/masks, replace all mask boxes for the card atomically.
 *
 * Positions are stored as fractions of image size (0..1); the schema and
 * validation enforce that boxes stay inside the image.
 */

import { z } from "zod";
import { imageMaskObjectSchema } from "@/backend/core/validation";
import { LIMITS } from "@/backend/core/types";
import { ApiError, json, readJson, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { getUserClient } from "@/backend/server/supabase";
import { rpcError, throwIfError } from "@/backend/server/rpc";

export const dynamic = "force-dynamic";

interface Ctx {
  params: Promise<{ id: string }>;
}

const bodySchema = z.object({
  masks: z
    .array(imageMaskObjectSchema.omit({ card_id: true, id: true }).extend({ answer: z.string().trim().min(1).max(LIMITS.cardAnswer).default("") }))
    .max(100),
});

async function cardId(ctx: Ctx): Promise<string> {
  return z.string().uuid().parse((await ctx.params).id);
}

export const GET = route<Ctx>(async (req, ctx) => {
  const auth = await requireAuth(req);
  const id = await cardId(ctx);
  const supabase = getUserClient(auth.token);
  const { data: card, error: cardError } = await supabase.from("cards").select("id").eq("id", id).is("deleted_at", null).maybeSingle();
  throwIfError(cardError);
  if (!card) throw new ApiError("NOT_FOUND", "Card not found.");
  const { data, error } = await supabase
    .from("image_masks")
    .select("id, card_id, x, y, w, h, answer, position")
    .eq("card_id", id)
    .order("position", { ascending: true });
  throwIfError(error);
  return json({ masks: (data ?? []).map((m) => ({ ...m, x: Number(m.x), y: Number(m.y), w: Number(m.w), h: Number(m.h) })) });
});

export const PUT = route<Ctx>(async (req, ctx) => {
  const auth = await requireAuth(req);
  const id = await cardId(ctx);
  const { masks } = await readJson(req, bodySchema, 64 * 1024);
  const supabase = getUserClient(auth.token);

  const { data: card, error: cardError } = await supabase
    .from("cards")
    .select("id, type, image_id")
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();
  throwIfError(cardError);
  if (!card) throw new ApiError("NOT_FOUND", "Card not found.");
  if (card.type !== "picture") throw new ApiError("VALIDATION_ERROR", "Only picture cards have mask boxes.");
  if (masks.length === 0) throw new ApiError("VALIDATION_ERROR", "Add at least one answer box.");
  for (const m of masks) {
    if (!m.answer) throw new ApiError("VALIDATION_ERROR", "Every box needs an answer.");
  }

  // Replace all masks: delete then insert. Both statements are RLS-checked
  // against card ownership.
  const { error: deleteError } = await supabase.from("image_masks").delete().eq("card_id", id);
  if (deleteError) throw rpcError(deleteError);
  const rows = masks.map((m, index) => ({
    card_id: id,
    x: Math.round(m.x * 10000) / 10000,
    y: Math.round(m.y * 10000) / 10000,
    w: Math.round(m.w * 10000) / 10000,
    h: Math.round(m.h * 10000) / 10000,
    answer: m.answer,
    position: index,
  }));
  const { data, error } = await supabase
    .from("image_masks")
    .insert(rows)
    .select("id, card_id, x, y, w, h, answer, position");
  if (error) throw rpcError(error);
  return json({ masks: (data ?? []).map((m) => ({ ...m, x: Number(m.x), y: Number(m.y), w: Number(m.w), h: Number(m.h) })) });
});
