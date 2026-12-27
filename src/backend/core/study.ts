/**
 * Study-run helpers: run setup eligibility, deterministic shuffling, and the
 * priority order from BUILD_DIRECTIVE §6:
 *
 *   sure but wrong  >  other mistakes  >  due  >  new  >  the rest
 */

import type { Confidence, PackMode, RunSettings, StudyOrder } from "./types";
import type { IsoDate } from "./dates";
import { isDue, type ReviewState } from "./scheduling";

export const TIMER_PRESETS_SECONDS = [15, 30, 60] as const;
export const TIMER_CUSTOM_MIN = 5;
export const TIMER_CUSTOM_MAX = 600;
export const RUN_COUNT_MIN = 1;
export const RUN_COUNT_MAX = 500;

export interface RunCardMeta {
  id: string;
  /** Whether the card can be used in the selected mode. */
  eligible: boolean;
}

/** Filter cards for the requested mode: reverse mode offers only reversible text cards. */
export function eligibleForMode<T extends { type: "text" | "picture"; reversible: boolean }>(
  cards: readonly T[],
  mode: PackMode,
): T[] {
  if (mode === "reverse") {
    return cards.filter((c) => c.type === "text" && c.reversible);
  }
  return cards.slice();
}

export type OrderBucket =
  | "sure_wrong"
  | "other_mistake"
  | "due"
  | "new"
  | "rest";

export interface OrderingInput {
  card_ref: string;
  review_state: Pick<ReviewState, "stage" | "due_on" | "in_mistake_deck"> | null;
  /** Most recent attempt on this card, if any. */
  last_attempt: {
    confidence: Confidence | null;
    strict_correct: boolean;
    overridden: boolean;
    answered_at: string;
  } | null;
}

export const ORDER_BUCKET_RANK: Record<OrderBucket, number> = {
  sure_wrong: 0,
  other_mistake: 1,
  due: 2,
  new: 3,
  rest: 4,
};

/**
 * Classify a card into the priority buckets. A "sure but wrong" card is one
 * whose most recent attempt was marked "sure" and is still wrong after
 * overrides (an overridden result drives scheduling and is not a mistake).
 * "Other mistakes" are cards in the mistake deck (or stage-0 lapsed cards).
 */
export function orderBucket(input: OrderingInput, day: IsoDate): OrderBucket {
  const last = input.last_attempt;
  const rs = input.review_state;

  if (last && last.confidence === "sure" && !last.strict_correct && !last.overridden) {
    return "sure_wrong";
  }
  if (rs && (rs.in_mistake_deck || rs.stage === 0)) {
    return "other_mistake";
  }
  if (isDue(rs, day)) {
    return "due";
  }
  if (!rs) {
    return "new";
  }
  return "rest";
}

/**
 * Order cards for a priority run. Ties are broken by most recent miss time and
 * then by the provided index, so the order is deterministic and testable.
 */
export function orderCardsByPriority<T extends OrderingInput>(items: readonly T[], day: IsoDate): T[] {
  const indexed = items.map((item, index) => ({ item, index }));
  indexed.sort((a, b) => {
    const ra = ORDER_BUCKET_RANK[orderBucket(a.item, day)];
    const rb = ORDER_BUCKET_RANK[orderBucket(b.item, day)];
    if (ra !== rb) return ra - rb;
    const ta = a.item.last_attempt?.answered_at ?? "";
    const tb = b.item.last_attempt?.answered_at ?? "";
    if (ta !== tb) return ta < tb ? -1 : 1;
    return a.index - b.index;
  });
  return indexed.map((x) => x.item);
}

/**
 * Deterministic PRNG (mulberry32) so shuffled runs can be reproduced from a
 * stored seed and tested.
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher-Yates shuffle returning a new array. */
export function shuffle<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Select the cards for a run: eligibility, order, count. */
export function selectRunCards<T extends OrderingInput>(
  cards: readonly T[],
  settings: Pick<RunSettings, "order" | "count">,
  day: IsoDate,
  random: () => number = Math.random,
): T[] {
  const ordered = settings.order === "priority" ? orderCardsByPriority(cards, day) : shuffle(cards, random);
  const count = Math.max(RUN_COUNT_MIN, Math.min(settings.count, ordered.length));
  return ordered.slice(0, count);
}

/** Guests always get shuffled order, even if they picked priority (BUILD_DIRECTIVE §5). */
export function effectiveOrder(requested: StudyOrder, signedIn: boolean): StudyOrder {
  return signedIn ? requested : "shuffled";
}

/** Validate a run's timer setting in seconds. `null` means timer off. */
export function isValidTimerSeconds(value: number | null): boolean {
  if (value === null) return true;
  if (!Number.isInteger(value)) return false;
  return (
    (TIMER_PRESETS_SECONDS as readonly number[]).includes(value) ||
    (value >= TIMER_CUSTOM_MIN && value <= TIMER_CUSTOM_MAX)
  );
}

/**
 * Compute the remaining time for a card from timestamps so backgrounding a tab
 * never pauses it. `null` means no timer. Returns 0 when expired.
 */
export function remainingMs(
  startedAtMs: number,
  nowMs: number,
  timerSeconds: number | null,
): number | null {
  if (timerSeconds === null) return null;
  return Math.max(0, startedAtMs + timerSeconds * 1000 - nowMs);
}

/** A timeout (or any answer after the deadline) counts as missed for strict grading. */
export function isTimedOut(startedAtMs: number, answeredAtMs: number, timerSeconds: number | null): boolean {
  if (timerSeconds === null) return false;
  return answeredAtMs - startedAtMs >= timerSeconds * 1000;
}

/** The shuffle seed used for a run, stored in run settings for reproducibility. */
export function randomSeed(): number {
  return Math.floor(Math.random() * 0xffffffff) >>> 0;
}
