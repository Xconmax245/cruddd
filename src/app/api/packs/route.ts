/**
 * GET /api/packs, list the caller's private packs.
 * POST /api/packs, create or upsert a pack (idempotent by client id; newest edit wins).
 *
 * RLS enforces owner-only access even if this handler were bypassed.
 */

import type { NextRequest } from "next/server";
import { packInputSchema } from "@/backend/core/validation";
import { ApiError, json, readJson, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { getUserClient } from "@/backend/server/supabase";
import { rpcError, throwIfError } from "@/backend/server/rpc";

export const dynamic = "force-dynamic";

export const GET = route(async (req: NextRequest) => {
  const ctx = await requireAuth(req);
  const supabase = getUserClient(ctx.token);
  const { data, error } = await supabase
    .from("packs")
    .select("id, title, course, description, updated_at")
    .eq("owner_id", ctx.user.id)
    .is("deleted_at", null)
    .order("updated_at", { ascending: false });
  throwIfError(error);
  return json({ packs: data ?? [] });
});

export const POST = route(async (req: NextRequest) => {
  const ctx = await requireAuth(req);
  const input = await readJson(req, packInputSchema, 16 * 1024);
  const supabase = getUserClient(ctx.token);
  const now = new Date().toISOString();

  if (!input.id) {
    const { data, error } = await supabase
      .from("packs")
      .insert({ owner_id: ctx.user.id, title: input.title, course: input.course, description: input.description, updated_at: now })
      .select("id, title, course, description, updated_at")
      .single();
    if (error) throw rpcError(error);
    return json({ pack: data }, { status: 201 });
  }

  // Upsert by id: insert if it is new, otherwise update only when the client
  // edit is newer than the stored row (newest edit wins, BUILD_DIRECTIVE §10).
  const { data: existing, error: readError } = await supabase
    .from("packs")
    .select("id, owner_id, updated_at, deleted_at")
    .eq("id", input.id)
    .maybeSingle();
  if (readError) throw rpcError(readError);

  if (existing && existing.owner_id !== ctx.user.id) {
    throw new ApiError("FORBIDDEN", "You do not have access to that pack.");
  }
  if (existing?.deleted_at) {
    // A deleted pack stays deleted unless its edit is newer than the delete.
    if (!input.updated_at || new Date(input.updated_at) <= new Date(existing.updated_at)) {
      return json({ pack: null, stale: true });
    }
  }
  if (existing && (!input.updated_at || new Date(input.updated_at) <= new Date(existing.updated_at))) {
    return json({ pack: null, stale: true });
  }

  if (existing) {
    const { data, error } = await supabase
      .from("packs")
      .update({
        title: input.title,
        course: input.course,
        description: input.description,
        updated_at: input.updated_at ?? now,
        deleted_at: null,
      })
      .eq("id", input.id)
      .eq("owner_id", ctx.user.id)
      .select("id, title, course, description, updated_at")
      .single();
    if (error) throw rpcError(error);
    return json({ pack: data });
  }

  const { data, error } = await supabase
    .from("packs")
    .insert({
      id: input.id,
      owner_id: ctx.user.id,
      title: input.title,
      course: input.course,
      description: input.description,
      updated_at: input.updated_at ?? now,
    })
    .select("id, title, course, description, updated_at")
    .single();
  if (error) throw rpcError(error);
  return json({ pack: data }, { status: 201 });
});
