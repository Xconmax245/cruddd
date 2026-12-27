/**
 * GET/PATCH /api/profile
 * A signed-in user may read and change only their own display name. Role,
 * disabled and must_change_password are never accepted here; the database
 * trigger blocks any attempt to change them even via direct PostgREST calls.
 */

import type { NextRequest } from "next/server";
import { profileUpdateSchema } from "@/backend/core/validation";
import { json, readJson, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { getAdminClient, getUserClient } from "@/backend/server/supabase";
import { rpcError } from "@/backend/server/rpc";

export const dynamic = "force-dynamic";

export const GET = route(async (req: NextRequest) => {
  const ctx = await requireAuth(req);
  return json({ profile: ctx.profile });
});

export const PATCH = route(async (req: NextRequest) => {
  const ctx = await requireAuth(req);
  const { name } = await readJson(req, profileUpdateSchema, 4 * 1024);
  // RPC is SECURITY DEFINER but only updates the caller's own name.
  const { data, error } = await getUserClient(ctx.token).rpc("crudd_update_my_name", { p_name: name });
  if (error) throw rpcError(error);
  // Reload with the admin client so the response has the same shape as GET.
  const { data: profile } = await getAdminClient()
    .from("profiles")
    .select("id, name, role, disabled, must_change_password, created_at")
    .eq("id", ctx.user.id)
    .single();
  return json({ profile: profile ?? data });
});
