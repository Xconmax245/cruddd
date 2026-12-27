/**
 * GET  /api/exams, the caller's exams with live plan figures (days left,
 *      remaining, daily target, today's progress). Recalculated on every read.
 * POST /api/exams, create or update an exam (name, date, packs).
 */

import type { NextRequest } from "next/server";
import { examInputSchema } from "@/backend/core/validation";
import { ApiError, json, readJson, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { getUserClient } from "@/backend/server/supabase";
import { rpcError, throwIfError } from "@/backend/server/rpc";

export const dynamic = "force-dynamic";

export const GET = route(async (req: NextRequest) => {
  const auth = await requireAuth(req);
  const supabase = getUserClient(auth.token);
  const { data: exams, error } = await supabase
    .from("exams")
    .select("id, name, date, pack_refs, created_at, updated_at, archived_at")
    .eq("user_id", auth.user.id)
    .order("date", { ascending: true });
  throwIfError(error);

  const plans = [];
  for (const exam of exams ?? []) {
    const { data: plan, error: planError } = await supabase.rpc("crudd_exam_plan", { p_exam_id: exam.id });
    if (planError) throw rpcError(planError);
    plans.push({ ...exam, plan });
  }
  return json({ exams: plans });
});

export const POST = route(async (req: NextRequest) => {
  const auth = await requireAuth(req);
  const input = await readJson(req, examInputSchema, 8 * 1024);
  const supabase = getUserClient(auth.token);
  const now = new Date().toISOString();

  if (input.id) {
    const { data, error } = await supabase
      .from("exams")
      .update({ name: input.name, date: input.date, pack_refs: input.pack_refs, updated_at: input.updated_at ?? now })
      .eq("id", input.id)
      .eq("user_id", auth.user.id)
      .select("id, name, date, pack_refs, created_at, updated_at, archived_at")
      .maybeSingle();
    if (error) throw rpcError(error);
    if (!data) throw new ApiError("NOT_FOUND", "Exam not found.");
    return json({ exam: data });
  }

  const { data, error } = await supabase
    .from("exams")
    .insert({ user_id: auth.user.id, name: input.name, date: input.date, pack_refs: input.pack_refs, updated_at: now })
    .select("id, name, date, pack_refs, created_at, updated_at, archived_at")
    .single();
  if (error) throw rpcError(error);
  return json({ exam: data }, { status: 201 });
});
