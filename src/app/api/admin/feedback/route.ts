/**
 * Admin feedback + sample pack:
 *   GET  /api/admin/feedback, every user's feedback (newest first).
 *   PATCH /api/admin/feedback, mark feedback read/closed ({ id, status }).
 *   POST /api/admin/feedback, not used; see /api/admin/library for sample import.
 */

import type { NextRequest } from "next/server";
import { z } from "zod";
import { json, readJson, route } from "@/backend/server/http";
import { requireRoleAuth } from "@/backend/server/auth";
import { getUserClient } from "@/backend/server/supabase";
import { throwIfError } from "@/backend/server/rpc";

export const dynamic = "force-dynamic";

export const GET = route(async (req: NextRequest) => {
  const auth = await requireRoleAuth(req, "admin");
  const url = new URL(req.url);
  const status = url.searchParams.get("status");
  let query = getUserClient(auth.token)
    .from("feedback")
    .select("id, user_id, message, status, created_at")
    .order("created_at", { ascending: false })
    .limit(200);
  if (status && ["new", "read", "closed"].includes(status)) query = query.eq("status", status);
  const { data, error } = await query;
  throwIfError(error);
  return json({ feedback: data ?? [] });
});

const patchSchema = z.object({ id: z.string().uuid(), status: z.enum(["new", "read", "closed"]) });

export const PATCH = route(async (req: NextRequest) => {
  const auth = await requireRoleAuth(req, "admin");
  const input = await readJson(req, patchSchema, 2 * 1024);
  const { data, error } = await getUserClient(auth.token)
    .from("feedback")
    .update({ status: input.status })
    .eq("id", input.id)
    .select("id, status")
    .maybeSingle();
  throwIfError(error);
  return json({ feedback: data });
});
