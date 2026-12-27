/**
 * Spaced-review scheduling (BUILD_DIRECTIVE §6). Pure functions over Lagos
 * calendar dates so they are shared by the client, server and Vitest.
 *
 * Rules:
 *  - Miss: stage -> 0, due next day, enters the mistake deck, and stays
 *    eligible in the next run.
 *  - First correct on a new card, or correct on a due card (due_on <= day):
 *    advance; due in 3, then 7, then 14 days, staying at 14.
 *  - Correct before due: no stage change.
 *  - Mistake deck: leaves after correct answers on 2 different days since the
 *    last miss.
 */

import { addDays, type IsoDate } from "./dates";
import type { ReviewStage } from "./types";

export const REVIEW_INTERVALS_DAYS: Record<Exclude<ReviewStage, 0>, number> = {
  1: 3,
  2: 7,
  3: 14,
};

export const MAX_REVIEW_STAGE: ReviewStage = 3;

export interface ReviewState {
  card_ref: string;
  stage: ReviewStage;
  due_on: IsoDate;
  in_mistake_deck: boolean;
  /** Distinct Lagos dates on which this card was answered correctly since the last miss. */
  correct_days: IsoDate[];
}

export interface ReviewEvent {
  /** Whether the answer counts as correct after any "I was right" override. */
  correct: boolean;
  /** The Lagos date on which the card was answered. */
  day: IsoDate;
}

export const MISTAKE_DECK_CLEAR_DAYS = 2;

function normalise(cardRef: string, state: Omit<ReviewState, "card_ref">): ReviewState {
  const days = Array.from(new Set(state.correct_days)).sort();
  return { card_ref: cardRef, ...state, correct_days: days };
}

/**
 * Apply one answered card to its review state.
 *
 * @param state   Existing state, or null for a card that has never been answered.
 * @param event   Whether the answer was correct (overridden result) and the Lagos day.
 * @returns       The next state, or null if a wrong answer on a card with no
 *                prior state should still create state (it always does: a miss
 *                creates stage 0, due tomorrow, in the mistake deck).
 */
export function applyReviewEvent(
  cardRef: string,
  state: ReviewState | null,
  event: ReviewEvent,
): ReviewState {
  const day = event.day;

  if (!event.correct) {
    // Miss: reset stage, due tomorrow, enters the mistake deck, clear the
    // "correct days since the last miss" counter.
    return normalise(cardRef, {
      stage: 0,
      due_on: addDays(day, 1),
      in_mistake_deck: true,
      correct_days: [],
    });
  }

  // Correct: always record the distinct day for mistake-deck clearing.
  const priorDays = state ? state.correct_days : [];
  const correctDays = Array.from(new Set([...priorDays, day])).sort();
  const leavesMistakeDeck = correctDays.length >= MISTAKE_DECK_CLEAR_DAYS;

  if (!state) {
    // First correct on a new card: advance to stage 1, due in 3 days.
    return normalise(cardRef, {
      stage: 1,
      due_on: addDays(day, REVIEW_INTERVALS_DAYS[1]),
      in_mistake_deck: false,
      correct_days: correctDays,
    });
  }

  const wasDue = state.due_on <= day;

  if (wasDue) {
    // Correct on a due card: advance, capped at stage 3 (14 days).
    const nextStage = Math.min(state.stage + 1, MAX_REVIEW_STAGE) as ReviewStage;
    const interval = REVIEW_INTERVALS_DAYS[nextStage as Exclude<ReviewStage, 0>];
    return normalise(cardRef, {
      stage: nextStage,
      due_on: addDays(day, interval),
      in_mistake_deck: state.in_mistake_deck && !leavesMistakeDeck,
      correct_days: correctDays,
    });
  }

  // Correct before due: no stage or due-date change. Only the mistake deck counter moves.
  return normalise(cardRef, {
    stage: state.stage,
    due_on: state.due_on,
    in_mistake_deck: state.in_mistake_deck && !leavesMistakeDeck,
    correct_days: correctDays,
  });
}

/** Apply a sequence of events in chronological order. */
export function replayReviewEvents(cardRef: string, events: readonly ReviewEvent[]): ReviewState | null {
  let state: ReviewState | null = null;
  for (const e of events) {
    state = applyReviewEvent(cardRef, state, e);
  }
  return state;
}

/** A card is due when it has review state whose due date is on or before the day. */
export function isDue(state: Pick<ReviewState, "due_on"> | null | undefined, day: IsoDate): boolean {
  return !!state && state.due_on <= day;
}

/**
 * Miss eligibility: a miss is "also eligible in the next run". That is true
 * for cards in the mistake deck and for cards at stage 0.
 */
export function isEligibleNextRun(state: ReviewState | null | undefined): boolean {
  return !!state && (state.in_mistake_deck || state.stage === 0);
}
