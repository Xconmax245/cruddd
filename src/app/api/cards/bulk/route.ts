/**
 * POST /api/cards/bulk, save many cards for one pack in a single request.
 *
 * Used by saves that create or replace a whole pack's cards (paste import,
 * pack editor). Same validation and rules as POST /api/cards: limits, "|"
 * rules, pack ownership (through RLS), newest-edit-wins, 500-card cap.
 */

import type { NextRequest } from "next/server";
import { z } from "zod";
import { cardInputSchema } from "@/backend/core/validation";
import { LIMITS } from "@/backend/core/types";
import { ApiError, json, readJson, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { getUserClient } from "@/backend/server/supabase";
import { rpcError, throwIfError } from "@/backend/server/rpc";

const bulkCardSchema = z.intersection(cardInputSchema, z.object({ id: z.string().uuid() }));

const bodySchema = z.object({
  pack_id: z.string().uuid(),
  cards: z.array(bulkCardSchema).max(LIMITS.cardsPerPack).default([]),
  deleted_card_ids: z.array(z.string().uuid()).max(LIMITS.cardsPerPack).default([]),
});

const MAX_BULK_BYTES = 1024 * 1024;

export const POST = route(async (req: NextRequest) => {
  const auth = await requireAuth(req);
  const input = await readJson(req, bodySchema, MAX_BULK_BYTES);
  const supabase = getUserClient(auth.token);
  const now = new Date().toISOString();

  // Existing rows in this pack, for newest-edit-wins and the 500-card cap.
  const { data: existing, error: readError } = await supabase
    .from("cards")
    .select("id, updated_at, deleted_at")
    .eq("pack_id", input.pack_id);
  if (readError) throw rpcError(readError);

  const existingById = new Map(
    (existing ?? []).map((row) => [row.id as string, row as { id: string; updated_at: string; deleted_at: string | null }]),
  );

  const rows: Array<Record<string, unknown>> = [];
  for (const card of input.cards) {
    const stored = existingById.get(card.id);
    if (stored && (!card.updated_at || new Date(card.updated_at) <= new Date(stored.updated_at))) {
      continue;
    }
    rows.push({
      id: card.id,
      pack_id: input.pack_id,
      type: card.type,
      question: card.question,
      answer: card.answer,
      alternatives: card.alternatives,
      source: card.source,
      topic: card.topic,
      reversible: card.reversible,
      image_id: card.image_id,
      ...(card.position !== undefined ? { position: card.position } : {}),
      updated_at: card.updated_at ?? now,
      deleted_at: null,
    });
  }

  // Guard the per-pack cap explicitly: a multi-row upsert cannot rely on the
  // row trigger seeing rows written earlier in the same statement.
  const incomingIds = new Set(rows.map((row) => row.id as string));
  const remainingLive = (existing ?? []).filter(
    (row) => row.deleted_at === null && !incomingIds.has(row.id as string),
  ).length;
  if (remainingLive + rows.length > LIMITS.cardsPerPack) {
    throw new ApiError("VALIDATION_ERROR", `A pack can hold at most ${LIMITS.cardsPerPack} cards.`);
  }

  if (rows.length > 0) {
    const { error } = await supabase.from("cards").upsert(rows, { onConflict: "id" });
    if (error) throw rpcError(error);
  }

  const deleted = input.deleted_card_ids;
  for (let i = 0; i < deleted.length; i += 100) {
    const chunk = deleted.slice(i, i + 100);
    const { error } = await supabase
      .from("cards")
      .update({ deleted_at: now })
      .in("id", chunk)
      .eq("pack_id", input.pack_id)
      .is("deleted_at", null);
    throwIfError(error);
  }

  return json({ saved: rows.length, stale: input.cards.length - rows.length, deleted: deleted.length });
});
