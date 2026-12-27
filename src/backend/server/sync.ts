/**
 * Offline sync engine (BUILD_DIRECTIVE §10 & §15).
 *
 * Invariants:
 *  - Idempotent: a repeated sync (same sync_id or same client-generated row ids)
 *    creates no duplicates and re-applying it changes nothing.
 *  - Newest edit wins for packs and cards (by updated_at); a stale edit is skipped.
 *  - Attempts are never discarded: a failed server re-grade still stores the attempt.
 *  - Attempts are graded on the server wherever trusted card content exists
 *    (private cards from the DB, library cards from the frozen snapshot);
 *    picture cards use the owner's box answer; otherwise the device's strict
 *    result is kept.
 *  - Review state is derived on the server from the stored attempts (Lagos dates),
 *    never from client-claimed scheduling, and only from attempts that are newly
 *    inserted in this request.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { SyncRequest } from "@/backend/core/validation";
import type { AttemptInput } from "@/backend/core/validation";
import { gradeCard } from "@/backend/core/grade";
import { lagosDateOf } from "@/backend/core/dates";
import { applyReviewEvent, type ReviewState } from "@/backend/core/scheduling";
import type { PackMode, ReviewStage } from "@/backend/core/types";
import { getAdminClient } from "./supabase";
import { throwIfError } from "./rpc";

interface SyncSummary {
  synced: true;
  sync_id: string;
  packs: { accepted: number; stale: number; rejected: Array<{ id: string; reason: string }> };
  cards: { accepted: number; stale: number; rejected: Array<{ id: string; reason: string }> };
  images: { accepted: number };
  masks: { accepted: number };
  runs: { accepted: number };
  attempts: { accepted: number; duplicates: number; rejected: Array<{ id: string; reason: string }> };
  review_state_updated: number;
  deleted_cards: number;
  deleted_packs: number;
  server_time: string;
}

type RunInfo = { id: string; mode: PackMode; timer: number | null };

function parseSettings(raw: unknown): { mode: PackMode; timer: number | null } {
  const s = (raw ?? {}) as Record<string, unknown>;
  const mode: PackMode = s.mode === "reverse" ? "reverse" : "normal";
  const t = s.timer_seconds;
  const timer = typeof t === "number" && Number.isFinite(t) ? t : null;
  return { mode, timer };
}

/**
 * Newest edit wins. An incoming edit is applied only when it is strictly newer
 * than the stored row; an equal timestamp means the same revision (a retry), so
 * it is a no-op and reported as stale/unchanged instead of "accepted".
 */
function isNewerEdit(incoming: string | undefined, existing: string | null | undefined): boolean {
  if (!incoming) return false;
  if (!existing) return true;
  return new Date(incoming).getTime() > new Date(existing).getTime();
}

/** Resolve trusted card content for grading an attempt, if available. */
async function resolveTrustedCard(
  user: SupabaseClient,
  attempt: AttemptInput,
  mode: PackMode,
): Promise<{ question: string; answer: string; alternatives: string[] } | null> {
  const isPrivate = /^[0-9a-f-]{36}$/i.test(attempt.card_ref);
  const isLibrary = /^[0-9a-f-]{36}:[0-9a-f-]{36}$/i.test(attempt.card_ref);

  if (isPrivate) {
    const { data } = await user
      .from("cards")
      .select("type, question, answer, alternatives")
      .eq("id", attempt.card_ref)
      .maybeSingle();
    if (data) {
      if (data.type === "picture") {
        // Picture prompts are answered per box; the box's answer is the
        // owner-supplied answer the device typed against.
        return attempt.card ? { question: data.question, answer: attempt.card.answer, alternatives: attempt.card.alternatives } : null;
      }
      return { question: data.question, answer: data.answer, alternatives: data.alternatives ?? [] };
    }
  }

  if (isLibrary) {
    const admin = getAdminClient();
    const { data } = await admin
      .from("library_versions")
      .select("snapshot")
      .contains("snapshot", { cards: [{ id: attempt.card_ref }] })
      .limit(10);
    for (const row of data ?? []) {
      const cards = ((row.snapshot as { cards?: Array<{ id: string; question: string; answer: string; alternatives: string[] }> }).cards) ?? [];
      const found = cards.find((c) => c.id === attempt.card_ref);
      if (found) return { question: found.question, answer: found.answer, alternatives: found.alternatives ?? [] };
    }
  }

  // Fall back to the card payload the device sent (e.g. offline-created picture boxes).
  if (attempt.card && attempt.card.type === "text") {
    return { question: attempt.card.question, answer: attempt.card.answer, alternatives: attempt.card.alternatives };
  }
  void mode;
  return null;
}

