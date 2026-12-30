/**
 * GET  /api/submissions, the caller's submissions, or (reviewer+) submission
 *      history with ?status=pending|approved|rejected.
 * POST /api/submissions, publish a pack to the library immediately (frozen
 *      snapshot, auto-approved and live in the same transaction).
 *
 * Rate-limited per user. The actual snapshot is built server-side by the
 * SECURITY DEFINER RPC, so a client cannot submit arbitrary content.
 */

import type { NextRequest } from "next/server";
import { submissionInputSchema } from "@/backend/core/validation";
import { ROLE_RANK } from "@/backend/core/types";
import { json, readJson, route } from "@/backend/server/http";
import { requireAuth, requireRole } from "@/backend/server/auth";
import { enforceRateLimit, RATE_LIMITS } from "@/backend/server/rate-limit";
import { getUserClient, getAdminClient } from "@/backend/server/supabase";
import { rpcError, throwIfError } from "@/backend/server/rpc";

export const dynamic = "force-dynamic";

const STATUSES = new Set(["pending", "approved", "rejected", "withdrawn"]);

export const GET = route(async (req: NextRequest) => {
  const auth = await requireAuth(req);
  const url = new URL(req.url);
  const scope = url.searchParams.get("scope") ?? "mine";
  const statusParam = url.searchParams.get("status") ?? "";
  const supabase = getUserClient(auth.token);

  if (scope === "queue" || scope === "all") {
    requireRole(auth, "reviewer");
    const status = STATUSES.has(statusParam) ? statusParam : scope === "queue" ? "pending" : "";
    let query = supabase
      .from("submissions")
      .select("id, pack_id, submitted_by, status, reason, note, reviewed_by, reviewed_at, created_at, snapshot, content_hash")
      .order("created_at", { ascending: false })
      .limit(100);
    if (status) query = query.eq("status", status);
    const { data, error } = await query;
    throwIfError(error);

    // Attach submitter names for the review UI (profile RLS allows admins only,
    // so reviewers get names through the admin client for the listed ids).
    const ids = Array.from(new Set((data ?? []).map((s) => s.submitted_by)));
    const names = new Map<string, string>();
    if (ids.length > 0) {
      const { data: profiles } = await getAdminClient().from("profiles").select("id, name").in("id", ids);
      for (const p of profiles ?? []) names.set(p.id, p.name);
    }
    return json({
      submissions: (data ?? []).map((s) => ({ ...s, submitted_by_name: names.get(s.submitted_by) ?? "Student" })),
    });
  }

  // My submissions (default), including their live library status.
  const { data: rows, error } = await supabase
    .from("submissions")
    .select("id, pack_id, status, reason, note, reviewed_at, created_at, content_hash")
    .eq("submitted_by", auth.user.id)
    .order("created_at", { ascending: false })
    .limit(100);
  throwIfError(error);

  const packIds = Array.from(new Set((rows ?? []).map((r) => r.pack_id)));
  const libBySource = new Map<string, { library_pack_id: string; current_version_id: string | null; hidden: boolean }>();
  if (packIds.length > 0) {
    const { data: libs } = await supabase
      .from("library_packs")
      .select("id, source_pack_id, current_version_id, hidden")
      .in("source_pack_id", packIds);
    for (const l of libs ?? []) {
      if (l.source_pack_id) libBySource.set(l.source_pack_id, { library_pack_id: l.id, current_version_id: l.current_version_id, hidden: l.hidden });
    }
  }

  return json({
    role: auth.profile.role,
    is_reviewer: ROLE_RANK[auth.profile.role] >= ROLE_RANK.reviewer,
    submissions: (rows ?? []).map((r) => ({
      ...r,
      library: libBySource.get(r.pack_id) ?? null,
    })),
  });
});

export const POST = route(async (req: NextRequest) => {
  const auth = await requireAuth(req);
  await enforceRateLimit(RATE_LIMITS.submission, auth.user.id);
  const input = await readJson(req, submissionInputSchema, 8 * 1024);
  const supabase = getUserClient(auth.token);
  const { data, error } = await supabase.rpc("crudd_submit_pack", { p_pack_id: input.pack_id, p_note: input.note });
  if (error) throw rpcError(error);
  return json({ submission: data }, { status: 201 });
});
