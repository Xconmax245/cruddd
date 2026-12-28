/**
 * GET /api/progress/night-before, the data behind the one-tap night-before
 * sheet: current mistake-deck cards split into "sure but wrong" (latest miss
 * was confident) and other mistakes, each with the correct answer and the
 * answer the student typed. Signed-in users only; guests build the same shape
 * on-device from their local packs and attempts.
 */

import type { NextRequest } from "next/server";
import { json, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { getUserClient } from "@/backend/server/supabase";
import { throwIfError } from "@/backend/server/rpc";

export const dynamic = "force-dynamic";

interface AttemptRow {
  card_ref: string;
  typed: string;
  confidence: "sure" | "guessing" | null;
  strict_correct: boolean;
  overridden: boolean;
  answered_at: string;
}

interface CardContent {
  question: string;
  answer: string;
  alternatives: string[];
  source: string;
  topic: string;
}

interface SheetCard extends CardContent {
  card_ref: string;
  typed: string | null;
  last_miss_at: string | null;
  due_on: string | null;
  stage: number | null;
}

const UUID_REF = /^[0-9a-f-]{36}$/i;

export const GET = route(async (req: NextRequest) => {
  const auth = await requireAuth(req);
  const supabase = getUserClient(auth.token);

  const [{ data: states, error: stateError }, { data: attempts, error: attemptError }] = await Promise.all([
    supabase
      .from("review_state")
      .select("card_ref, stage, due_on, last_miss_at")
      .eq("user_id", auth.user.id)
      .eq("in_mistake_deck", true)
      .limit(500),
    supabase
      .from("attempts")
      .select("card_ref, typed, confidence, strict_correct, overridden, answered_at")
      .eq("user_id", auth.user.id)
      .order("answered_at", { ascending: false })
      .limit(5000),
  ]);
  throwIfError(stateError);
  throwIfError(attemptError);

  const rows = (attempts ?? []) as AttemptRow[];
  const latestAny = new Map<string, AttemptRow>();
  const latestWrong = new Map<string, AttemptRow>();
  for (const row of rows) {
    if (!latestAny.has(row.card_ref)) latestAny.set(row.card_ref, row);
    if (!(row.strict_correct || row.overridden) && !latestWrong.has(row.card_ref)) {
      latestWrong.set(row.card_ref, row);
    }
  }

  const stateByRef = new Map(
    ((states ?? []) as Array<{ card_ref: string; stage: number; due_on: string; last_miss_at: string | null }>).map((s) => [
      s.card_ref,
      s,
    ]),
  );

  // A card belongs on the sheet when it is still in the mistake deck, or when
  // its latest attempt was a confident wrong answer ("sure, but wrong").
  const sureWrongRefs = new Set<string>();
  for (const [ref, row] of latestAny) {
    if (!(row.strict_correct || row.overridden) && row.confidence === "sure" && row.typed.trim() !== "") {
      sureWrongRefs.add(ref);
    }
  }
  const candidateRefs = new Set<string>([...stateByRef.keys(), ...sureWrongRefs]);

  const privateIds = [...candidateRefs].filter((ref) => UUID_REF.test(ref));
  const libraryRefs = new Set([...candidateRefs].filter((ref) => !UUID_REF.test(ref)));

  const contentByRef = new Map<string, CardContent>();
  if (privateIds.length > 0) {
    const { data: cards } = await supabase
      .from("cards")
      .select("id, question, answer, alternatives, source, topic")
      .in("id", privateIds)
      .is("deleted_at", null);
    for (const c of cards ?? []) {
      contentByRef.set(c.id, {
        question: c.question ?? "",
        answer: c.answer ?? "",
        alternatives: c.alternatives ?? [],
        source: c.source ?? "",
        topic: c.topic ?? "",
      });
    }
  }
  if (libraryRefs.size > 0) {
    const { data: versions } = await supabase
      .from("library_versions")
      .select("snapshot")
      .limit(1000);
    for (const v of versions ?? []) {
      const cards = ((v.snapshot as { cards?: Array<CardContent & { id: string }> }).cards ?? []) as Array<
        CardContent & { id: string }
      >;
      for (const c of cards) {
        if (libraryRefs.has(c.id) && !contentByRef.has(c.id)) {
          contentByRef.set(c.id, {
            question: c.question ?? "",
            answer: c.answer ?? "",
            alternatives: c.alternatives ?? [],
            source: c.source ?? "",
            topic: c.topic ?? "",
          });
        }
      }
    }
  }

  const sureWrong: SheetCard[] = [];
  const mistakes: SheetCard[] = [];
  for (const ref of candidateRefs) {
    const content = contentByRef.get(ref);
    if (!content || !content.question.trim()) continue;
    const state = stateByRef.get(ref);
    const latest = latestAny.get(ref);
    const wrong = latestWrong.get(ref);
    const isSureWrong =
      latest !== undefined &&
      !(latest.strict_correct || latest.overridden) &&
      latest.confidence === "sure" &&
      latest.typed.trim() !== "";
    const item: SheetCard = {
      card_ref: ref,
      ...content,
      typed: wrong?.typed ?? null,
      last_miss_at: state?.last_miss_at ?? wrong?.answered_at ?? null,
      due_on: state?.due_on ?? null,
      stage: state?.stage ?? null,
    };
    if (isSureWrong) sureWrong.push(item);
    else mistakes.push(item);
  }

  const byRecent = (a: SheetCard, b: SheetCard) =>
    new Date(b.last_miss_at ?? 0).getTime() - new Date(a.last_miss_at ?? 0).getTime();
  const byDue = (a: SheetCard, b: SheetCard) => {
    if (a.due_on !== b.due_on) return (a.due_on ?? "9999-99-99").localeCompare(b.due_on ?? "9999-99-99");
    return byRecent(a, b);
  };
  sureWrong.sort(byRecent);
  mistakes.sort(byDue);

  return json({
    generated_at: new Date().toISOString(),
    name: auth.profile.name,
    sure_wrong: sureWrong.slice(0, 250),
    mistakes: mistakes.slice(0, 250),
  });
});
