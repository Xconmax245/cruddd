/**
 * GET /api/progress/topics, weak topics (BUILD_DIRECTIVE §6): accuracy over
 * the last 20 attempts per topic, ranked only for topics with 5 or more
 * attempts, with counts shown.
 */

import type { NextRequest } from "next/server";
import { json, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { getUserClient } from "@/backend/server/supabase";
import { throwIfError } from "@/backend/server/rpc";
import { computeWeakTopics } from "@/backend/core/progress";

export const dynamic = "force-dynamic";

export const GET = route(async (req: NextRequest) => {
  const auth = await requireAuth(req);
  const supabase = getUserClient(auth.token);

  const { data: attempts, error } = await supabase
    .from("attempts")
    .select("card_ref, strict_correct, overridden, answered_at")
    .eq("user_id", auth.user.id)
    .order("answered_at", { ascending: false })
    .limit(10000);
  throwIfError(error);

  // Resolve topics: private cards by id, library cards from the frozen snapshot
  // embedded in the attempt list the client syncs (card_ref -> topic map is
  // derived from cards + library snapshots the user can read).
  const privateIds = new Set<string>();
  const libraryRefs = new Set<string>();
  for (const a of attempts ?? []) {
    if (/^[0-9a-f-]{36}$/i.test(a.card_ref)) privateIds.add(a.card_ref);
    else libraryRefs.add(a.card_ref);
  }

  const topicByRef = new Map<string, string>();
  if (privateIds.size > 0) {
    const { data: cards, error: cError } = await supabase
      .from("cards")
      .select("id, topic")
      .in("id", Array.from(privateIds));
    throwIfError(cError);
    for (const c of cards ?? []) topicByRef.set(c.id, c.topic ?? "");
  }
  if (libraryRefs.size > 0) {
    const { data: versions, error: vError } = await supabase
      .from("library_versions")
      .select("snapshot")
      .not("library_pack_id", "is", null)
      .limit(500);
    throwIfError(vError);
    for (const v of versions ?? []) {
      const cards = (v.snapshot as { cards?: Array<{ id: string; topic?: string }> }).cards ?? [];
      for (const c of cards) {
        if (libraryRefs.has(c.id) && !topicByRef.has(c.id)) topicByRef.set(c.id, c.topic ?? "");
      }
    }
  }

  const stats = computeWeakTopics(
    (attempts ?? []).map((a) => ({
      topic: topicByRef.get(a.card_ref) ?? "",
      strict_correct: a.strict_correct,
      overridden: a.overridden,
      answered_at: a.answered_at,
    })),
  );

  return json({ topics: stats });
});
