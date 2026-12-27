/**
 * PATCH  /api/cards/[id], edit a card (newest edit wins).
 * DELETE /api/cards/[id], soft delete a card.
 *
 * Ownership is enforced by RLS (cards_update_own / cards_delete_own). Picture
 * card masks are managed through /api/cards/[id]/masks.
 */

import { z } from "zod";
import { cardInputObjectSchema } from "@/backend/core/validation";
import { ApiError, json, readJson, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { getUserClient } from "@/backend/server/supabase";
import { rpcError, throwIfError } from "@/backend/server/rpc";

export const dynamic = "force-dynamic";

interface Ctx {
  params: Promise<{ id: string }>;
}

async function cardId(ctx: Ctx): Promise<string> {
  return z.string().uuid().parse((await ctx.params).id);
}

const SELECT = "id, pack_id, type, question, answer, alternatives, source, topic, reversible, image_id, position, updated_at";

export const PATCH = route<Ctx>(async (req, ctx) => {
  const auth = await requireAuth(req);
  const id = await cardId(ctx);
  const input = await readJson(req, cardInputObjectSchema.omit({ id: true }), 32 * 1024);
  const supabase = getUserClient(auth.token);

  const { data: existing, error: readError } = await supabase
    .from("cards")
    .select("id, updated_at, deleted_at")
    .eq("id", id)
    .maybeSingle();
  if (readError) throw rpcError(readError);
  if (!existing || existing.deleted_at) throw new ApiError("NOT_FOUND", "Card not found.");
  if (!input.updated_at || new Date(input.updated_at) <= new Date(existing.updated_at)) {
    return json({ card: null, stale: true });
  }

  const { data, error } = await supabase
    .from("cards")
    .update({
      type: input.type,
      question: input.question,
      answer: input.answer,
      alternatives: input.alternatives,
      source: input.source,
      topic: input.topic,
      reversible: input.reversible,
      image_id: input.image_id,
      ...(input.position !== undefined ? { position: input.position } : {}),
      updated_at: input.updated_at ?? new Date().toISOString(),
    })
    .eq("id", id)
    .select(SELECT)
    .single();
  if (error) throw rpcError(error);
  return json({ card: data });
});

export const DELETE = route<Ctx>(async (req, ctx) => {
  const auth = await requireAuth(req);
  const id = await cardId(ctx);
  const supabase = getUserClient(auth.token);
  const { data, error } = await supabase
    .from("cards")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", id)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();
  throwIfError(error);
  if (!data) throw new ApiError("NOT_FOUND", "Card not found.");
  return json({ ok: true, id });
});
