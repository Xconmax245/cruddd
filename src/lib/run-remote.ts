"use client";

/**
 * Push a completed (or interrupted-then-resumed) signed-in run to /api/sync.
 * The client creates ids for the run and each attempt so a retried sync never
 * duplicates rows (BUILD_DIRECTIVE §10). Guest runs never come here.
 */

import { api } from "@/lib/api";
import type { RunRecordInput } from "@/lib/app-context";
import type { StudyItem } from "@/lib/app-context";

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function toUuid(value: string): string {
  if (isUuid(value)) return value;
  // "pack_<uuid>" / "card_<uuid>" / "mask_<uuid>" style ids from makeId(): the suffix is already a UUID.
  const prefixed = /^[a-z]+_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(value);
  if (prefixed) return prefixed[1].toLowerCase();
  // Deterministic UUID derived from the string so retried imports/syncs reuse the same row ids.
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  let h3 = 0x9e3779b9;
  let h4 = 0x85ebca6b;
  for (let i = 0; i < value.length; i += 1) {
    const c = value.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ c, 2246822519) >>> 0;
    h3 = Math.imul(h3 ^ c, 3266489917) >>> 0;
    h4 = Math.imul(h4 ^ c, 668265263) >>> 0;
  }
  const hex = [h1, h2, h3, h4].map((h) => (h >>> 0).toString(16).padStart(8, "0")).join("").split("");
  hex[12] = "4";
  hex[16] = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8).join("")}-${hex.slice(8, 12).join("")}-${hex.slice(12, 16).join("")}-${hex.slice(16, 20).join("")}-${hex.slice(20, 32).join("")}`;
}

export async function pushRunToServer(input: RunRecordInput): Promise<void> {
  const { state, items } = input;
  const runId = state.runId && isUuid(state.runId) ? state.runId : toUuid(`${input.runId}`);
  const itemByRef = new Map(items.map((i) => [i.card_ref, i]));

  const attempts = state.attempts.map((a, idx) => {
    const item = itemByRef.get(a.card_ref);
    const cardRef = cardRefFor(item, input.packRef);
    const base = {
      id: toUuid(`${runId}:attempt:${idx}:${a.answered_at}`),
      run_id: runId,
      card_ref: cardRef,
      typed: a.typed.slice(0, 2000),
      strict_correct: a.strict_correct,
      overridden: a.overridden,
      confidence: a.confidence,
      duration_ms: Math.max(0, Math.min(Math.round(a.duration_ms), 24 * 60 * 60 * 1000)),
      answered_at: a.answered_at,
    };
    if (item && item.type === "picture") {
      return {
        ...base,
        card: {
          question: item.question || "What is highlighted?",
          answer: a.correct_answer || item.answer,
          alternatives: [],
          source: item.source,
          topic: item.topic,
          type: "picture" as const,
          reversible: false,
        },
      };
    }
    return base;
  });

  await api<{ synced: true }>("/api/sync", {
    method: "POST",
    body: {
      sync_id: toUuid(`${runId}:final`),
      runs: [
        {
          id: runId,
          pack_ref: input.packRef,
          mode: input.mode,
          settings: {
            mode: input.settings.mode,
            order: input.settings.order,
            count: input.settings.count,
            timer_seconds: input.settings.timer_seconds,
            card_refs: items.map((i) => cardRefFor(i, input.packRef)),
          },
          started_at: new Date(state.startedAt).toISOString(),
          finished_at: input.completed ? new Date(input.finishedAtMs).toISOString() : null,
        },
      ],
      attempts,
    },
  });
}

/**
 * Private card refs are the bare card uuid; library card refs are the frozen
 * snapshot id ("<library pack>:<n>" or "<source pack>:<card>").
 */
function cardRefFor(item: StudyItem | undefined, packRef: string): string {
  if (!item) return "unknown";
  if (packRef.startsWith("lib:")) return item.card_ref;
  return item.cardId || item.card_ref;
}

export { isUuid, toUuid };
