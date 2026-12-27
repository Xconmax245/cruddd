/**
 * GET  /api/reports?status=open|resolved|dismissed, reviewers see the report
 *      queue (with the card snapshot they point to); students see their own.
 * POST /api/reports, report a library card (card_ref, reason, note).
 *
 * `card_ref` for library cards is the frozen snapshot id
 * ("<source_pack_id>:<card_id>"), which is stable across library versions.
 */

import type { NextRequest } from "next/server";
import { reportInputSchema } from "@/backend/core/validation";
import { ROLE_RANK, type LibrarySnapshot } from "@/backend/core/types";
import { ApiError, json, readJson, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { enforceRateLimit, RATE_LIMITS } from "@/backend/server/rate-limit";
import { getUserClient, getAdminClient } from "@/backend/server/supabase";
import { rpcError, throwIfError } from "@/backend/server/rpc";

export const dynamic = "force-dynamic";

const STATUSES = new Set(["open", "resolved", "dismissed"]);

interface VersionRow {
  id: string;
  library_pack_id: string;
  snapshot: LibrarySnapshot;
}

/** Find the currently published library version containing a snapshot card id. */
async function findLiveCard(cardRef: string): Promise<{ version: VersionRow; library_hidden: boolean } | null> {
  const admin = getAdminClient();
  // jsonb containment: snapshot.cards contains an element with this id.
  const { data: versions, error } = await admin
    .from("library_versions")
    .select("id, library_pack_id, snapshot")
    .contains("snapshot", { cards: [{ id: cardRef }] })
    .limit(20);
  if (error) return null;
  for (const v of (versions ?? []) as VersionRow[]) {
    const { data: lib } = await admin
      .from("library_packs")
      .select("id, current_version_id, hidden")
      .eq("id", v.library_pack_id)
      .maybeSingle();
    if (lib && lib.current_version_id === v.id && !lib.hidden) {
      return { version: v, library_hidden: lib.hidden };
    }
  }
  return null;
}

export const GET = route(async (req: NextRequest) => {
  const auth = await requireAuth(req);
  const url = new URL(req.url);
  const supabase = getUserClient(auth.token);
  const isReviewer = ROLE_RANK[auth.profile.role] >= ROLE_RANK.reviewer;

  if (isReviewer && url.searchParams.get("scope") !== "mine") {
    const status = url.searchParams.get("status") ?? "open";
    let query = supabase
      .from("reports")
      .select("id, card_ref, reporter_id, reason, note, status, resolved_by, resolved_at, resolution_note, created_at")
      .order("created_at", { ascending: false })
      .limit(200);
    if (STATUSES.has(status)) query = query.eq("status", status);
    const { data, error } = await query;
    throwIfError(error);

    // Resolve each reported card to its library pack + card snapshot so the
    // reviewer can see context without leaving the queue.
    const distinctRefs = Array.from(new Set((data ?? []).map((r) => r.card_ref)));
    const context = new Map<string, { library_pack_id: string; pack_title: string; card: LibrarySnapshot["cards"][number] | null }>();
    for (const ref of distinctRefs) {
      const live = await findLiveCard(ref);
      if (!live) continue;
      const card = (live.version.snapshot.cards ?? []).find((c) => c.id === ref) ?? null;
      context.set(ref, {
        library_pack_id: live.version.library_pack_id,
        pack_title: live.version.snapshot.pack?.title ?? "Library pack",
        card,
      });
    }

    return json({
      reports: (data ?? []).map((r) => ({
        ...r,
        library_pack_id: context.get(r.card_ref)?.library_pack_id ?? null,
        pack_title: context.get(r.card_ref)?.pack_title ?? null,
        card: context.get(r.card_ref)?.card ?? null,
      })),
    });
  }

  const { data, error } = await supabase
    .from("reports")
    .select("id, card_ref, reason, note, status, resolution_note, resolved_at, created_at")
    .eq("reporter_id", auth.user.id)
    .order("created_at", { ascending: false })
    .limit(100);
  throwIfError(error);
  return json({ reports: data ?? [] });
});

export const POST = route(async (req: NextRequest) => {
  const auth = await requireAuth(req);
  await enforceRateLimit(RATE_LIMITS.report, auth.user.id);
  const input = await readJson(req, reportInputSchema, 8 * 1024);

  // The card must be a currently published library card.
  const live = await findLiveCard(input.card_ref);
  if (!live) throw new ApiError("NOT_FOUND", "That library card was not found.");

  const { data, error } = await getUserClient(auth.token).rpc("crudd_create_report", {
    p_card_ref: input.card_ref,
    p_reason: input.reason,
    p_note: input.note,
  });
  if (error) throw rpcError(error);
  return json({ report: data }, { status: 201 });
});
