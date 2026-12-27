/**
 * POST /api/reports/[id]/resolve, reviewer resolves or dismisses an open report.
 */


import { z } from "zod";
import { reportResolveSchema } from "@/backend/core/validation";
import { json, readJson, route } from "@/backend/server/http";
import { requireRoleAuth } from "@/backend/server/auth";
import { getUserClient } from "@/backend/server/supabase";
import { rpcError } from "@/backend/server/rpc";

interface Ctx {
  params: Promise<{ id: string }>;
}

export const POST = route<Ctx>(async (req, ctx) => {
  const auth = await requireRoleAuth(req, "reviewer");
  const id = z.string().uuid().parse((await ctx.params).id);
  const body = await readJson(req, reportResolveSchema.omit({ id: true }), 8 * 1024);
  const { data, error } = await getUserClient(auth.token).rpc("crudd_resolve_report", {
    p_report_id: id,
    p_status: body.status,
    p_note: body.note,
  });
  if (error) throw rpcError(error);
  return json({ report: data });
});
