import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb } from "./helpers/fake-supabase";

/**
 * The sync engine imports getAdminClient() for two things: library snapshot
 * lookup and the receipt table. We route both to the same in-memory database.
 */
const db = new FakeDb({
  packs: { pk: ["id"] },
  cards: { pk: ["id"] },
  images: { pk: ["id"] },
  image_masks: { pk: ["id"] },
  runs: { pk: ["id"] },
  attempts: { pk: ["id"] },
  review_state: { pk: ["user_id", "card_ref"] },
  library_versions: { pk: ["id"] },
  sync_receipts: { pk: ["user_id", "sync_id"] },
});

vi.mock("@/backend/server/supabase", () => ({
  getAdminClient: () => ({ from: (table: string) => db.from(table) }),
}));

const { runSync } = await import("@/backend/server/sync");
import type { SyncPayload } from "@/backend/core/validation";

const USER = "11111111-1111-4111-8111-111111111111";
const PACK = "22222222-2222-4222-8222-222222222222";
const CARD1 = "33333333-3333-4333-8333-333333333333";
const CARD2 = "44444444-4444-4444-8444-444444444444";
const RUN1 = "55555555-5555-4555-8555-555555555555";
const ATT1 = "66666666-6666-4666-8666-666666666666";
const ATT2 = "77777777-7777-4777-8777-777777777777";
const SYNC1 = "88888888-8888-4888-8888-888888888888";

function basePayload(overrides: Partial<SyncPayload> = {}): SyncPayload {
  return {
    sync_id: SYNC1,
    packs: [{ id: PACK, title: "Renal", course: "Physiology", description: "", updated_at: "2026-01-01T10:00:00.000Z" }],
    cards: [
      { id: CARD1, pack_id: PACK, type: "text", question: "Unit of kidney?", answer: "Nephron", alternatives: ["Renal tubule"], source: "", topic: "Kidney", reversible: true, image_id: null, updated_at: "2026-01-01T10:00:00.000Z" },
      { id: CARD2, pack_id: PACK, type: "text", question: "Main cation?", answer: "Na+", alternatives: [], source: "", topic: "Ions", reversible: false, image_id: null, updated_at: "2026-01-01T10:00:00.000Z" },
    ],
    images: [],
    masks: [],
    deleted_card_ids: [],
    deleted_pack_ids: [],
    runs: [{ id: RUN1, pack_ref: `pack:${PACK}`, mode: "normal", settings: { mode: "normal", order: "shuffled", count: 2, timer_seconds: null }, started_at: "2026-01-02T09:00:00.000Z", finished_at: "2026-01-02T09:01:00.000Z" }],
    attempts: [
      // Device claims correct, but typed text is wrong: the server re-grades from trusted card content.
      { id: ATT1, run_id: RUN1, card_ref: CARD1, typed: "wrong", strict_correct: true, overridden: false, confidence: "sure", duration_ms: 1500, answered_at: "2026-01-02T09:00:10.000Z" },
      // Correct via alternative.
      { id: ATT2, run_id: RUN1, card_ref: CARD2, typed: "NA+.", strict_correct: true, overridden: false, confidence: "guessing", duration_ms: 900, answered_at: "2026-01-02T09:00:20.000Z" },
    ],
    review_events: [],
    ...overrides,
  };
}

beforeEach(() => {
  db.reset();
});

