/**
 * PATCH /api/submissions/[id], withdraw the caller's own pending submission.
 */


import { z } from "zod";
import { json, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { getUserClient } from "@/backend/server/supabase";
import { rpcError } from "@/backend/server/rpc";

interface Ctx {
  params: Promise<{ id: string }>;
}

export const PATCH = route<Ctx>(async (req, ctx) => {
  const auth = await requireAuth(req);
  const id = z.string().uuid().parse((await ctx.params).id);
  const { data, error } = await getUserClient(auth.token).rpc("crudd_withdraw_submission", { p_submission_id: id });
  if (error) throw rpcError(error);
  return json({ submission: data });
});
