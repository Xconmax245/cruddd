/**
 * POST /api/submissions/[id]/review, legacy reviewer decision for a pending submission.
 * Publishing is instant now; this remains only for compatibility with old pending rows.
 * Reviewer or admin only. A reviewer cannot approve their own submission
 * unless they are the only admin (enforced inside the RPC). Rejections need a
 * reason. Approval updates the live library version atomically.
 */


import { z } from "zod";
import { submissionDecisionSchema } from "@/backend/core/validation";
import { ApiError, json, readJson, route } from "@/backend/server/http";
import { requireRoleAuth } from "@/backend/server/auth";
import { getUserClient } from "@/backend/server/supabase";
import { rpcError } from "@/backend/server/rpc";

interface Ctx {
  params: Promise<{ id: string }>;
}

export const POST = route<Ctx>(async (req, ctx) => {
  const auth = await requireRoleAuth(req, "reviewer");
  const id = z.string().uuid().parse((await ctx.params).id);
  const body = (await readJson(req, submissionDecisionSchema.omit({ submission_id: true }), 8 * 1024)) as {
    decision: "approved" | "rejected";
    reason?: string;
  };
  const reason = typeof body.reason === "string" ? body.reason : "";
  if (body.decision === "rejected" && reason.trim().length === 0) {
    throw new ApiError("VALIDATION_ERROR", "Give a reason when rejecting a submission.");
  }

  const { data, error } = await getUserClient(auth.token).rpc("crudd_review_submission", {
    p_submission_id: id,
    p_decision: body.decision,
    p_reason: reason,
  });
  if (error) throw rpcError(error);
  return json({ submission: data });
});