describe("runSync idempotency", () => {
  it("syncing the same batch twice creates no duplicates", async () => {
    const user = db as unknown as Parameters<typeof runSync>[0];
    const first = await runSync(user, USER, basePayload());
    const second = await runSync(user, USER, basePayload());

    expect(first.packs.accepted).toBe(1);
    expect(first.cards.accepted).toBe(2);
    expect(first.runs.accepted).toBe(1);
    expect(first.attempts.accepted).toBe(2);

    // Second application: nothing new or overwritten. Equal-timestamp rows are
    // reported as stale (unchanged), and every attempt is a duplicate.
    expect(second.packs.accepted).toBe(0);
    expect(second.packs.stale).toBe(1);
    expect(second.cards.accepted).toBe(0);
    expect(second.cards.stale).toBe(2);
    expect(second.runs.accepted).toBe(0);
    expect(second.attempts.accepted).toBe(0);
    expect(second.attempts.duplicates).toBe(2);

    expect(db.rows("packs")).toHaveLength(1);
    expect(db.rows("cards")).toHaveLength(2);
    expect(db.rows("runs")).toHaveLength(1);
    expect(db.rows("attempts")).toHaveLength(2);
    expect(db.rows("review_state")).toHaveLength(2);
  });

  it("a different batch with the same row ids still dedupes by client-generated ids", async () => {
    const user = db as unknown as Parameters<typeof runSync>[0];
    await runSync(user, USER, basePayload());
    const otherBatch = await runSync(user, USER, basePayload({ sync_id: "99999999-9999-4999-8999-999999999999" }));
    expect(otherBatch.attempts.duplicates).toBe(2);
    expect(db.rows("attempts")).toHaveLength(2);
    expect(db.rows("packs")).toHaveLength(1);
  });

  it("a later stale edit never overwrites a newer stored row (newest edit wins)", async () => {
    const user = db as unknown as Parameters<typeof runSync>[0];
    await runSync(user, USER, basePayload());
    // Older timestamp on the same pack/cards: must be treated as stale.
    const stale = await runSync(
      user,
      USER,
      basePayload({
        sync_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        packs: [{ id: PACK, title: "Old title", course: "", description: "", updated_at: "2025-12-01T00:00:00.000Z" }],
        cards: [{ id: CARD1, pack_id: PACK, type: "text", question: "Old Q", answer: "Old A", alternatives: [], source: "", topic: "", reversible: false, image_id: null, updated_at: "2025-12-01T00:00:00.000Z" }],
        runs: [],
        attempts: [],
      }),
    );
    expect(stale.packs.stale).toBe(1);
    expect(stale.cards.stale).toBe(1);
    expect(db.rows("packs")[0].title).toBe("Renal");
    expect(db.rows("cards").find((c) => c.id === CARD1)?.question).toBe("Unit of kidney?");
  });

  it("a newer edit updates the stored row", async () => {
    const user = db as unknown as Parameters<typeof runSync>[0];
    await runSync(user, USER, basePayload());
    const newer = await runSync(
      user,
      USER,
      basePayload({
        sync_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        packs: [{ id: PACK, title: "Renal v2", course: "Physiology", description: "", updated_at: "2026-02-01T00:00:00.000Z" }],
        cards: [],
        runs: [],
        attempts: [],
      }),
    );
    expect(newer.packs.accepted).toBe(1);
    expect(db.rows("packs")[0].title).toBe("Renal v2");
  });
});

describe("runSync server-side grading", () => {
  it("re-grades attempts from trusted card content and never discards attempts", async () => {
    const user = db as unknown as Parameters<typeof runSync>[0];
    const result = await runSync(user, USER, basePayload());
    expect(result.attempts.accepted).toBe(2);
    expect(result.attempts.rejected).toHaveLength(0);

    const byId = new Map(db.rows("attempts").map((a) => [a.id, a]));
    // Device claimed correct, but the server graded "wrong" against "Nephron".
    expect(byId.get(ATT1)).toMatchObject({ strict_correct: false, overridden: false });
    // "NA+." normalises to "na+", matches "Na+".
    expect(byId.get(ATT2)).toMatchObject({ strict_correct: true });
  });

  it("stores an override separately from the strict result", async () => {
    const user = db as unknown as Parameters<typeof runSync>[0];
    const payload = basePayload({
      attempts: [
        { id: ATT1, run_id: RUN1, card_ref: CARD1, typed: "Nefron", strict_correct: false, overridden: true, confidence: "sure", duration_ms: 1500, answered_at: "2026-01-02T09:00:10.000Z" },
      ],
    });
    await runSync(user, USER, payload);
    const a = db.rows("attempts")[0];
    expect(a).toMatchObject({ strict_correct: false, overridden: true });
  });

  it("uses the device strict result when no trusted content exists (offline-created card)", async () => {
    const user = db as unknown as Parameters<typeof runSync>[0];
    const offlineCard = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
    const payload = basePayload({
      cards: [],
      attempts: [
        {
          id: ATT1,
          run_id: RUN1,
          card_ref: offlineCard,
          typed: "anything",
          strict_correct: true,
          overridden: false,
          confidence: "sure",
          duration_ms: 1000,
          answered_at: "2026-01-02T09:00:10.000Z",
          card: { question: "Q", answer: "A", alternatives: [], source: "", topic: "", type: "text", reversible: false },
        },
      ],
    });
    const result = await runSync(user, USER, payload);
    expect(result.attempts.accepted).toBe(1);
    // The device card payload is itself trusted input for grading.
    expect(db.rows("attempts")[0]).toMatchObject({ strict_correct: false });
  });

  it("timeout counts as missed when the run has a timer", async () => {
    const user = db as unknown as Parameters<typeof runSync>[0];
    const payload = basePayload({
      runs: [{ id: RUN1, pack_ref: `pack:${PACK}`, mode: "normal", settings: { mode: "normal", order: "shuffled", count: 2, timer_seconds: 15 }, started_at: "2026-01-02T09:00:00.000Z", finished_at: "2026-01-02T09:01:00.000Z" }],
      attempts: [
        { id: ATT1, run_id: RUN1, card_ref: CARD1, typed: "Nephron", strict_correct: true, overridden: false, confidence: "sure", duration_ms: 15000, answered_at: "2026-01-02T09:00:15.000Z" },
      ],
    });
    await runSync(user, USER, payload);
    expect(db.rows("attempts")[0]).toMatchObject({ strict_correct: false });
  });

  it("keeps an attempt even when its run was never synced (placeholder run)", async () => {
    const user = db as unknown as Parameters<typeof runSync>[0];
    const payload = basePayload({ runs: [] });
    const result = await runSync(user, USER, payload);
    expect(result.attempts.accepted).toBe(2);
    expect(db.rows("runs")).toHaveLength(1);
    expect(db.rows("runs")[0]).toMatchObject({ id: RUN1, user_id: USER });
  });
});

