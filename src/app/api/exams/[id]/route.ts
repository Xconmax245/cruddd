/**
 * GET    /api/exams/[id], one exam with its recalculated plan.
 * PATCH  /api/exams/[id], edit name/date/packs.
 * DELETE /api/exams/[id], remove the exam.
 * POST   /api/exams/[id], archive the exam (also set automatically after the date).
 */


import { z } from "zod";
import { examInputSchema } from "@/backend/core/validation";
import { ApiError, json, readJson, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { getUserClient } from "@/backend/server/supabase";
import { rpcError, throwIfError } from "@/backend/server/rpc";

export const dynamic = "force-dynamic";

interface Ctx {
  params: Promise<{ id: string }>;
}

async function examId(ctx: Ctx): Promise<string> {
  return z.string().uuid().parse((await ctx.params).id);
}

export const GET = route<Ctx>(async (req, ctx) => {
  const auth = await requireAuth(req);
  const id = await examId(ctx);
  const supabase = getUserClient(auth.token);
  const { data: exam, error } = await supabase
    .from("exams")
    .select("id, name, date, pack_refs, created_at, updated_at, archived_at")
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  throwIfError(error);
  if (!exam) throw new ApiError("NOT_FOUND", "Exam not found.");
  const { data: plan, error: planError } = await supabase.rpc("crudd_exam_plan", { p_exam_id: id });
  if (planError) throw rpcError(planError);
  return json({ exam, plan });
});

export const PATCH = route<Ctx>(async (req, ctx) => {
  const auth = await requireAuth(req);
  const id = await examId(ctx);
  const input = await readJson(req, examInputSchema.omit({ id: true }), 8 * 1024);
  const supabase = getUserClient(auth.token);
  const { data, error } = await supabase
    .from("exams")
    .update({ name: input.name, date: input.date, pack_refs: input.pack_refs, updated_at: input.updated_at ?? new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .select("id, name, date, pack_refs, created_at, updated_at, archived_at")
    .maybeSingle();
  if (error) throw rpcError(error);
  if (!data) throw new ApiError("NOT_FOUND", "Exam not found.");
  return json({ exam: data });
});

export const DELETE = route<Ctx>(async (req, ctx) => {
  const auth = await requireAuth(req);
  const id = await examId(ctx);
  const { data, error } = await getUserClient(auth.token)
    .from("exams")
    .delete()
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .select("id")
    .maybeSingle();
  throwIfError(error);
  if (!data) throw new ApiError("NOT_FOUND", "Exam not found.");
  return json({ ok: true, id });
});

export const POST = route<Ctx>(async (req, ctx) => {
  const auth = await requireAuth(req);
  const id = await examId(ctx);
  const { data, error } = await getUserClient(auth.token)
    .from("exams")
    .update({ archived_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", auth.user.id)
    .is("archived_at", null)
    .select("id, archived_at")
    .maybeSingle();
  throwIfError(error);
  if (!data) throw new ApiError("NOT_FOUND", "Exam not found.");
  return json({ exam: data });
});
