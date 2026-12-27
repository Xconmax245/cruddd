/**
 * POST /api/library/[id]/copy, copy a library pack into the caller's own packs.
 * The copy is a normal private pack the user owns and can edit; the source and
 * library ids are recorded in the description-free pack row only (no link back).
 */


import { z } from "zod";
import { randomUUID } from "node:crypto";
import { ApiError, json, readJson, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { getUserClient } from "@/backend/server/supabase";
import { throwIfError } from "@/backend/server/rpc";
import { LIMITS, type LibrarySnapshot } from "@/backend/core/types";

interface Ctx {
  params: Promise<{ id: string }>;
}

const bodySchema = z.object({
  title: z.string().trim().min(1).max(LIMITS.packTitle).optional(),
  /** Client-generated pack id so a retried copy is idempotent. */
  new_pack_id: z.string().uuid().optional(),
});

export const POST = route<Ctx>(async (req, ctx) => {
  const auth = await requireAuth(req);
  const id = z.string().uuid().parse((await ctx.params).id);
  const raw = await readJson(req, z.unknown(), 4 * 1024);
  const parsed = bodySchema.safeParse(raw ?? {});
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", "Some fields are invalid.");
  const body: { title?: string; new_pack_id?: string } = parsed.data;
  const supabase = getUserClient(auth.token);

  const { data: lib, error } = await supabase
    .from("library_packs")
    .select("id, current_version_id")
    .eq("id", id)
    .eq("hidden", false)
    .maybeSingle();
  throwIfError(error);
  if (!lib || !lib.current_version_id) throw new ApiError("NOT_FOUND", "Library pack not found.");
  const { data: version, error: versionError } = await supabase
    .from("library_versions")
    .select("id, snapshot")
    .eq("id", lib.current_version_id)
    .eq("library_pack_id", lib.id)
    .maybeSingle();
  throwIfError(versionError);
  if (!version) throw new ApiError("NOT_FOUND", "Library pack not found.");

  const snapshot = version.snapshot as LibrarySnapshot;
  const textCards = (snapshot.cards ?? []).filter((c) => c.type === "text");
  if (textCards.length > LIMITS.cardsPerPack) throw new ApiError("VALIDATION_ERROR", "That pack is too large to copy.");

  const packId = body.new_pack_id ?? randomUUID();
  const { data: existing } = await supabase.from("packs").select("id").eq("id", packId).maybeSingle();
  if (existing) {
    // Idempotent retry: only reuse if it belongs to the caller (RLS hides others anyway).
    return json({ pack_id: packId, already_copied: true });
  }

  const now = new Date().toISOString();
  const { error: packError } = await supabase.from("packs").insert({
    id: packId,
    owner_id: auth.user.id,
    title: (body.title ?? snapshot.pack?.title ?? "Copied pack").slice(0, LIMITS.packTitle),
    course: (snapshot.pack?.course ?? "").slice(0, LIMITS.packCourse),
    description: (snapshot.pack?.description ?? "").slice(0, LIMITS.packDescription),
    updated_at: now,
  });
  if (packError) throw new ApiError("INTERNAL_ERROR", "Could not copy the pack. Please try again.");

  const rows = textCards.map((card, index) => ({
    id: randomUUID(),
    pack_id: packId,
    type: "text" as const,
    question: card.question,
    answer: card.answer,
    alternatives: card.alternatives,
    source: card.source,
    topic: card.topic,
    reversible: card.reversible,
    position: index,
    updated_at: now,
  }));
  const { error: cardsError } = await supabase.from("cards").insert(rows);
  if (cardsError) {
    await supabase.from("packs").delete().eq("id", packId);
    throwIfError(cardsError);
  }

  return json({ pack_id: packId, card_count: rows.length }, { status: 201 });
});