describe("runSync review state", () => {
  it("derives schedule state on the server using Lagos dates", async () => {
    const user = db as unknown as Parameters<typeof runSync>[0];
    const payload = basePayload({
      runs: [{ id: RUN1, pack_ref: `pack:${PACK}`, mode: "normal", settings: { mode: "normal", order: "shuffled", count: 2, timer_seconds: null }, started_at: "2026-01-02T22:00:00.000Z", finished_at: "2026-01-02T23:30:00.000Z" }],
      attempts: [
        // 23:30 UTC on 2 Jan = 00:30 on 3 Jan in Lagos. Correct on a new card -> stage 1, due 6 Jan.
        { id: ATT1, run_id: RUN1, card_ref: CARD2, typed: "Na+", strict_correct: true, overridden: false, confidence: "sure", duration_ms: 900, answered_at: "2026-01-02T23:30:00.000Z" },
        // 22:30 UTC on 2 Jan is still 2 Jan in Lagos. Miss -> stage 0, due 3 Jan, mistake deck.
        { id: ATT2, run_id: RUN1, card_ref: CARD1, typed: "nope", strict_correct: false, overridden: false, confidence: "sure", duration_ms: 800, answered_at: "2026-01-02T22:30:00.000Z" },
      ],
    });
    const result = await runSync(user, USER, payload);
    expect(result.review_state_updated).toBe(2);

    const states = new Map(db.rows("review_state").map((s) => [s.card_ref, s]));
    expect(states.get(CARD2)).toMatchObject({ stage: 1, due_on: "2026-01-06", in_mistake_deck: false, correct_days: ["2026-01-03"] });
    expect(states.get(CARD1)).toMatchObject({ stage: 0, due_on: "2026-01-03", in_mistake_deck: true, correct_days: [] });
  });

  it("re-derivation on a retry does not double-advance the schedule", async () => {
    const user = db as unknown as Parameters<typeof runSync>[0];
    const payload = basePayload({
      attempts: [
        { id: ATT1, run_id: RUN1, card_ref: CARD2, typed: "Na+", strict_correct: true, overridden: false, confidence: "sure", duration_ms: 900, answered_at: "2026-01-02T09:00:10.000Z" },
      ],
    });
    await runSync(user, USER, payload);
    await runSync(user, USER, payload);
    const state = db.rows("review_state").find((s) => s.card_ref === CARD2);
    // Only newly inserted attempts feed the schedule, so stage stays 1 (not advanced twice).
    expect(state).toMatchObject({ stage: 1, due_on: "2026-01-05" });
  });
});
