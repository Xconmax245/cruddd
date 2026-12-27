/**
 * GET /api/progress/mistakes, the mistake deck: cards that entered on a miss
 * and leave after correct answers on 2 different days since the last miss
 * (BUILD_DIRECTIVE §6). No manual removal exists; only correct answers clear
 * a card.
 */

import type { NextRequest } from "next/server";
import { json, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { getUserClient } from "@/backend/server/supabase";
import { throwIfError } from "@/backend/server/rpc";

export const dynamic = "force-dynamic";

export const GET = route(async (req: NextRequest) => {
  const auth = await requireAuth(req);
  const supabase = getUserClient(auth.token);
  const { data: states, error } = await supabase
    .from("review_state")
    .select("card_ref, stage, due_on, in_mistake_deck, correct_days, last_miss_at, last_correct_at")
    .eq("user_id", auth.user.id)
    .eq("in_mistake_deck", true)
    .order("last_miss_at", { ascending: false, nullsFirst: false })
    .limit(500);
  throwIfError(error);

  const refs = (states ?? []).map((s) => s.card_ref);
  const privateIds = refs.filter((r) => /^[0-9a-f-]{36}$/i.test(r));
  const libraryRefs = refs.filter((r) => !/^[0-9a-f-]{36}$/i.test(r));

  const cardByRef = new Map<string, { question: string; answer: string; source: string; topic: string; type: string; image_id: string | null; pack_id?: string }>();
  if (privateIds.length > 0) {
    const { data: cards } = await supabase
      .from("cards")
      .select("id, pack_id, type, question, answer, source, topic, image_id")
      .in("id", privateIds);
    for (const c of cards ?? []) cardByRef.set(c.id, c);
  }
  if (libraryRefs.length > 0) {
    const { data: versions } = await supabase
      .from("library_versions")
      .select("library_pack_id, snapshot")
      .limit(500);
    for (const v of versions ?? []) {
      const cards = (v.snapshot as { cards?: Array<{ id: string; type: string; question: string; answer: string; source: string; topic: string; image_id: string | null }> }).cards ?? [];
      for (const c of cards) {
        if (libraryRefs.includes(c.id) && !cardByRef.has(c.id)) {
          cardByRef.set(c.id, { ...c, pack_id: `lib:${v.library_pack_id}` });
        }
      }
    }
  }

  const mistakes = (states ?? []).map((s) => ({
    card_ref: s.card_ref,
    stage: s.stage,
    due_on: s.due_on,
    correct_days: s.correct_days ?? [],
    days_correct_since_miss: (s.correct_days ?? []).length,
    last_miss_at: s.last_miss_at,
    last_correct_at: s.last_correct_at,
    card: cardByRef.get(s.card_ref) ?? null,
  }));

  return json({ mistakes });
});
