/**
 * GET    /api/packs/[id], pack detail with live cards and masks.
 * PATCH  /api/packs/[id], edit title/course/description.
 * DELETE /api/packs/[id], soft delete (cards must be deleted with confirmation in UI).
 */


import { z } from "zod";
import { packInputSchema } from "@/backend/core/validation";
import { ApiError, json, readJson, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { getUserClient } from "@/backend/server/supabase";
import { rpcError, throwIfError } from "@/backend/server/rpc";

export const dynamic = "force-dynamic";

interface Ctx {
  params: Promise<{ id: string }>;
}

const uuidSchema = z.string().uuid();

async function packId(ctx: Ctx): Promise<string> {
  const { id } = await ctx.params;
  return uuidSchema.parse(id);
}

export const GET = route<Ctx>(async (req, ctx) => {
  const auth = await requireAuth(req);
  const id = await packId(ctx);
  const supabase = getUserClient(auth.token);

  const { data: pack, error } = await supabase
    .from("packs")
    .select("id, title, course, description, updated_at")
    .eq("id", id)
    .eq("owner_id", auth.user.id)
    .is("deleted_at", null)
    .maybeSingle();
  throwIfError(error);
  if (!pack) throw new ApiError("NOT_FOUND", "Pack not found.");

  const { data: cards, error: cardError } = await supabase
    .from("cards")
    .select("id, type, question, answer, alternatives, source, topic, reversible, image_id, position, updated_at")
    .eq("pack_id", id)
    .is("deleted_at", null)
    .order("position", { ascending: true })
    .order("updated_at", { ascending: true });
  throwIfError(cardError);

  const imageIds = Array.from(new Set((cards ?? []).map((c) => c.image_id).filter(Boolean))) as string[];
  let masks: Array<{ id: string; card_id: string; x: number; y: number; w: number; h: number; answer: string; position: number }> = [];
  if (cards && cards.length > 0) {
    const { data: maskRows, error: maskError } = await supabase
      .from("image_masks")
      .select("id, card_id, x, y, w, h, answer, position")
      .in("card_id", cards.map((c) => c.id))
      .order("position", { ascending: true });
    throwIfError(maskError);
    masks = (maskRows ?? []).map((m) => ({ ...m, x: Number(m.x), y: Number(m.y), w: Number(m.w), h: Number(m.h) }));
  }

  // Images are recorded per card for mask editing; bytes are fetched through /api/images.
  const images = imageIds.map((imageId) => ({ id: imageId, url: `/api/images/${imageId}` }));

  return json({ pack, cards: cards ?? [], masks, images });
});

export const PATCH = route<Ctx>(async (req, ctx) => {
  const auth = await requireAuth(req);
  const id = await packId(ctx);
  const input = await readJson(req, packInputSchema.omit({ id: true }), 16 * 1024);
  const supabase = getUserClient(auth.token);

  // Newest edit wins: an equal or older timestamp is a retry and changes nothing.
  if (input.updated_at) {
    const { data: existing, error: readError } = await supabase
      .from("packs")
      .select("id, updated_at")
      .eq("id", id)
      .eq("owner_id", auth.user.id)
      .is("deleted_at", null)
      .maybeSingle();
    if (readError) throw rpcError(readError);
    if (!existing) throw new ApiError("NOT_FOUND", "Pack not found.");
    if (new Date(input.updated_at) <= new Date(existing.updated_at)) {
      return json({ pack: null, stale: true });
    }
  }

  const { data, error } = await supabase
    .from("packs")
    .update({
      title: input.title,
      course: input.course,
      description: input.description,
      updated_at: input.updated_at ?? new Date().toISOString(),
    })
    .eq("id", id)
    .eq("owner_id", auth.user.id)
    .is("deleted_at", null)
    .select("id, title, course, description, updated_at")
    .maybeSingle();
  if (error) throw rpcError(error);
  if (!data) throw new ApiError("NOT_FOUND", "Pack not found.");
  return json({ pack: data });
});

export const DELETE = route<Ctx>(async (req, ctx) => {
  const auth = await requireAuth(req);
  const id = await packId(ctx);
  const supabase = getUserClient(auth.token);

  // Soft delete. Snapshots already submitted or approved stay intact by design.
  const { data, error } = await supabase
    .from("packs")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", id)
    .eq("owner_id", auth.user.id)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();
  if (error) throw rpcError(error);
  if (!data) throw new ApiError("NOT_FOUND", "Pack not found.");
  return json({ ok: true, id });
});
