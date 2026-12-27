/**
 * POST /api/cards, create a card in a pack owned by the caller (or upsert by id).
 *
 * The server validates limits, "|" rules, picture-card rules, pack ownership
 * (through RLS) and the 500-card cap (trigger), then re-grades nothing here
 * (grading happens in /api/sync). Idempotent by card id.
 */

import type { NextRequest } from "next/server";
import { z } from "zod";
import { cardInputObjectSchema } from "@/backend/core/validation";
import { json, readJson, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { getUserClient } from "@/backend/server/supabase";
import { rpcError } from "@/backend/server/rpc";

const bodySchema = cardInputObjectSchema.extend({ pack_id: z.string().uuid() });

export const POST = route(async (req: NextRequest) => {
  const auth = await requireAuth(req);
  const input = await readJson(req, bodySchema, 32 * 1024);
  const supabase = getUserClient(auth.token);
  const now = new Date().toISOString();

  const row = {
    pack_id: input.pack_id,
    type: input.type,
    question: input.question,
    answer: input.answer,
    alternatives: input.alternatives,
    source: input.source,
    topic: input.topic,
    reversible: input.reversible,
    image_id: input.image_id,
    ...(input.position !== undefined ? { position: input.position } : {}),
    updated_at: input.updated_at ?? now,
  };

  if (input.id) {
    // Newest edit wins: only overwrite when the incoming edit is newer.
    const { data: existing, error: readError } = await supabase
      .from("cards")
      .select("id, updated_at")
      .eq("id", input.id)
      .maybeSingle();
    if (readError) throw rpcError(readError);
    if (existing && (!input.updated_at || new Date(input.updated_at) <= new Date(existing.updated_at))) {
      return json({ card: null, stale: true });
    }
    const { data, error } = await supabase
      .from("cards")
      .upsert({ id: input.id, ...row, deleted_at: null }, { onConflict: "id" })
      .select("id, pack_id, type, question, answer, alternatives, source, topic, reversible, image_id, position, updated_at")
      .single();
    if (error) throw rpcError(error);
    return json({ card: data }, { status: existing ? 200 : 201 });
  }

  const { data, error } = await supabase
    .from("cards")
    .insert(row)
    .select("id, pack_id, type, question, answer, alternatives, source, topic, reversible, image_id, position, updated_at")
    .single();
  if (error) throw rpcError(error);
  return json({ card: data }, { status: 201 });
});
