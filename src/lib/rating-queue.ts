"use client";

/**
 * Offline-safe queue for the rating pop-up. A rating is written to
 * localStorage first and flushed immediately when online; if the network is
 * down it stays queued and the app retries on mount and on the browser
 * `online` event. Signed-in users post to /api/feedback, guests to the
 * rate-limited /api/feedback/rating route (user_id null on the server).
 */

import { api, ApiClientError, loadStoredSession } from "@/lib/api";

export interface QueuedRating {
  id: string;
  rating: number;
  message: string;
  createdAt: string;
}

const QUEUE_KEY = "crudd.ratingQueue.v1";
const MAX_QUEUE = 10;

function makeId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function loadRatingQueue(): QueuedRating[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is QueuedRating =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as QueuedRating).id === "string" &&
        typeof (item as QueuedRating).rating === "number" &&
        typeof (item as QueuedRating).message === "string",
    );
  } catch {
    return [];
  }
}

function writeRatingQueue(queue: QueuedRating[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(QUEUE_KEY, JSON.stringify(queue.slice(-MAX_QUEUE)));
  } catch {
    // Storage unavailable; flush still tries in-memory below.
  }
}

export function enqueueRating(input: { rating: number; message?: string }): QueuedRating {
  const item: QueuedRating = {
    id: makeId(),
    rating: Math.min(10, Math.max(1, Math.trunc(input.rating))),
    message: (input.message ?? "").trim(),
    createdAt: new Date().toISOString(),
  };
  const next = [...loadRatingQueue(), item].slice(-MAX_QUEUE);
  writeRatingQueue(next);
  return item;
}

export function isRatingQueued(id: string): boolean {
  return loadRatingQueue().some((item) => item.id === id);
}

/**
 * Try to send every queued rating. Successful items (and permanently invalid
 * 4xx responses other than 429) leave the queue; network errors, 5xx and rate
 * limiting keep the item for a later retry.
 */
export async function flushRatingQueue(): Promise<{ sent: number; remaining: number }> {
  let queue = loadRatingQueue();
  if (queue.length === 0) return { sent: 0, remaining: 0 };
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return { sent: 0, remaining: queue.length };
  }

  let sent = 0;
  for (const item of [...queue]) {
    const signedIn = Boolean(loadStoredSession());
    const body: Record<string, unknown> = { rating: item.rating };
    if (item.message) body.message = item.message;
    try {
      await api(signedIn ? "/api/feedback" : "/api/feedback/rating", { method: "POST", body });
      queue = queue.filter((q) => q.id !== item.id);
      writeRatingQueue(queue);
      sent += 1;
    } catch (err) {
      if (err instanceof ApiClientError && !err.isNetwork && err.status >= 400 && err.status < 500 && err.status !== 429) {
        queue = queue.filter((q) => q.id !== item.id);
        writeRatingQueue(queue);
        continue;
      }
      break;
    }
  }
  return { sent, remaining: loadRatingQueue().length };
}

/** Queue the rating and try to send it now. `sent` is false when offline/failed. */
export async function submitRating(input: { rating: number; message?: string }): Promise<{ sent: boolean }> {
  const item = enqueueRating(input);
  await flushRatingQueue();
  return { sent: !isRatingQueued(item.id) };
}