export async function runSync(user: SupabaseClient, userId: string, payload: SyncRequest): Promise<SyncSummary> {
  const admin = getAdminClient();
  const now = new Date().toISOString();
  const summary: SyncSummary = {
    synced: true,
    sync_id: payload.sync_id,
    packs: { accepted: 0, stale: 0, rejected: [] },
    cards: { accepted: 0, stale: 0, rejected: [] },
    images: { accepted: 0 },
    masks: { accepted: 0 },
    runs: { accepted: 0 },
    attempts: { accepted: 0, duplicates: 0, rejected: [] },
    review_state_updated: 0,
    deleted_cards: 0,
    deleted_packs: 0,
    server_time: now,
  };

  /* ----------------------------- packs ----------------------------- */
  if (payload.packs.length > 0) {
    const ids = payload.packs.map((p) => p.id).filter((v): v is string => !!v);
    const existing = new Map<string, { updated_at: string | null }>();
    if (ids.length > 0) {
      const { data, error } = await user.from("packs").select("id, updated_at").in("id", ids);
      throwIfError(error);
      for (const row of data ?? []) existing.set(row.id, { updated_at: row.updated_at });
    }
    for (const pack of payload.packs) {
      if (pack.id && existing.has(pack.id)) {
        if (!isNewerEdit(pack.updated_at, existing.get(pack.id)?.updated_at)) {
          summary.packs.stale += 1;
          continue;
        }
        const { error } = await user
          .from("packs")
          .update({
            title: pack.title,
            course: pack.course,
            description: pack.description,
            updated_at: pack.updated_at ?? now,
            deleted_at: null,
          })
          .eq("id", pack.id)
          .eq("owner_id", userId);
        if (error) {
          summary.packs.rejected.push({ id: pack.id, reason: "Could not update this pack." });
          continue;
        }
        summary.packs.accepted += 1;
      } else {
        const row = {
          ...(pack.id ? { id: pack.id } : {}),
          owner_id: userId,
          title: pack.title,
          course: pack.course,
          description: pack.description,
          updated_at: pack.updated_at ?? now,
        };
        const { error } = await user.from("packs").upsert(row, { onConflict: "id", ignoreDuplicates: true });
        if (error) {
          summary.packs.rejected.push({ id: pack.id ?? "new", reason: "Could not save this pack." });
          continue;
        }
        summary.packs.accepted += 1;
      }
    }
  }

  /* ---------------------------- images ----------------------------- */
  if (payload.images.length > 0) {
    for (const img of payload.images) {
      // Only metadata for objects already stored under the caller's folder.
      if (!img.path.startsWith(`${userId}/`)) continue;
      const { error } = await user.from("images").upsert(
        {
          ...(img.id ? { id: img.id } : {}),
          owner_id: userId,
          path: img.path,
          width: img.width,
          height: img.height,
          updated_at: img.updated_at ?? now,
        },
        { onConflict: "id", ignoreDuplicates: true },
      );
      if (!error) summary.images.accepted += 1;
    }
  }

  /* ----------------------------- cards ----------------------------- */
  if (payload.cards.length > 0) {
    const ids = payload.cards.map((c) => c.id).filter((v): v is string => !!v);
    const existing = new Map<string, { updated_at: string | null; deleted_at: string | null }>();
    if (ids.length > 0) {
      const { data, error } = await user.from("cards").select("id, updated_at, deleted_at").in("id", ids);
      throwIfError(error);
      for (const row of data ?? []) existing.set(row.id, { updated_at: row.updated_at, deleted_at: row.deleted_at });
    }
    for (const card of payload.cards) {
      const current = card.id ? existing.get(card.id) : undefined;
      if (current) {
        if (!isNewerEdit(card.updated_at, current.updated_at)) {
          summary.cards.stale += 1;
          continue;
        }
        const { error } = await user
          .from("cards")
          .update({
            type: card.type,
            question: card.question,
            answer: card.answer,
            alternatives: card.alternatives,
            source: card.source,
            topic: card.topic,
            reversible: card.reversible,
            image_id: card.image_id,
            ...(card.position !== undefined ? { position: card.position } : {}),
            updated_at: card.updated_at ?? now,
            deleted_at: null,
          })
          .eq("id", card.id!);
        if (error) {
          summary.cards.rejected.push({ id: card.id!, reason: error.message });
          continue;
        }
        summary.cards.accepted += 1;
      } else {
        const row = {
          ...(card.id ? { id: card.id } : {}),
          pack_id: card.pack_id,
          type: card.type,
          question: card.question,
          answer: card.answer,
          alternatives: card.alternatives,
          source: card.source,
          topic: card.topic,
          reversible: card.reversible,
          image_id: card.image_id,
          ...(card.position !== undefined ? { position: card.position } : {}),
          updated_at: card.updated_at ?? now,
        };
        const { error } = await user.from("cards").upsert(row, { onConflict: "id", ignoreDuplicates: true });
        if (error) {
          summary.cards.rejected.push({ id: card.id ?? "new", reason: error.message });
          continue;
        }
        summary.cards.accepted += 1;
      }
    }
  }

  /* ----------------------------- masks ----------------------------- */
  if (payload.masks.length > 0) {
    const rows = payload.masks.map((m) => ({
      ...(m.id ? { id: m.id } : {}),
      card_id: m.card_id,
      x: Math.round(m.x * 10000) / 10000,
      y: Math.round(m.y * 10000) / 10000,
      w: Math.round(m.w * 10000) / 10000,
      h: Math.round(m.h * 10000) / 10000,
      answer: m.answer,
    }));
    for (const row of rows) {
      const { error } = await user.from("image_masks").upsert(row, { onConflict: "id", ignoreDuplicates: true });
      if (!error) summary.masks.accepted += 1;
    }
  }

  /* -------------------------- deletions ---------------------------- */
  if (payload.deleted_card_ids.length > 0) {
    const { data, error } = await user
      .from("cards")
      .update({ deleted_at: now })
      .in("id", payload.deleted_card_ids)
      .is("deleted_at", null)
      .select("id");
    if (!error) summary.deleted_cards = data?.length ?? 0;
  }
  if (payload.deleted_pack_ids.length > 0) {
    const { data, error } = await user
      .from("packs")
      .update({ deleted_at: now })
      .in("id", payload.deleted_pack_ids)
      .eq("owner_id", userId)
      .is("deleted_at", null)
      .select("id");
    if (!error) summary.deleted_packs = data?.length ?? 0;
  }

  /* ----------------------------- runs ------------------------------ */
  const runInfo = new Map<string, RunInfo>();
  if (payload.runs.length > 0) {
    const runIds = payload.runs.map((r) => r.id);
    const { data: existingRuns } = await user.from("runs").select("id, mode, settings").in("id", runIds);
    for (const r of existingRuns ?? []) {
      const s = parseSettings(r.settings);
      runInfo.set(r.id, { id: r.id, mode: r.mode === "reverse" ? "reverse" : s.mode, timer: s.timer });
    }
    for (const run of payload.runs) {
      if (runInfo.has(run.id)) continue;
      const started = run.started_at ?? now;
      const finished = run.finished_at ?? null;
      const { error } = await user.from("runs").insert({
        id: run.id,
        user_id: userId,
        pack_ref: run.pack_ref,
        mode: run.mode,
        settings: run.settings,
        started_at: started,
        finished_at: finished,
      });
      if (!error) {
        summary.runs.accepted += 1;
        runInfo.set(run.id, { id: run.id, mode: run.mode, timer: run.settings.timer_seconds });
      }
    }
  }

  /* ---------------------------- attempts --------------------------- */
  const newlyInserted: AttemptInput[] = [];
  if (payload.attempts.length > 0) {
    const attemptIds = Array.from(new Set(payload.attempts.map((a) => a.id)));
    const { data: existingAttempts, error: existingError } = await user
      .from("attempts")
      .select("id")
      .in("id", attemptIds);
    if (existingError) throwIfError(existingError);
    const seen = new Set((existingAttempts ?? []).map((a) => a.id));

    // Runs referenced by attempts may not be in this batch: look them up.
    const missingRunIds = Array.from(new Set(payload.attempts.map((a) => a.run_id))).filter((id) => !runInfo.has(id));
    if (missingRunIds.length > 0) {
      const { data } = await user.from("runs").select("id, mode, settings").in("id", missingRunIds);
      for (const r of data ?? []) {
        const s = parseSettings(r.settings);
        runInfo.set(r.id, { id: r.id, mode: r.mode === "reverse" ? "reverse" : s.mode, timer: s.timer });
      }
    }

    for (const attempt of payload.attempts) {
      if (seen.has(attempt.id)) {
        summary.attempts.duplicates += 1;
        continue;
      }
      let run = runInfo.get(attempt.run_id);
      if (!run) {
        // Never discard attempts: if the run row is missing (e.g. an older
        // client synced attempts without their run), create a placeholder run
        // so the attempt and its review-state update are kept. The device's
        // strict result is used because the mode/timer are unknown.
        const firstAnswer = payload.attempts
          .filter((a) => a.run_id === attempt.run_id)
          .map((a) => a.answered_at)
          .sort()[0];
        const { error: runError } = await user.from("runs").insert({
          id: attempt.run_id,
          user_id: userId,
          pack_ref: attempt.pack_ref ?? "pack:unknown",
          mode: "normal",
          settings: { mode: "normal", order: "shuffled", count: 0, timer_seconds: null },
          started_at: firstAnswer ?? attempt.answered_at,
          finished_at: null,
        });
        if (runError && runError.code !== "23505") {
          summary.attempts.rejected.push({ id: attempt.id, reason: "Run not found for this attempt." });
          continue;
        }
        if (!runError) summary.runs.accepted += 1;
        run = { id: attempt.run_id, mode: "normal", timer: null };
        runInfo.set(attempt.run_id, run);
      }

      // Server-side grading where trusted content exists.
      const trusted = await resolveTrustedCard(user, attempt, run.mode);
      let strictCorrect: boolean;
      if (trusted) {
        const timedOut = run.timer !== null && attempt.duration_ms >= run.timer * 1000;
        strictCorrect = !timedOut && attempt.typed.trim() !== "" && gradeCard(attempt.typed, trusted, run.mode);
      } else {
        strictCorrect = attempt.strict_correct === true;
      }
      const overridden = !strictCorrect && attempt.overridden === true;

      // Insert; on a race with another sync of the same id the unique PK
      // ignores the duplicate and nothing is double-counted.
      const { data: inserted, error } = await user
        .from("attempts")
        .insert({
          id: attempt.id,
          run_id: attempt.run_id,
          user_id: userId,
          card_ref: attempt.card_ref,
          typed: attempt.typed,
          strict_correct: strictCorrect,
          overridden,
          confidence: attempt.confidence,
          duration_ms: attempt.duration_ms,
          answered_at: attempt.answered_at,
        })
        .select("id")
        .maybeSingle();
      if (error || !inserted) {
        if (error?.code === "23505") {
          summary.attempts.duplicates += 1;
        } else {
          summary.attempts.rejected.push({ id: attempt.id, reason: "Could not save this attempt." });
        }
        continue;
      }
      seen.add(attempt.id);
      summary.attempts.accepted += 1;
      newlyInserted.push({ ...attempt, strict_correct: strictCorrect, overridden });
    }
  }

  /* -------------------------- review state ------------------------- */
  if (newlyInserted.length > 0) {
    const ordered = newlyInserted
      .slice()
      .sort((a, b) => new Date(a.answered_at).getTime() - new Date(b.answered_at).getTime());
    const refs = Array.from(new Set(ordered.map((a) => a.card_ref)));
    const { data: currentRows, error: rsError } = await user
      .from("review_state")
      .select("card_ref, stage, due_on, in_mistake_deck, correct_days")
      .eq("user_id", userId)
      .in("card_ref", refs);
    throwIfError(rsError);
    const states = new Map<string, ReviewState>();
    for (const r of currentRows ?? []) {
      states.set(r.card_ref, {
        card_ref: r.card_ref,
        stage: r.stage as ReviewStage,
        due_on: r.due_on,
        in_mistake_deck: r.in_mistake_deck,
        correct_days: r.correct_days ?? [],
      });
    }
    for (const a of ordered) {
      const day = lagosDateOf(a.answered_at);
      const correct = a.strict_correct === true || a.overridden === true;
      const next = applyReviewEvent(a.card_ref, states.get(a.card_ref) ?? null, { correct, day });
      states.set(a.card_ref, next);
    }
    const rows = Array.from(states.values()).map((s) => ({
      user_id: userId,
      card_ref: s.card_ref,
      stage: s.stage,
      due_on: s.due_on,
      in_mistake_deck: s.in_mistake_deck,
      correct_days: s.correct_days,
      updated_at: now,
    }));
    const { error: upsertError } = await user.from("review_state").upsert(rows, { onConflict: "user_id,card_ref" });
    throwIfError(upsertError);
    summary.review_state_updated = rows.length;
  }

  // Record the receipt last so a retried batch short-circuits with this result.
  await admin.from("sync_receipts").upsert(
    { user_id: userId, sync_id: payload.sync_id, result: summary as unknown as Record<string, unknown> },
    { onConflict: "user_id,sync_id", ignoreDuplicates: true },
  );

  return summary;
}
