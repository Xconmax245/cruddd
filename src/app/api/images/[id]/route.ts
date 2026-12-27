/**
 * GET /api/images/[id], signed, short-lived URL for the caller's own image.
 * DELETE /api/images/[id], delete an image only if no snapshot still uses it.
 *
 * Snapshots (submissions pending/approved, library versions, challenges) keep
 * images they reference (BUILD_DIRECTIVE §8). Deletion is refused otherwise.
 */


import { z } from "zod";
import { ApiError, json, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { getAdminClient } from "@/backend/server/supabase";
import { getServerEnv } from "@/backend/server/env";
import { rpcError } from "@/backend/server/rpc";

export const dynamic = "force-dynamic";

interface Ctx {
  params: Promise<{ id: string }>;
}

async function imageId(ctx: Ctx): Promise<string> {
  return z.string().uuid().parse((await ctx.params).id);
}

export const GET = route<Ctx>(async (req, ctx) => {
  const auth = await requireAuth(req);
  const id = await imageId(ctx);
  const admin = getAdminClient();
  const { data: image, error } = await admin
    .from("images")
    .select("id, owner_id, path")
    .eq("id", id)
    .maybeSingle();
  if (error) throw rpcError(error);
  if (!image || image.owner_id !== auth.user.id) throw new ApiError("NOT_FOUND", "Image not found.");

  const env = getServerEnv();
  const { data: signed, error: signError } = await admin.storage.from(env.imagesBucket).createSignedUrl(image.path, 60 * 10);
  if (signError || !signed) throw new ApiError("INTERNAL_ERROR", "Could not load the image.");
  return json({ image: { id: image.id, url: signed.signedUrl, expires_in: 600 } });
});

export const DELETE = route<Ctx>(async (req, ctx) => {
  const auth = await requireAuth(req);
  const id = await imageId(ctx);
  const admin = getAdminClient();
  const { data: image, error } = await admin
    .from("images")
    .select("id, owner_id, path")
    .eq("id", id)
    .maybeSingle();
  if (error) throw rpcError(error);
  if (!image || image.owner_id !== auth.user.id) throw new ApiError("NOT_FOUND", "Image not found.");

  // Refuse when any snapshot still uses this image path (also enforced by trigger).
  const { data: inSnapshot, error: snapshotError } = await admin.rpc("crudd_image_path_in_snapshots", { p_path: image.path });
  if (snapshotError) throw rpcError(snapshotError);
  if (inSnapshot === true) {
    throw new ApiError("CONFLICT", "This image is used by a submitted, library or challenge snapshot and must be kept.");
  }

  // Detach from cards first so the foreign key does not block, then delete.
  const { error: detachError } = await admin.from("cards").update({ image_id: null }).eq("image_id", id);
  if (detachError) throw rpcError(detachError);
  const { error: deleteError } = await admin.from("images").delete().eq("id", id).eq("owner_id", auth.user.id);
  if (deleteError) throw rpcError(deleteError);

  const env = getServerEnv();
  await admin.storage.from(env.imagesBucket).remove([image.path]).catch(() => undefined);
  return json({ ok: true, id });
});
