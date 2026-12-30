"use client";

/**
 * Push local pack edits to the server for signed-in users. Newest edit wins is
 * enforced server-side; a stale response is reported honestly to the caller.
 * Guests never call these functions (local-only, BUILD_DIRECTIVE §3).
 */

import { api, ApiClientError } from "@/lib/api";
import { toUuid } from "@/lib/run-remote";
import type { LocalCard, LocalPack } from "@/lib/guest-store";

export interface PushResult {
  ok: boolean;
  message?: string;
}

function errorMessage(err: unknown): string {
  if (err instanceof ApiClientError) {
    if (err.isNetwork) return "You appear to be offline. Your changes are saved on this device only.";
    return err.message;
  }
  return "Could not reach the server. Your changes are saved on this device only.";
}

function uuidFields(id: string): string {
  return toUuid(id);
}

/**
 * Create or update a pack and its text cards. Picture cards stay device-only
 * here because their image bytes live on the device until the picture editor
 * uploads them (see /api/images).
 */
export async function createPackToServer(pack: LocalPack, previousCards: LocalCard[]): Promise<PushResult> {
  const packId = uuidFields(pack.id);
  try {
    await api("/api/packs", {
      method: "POST",
      body: {
        id: packId,
        title: pack.title,
        course: pack.course,
        description: pack.description,
        updated_at: new Date().toISOString(),
      },
    });

    const currentIds = new Set(pack.cards.map((c) => c.id));
    const textCards = pack.cards.flatMap((card, index) =>
      card.type === "text"
        ? [
            {
              id: uuidFields(card.id),
              type: "text" as const,
              question: card.question,
              answer: card.answer,
              alternatives: card.alternatives,
              source: card.source,
              topic: card.topic,
              reversible: card.reversible,
              image_id: null,
              position: index,
              updated_at: card.updatedAt,
            },
          ]
        : [],
    );
    const deletedCardIds = previousCards
      .filter((card) => !currentIds.has(card.id))
      .map((card) => uuidFields(card.id));

    if (textCards.length > 0 || deletedCardIds.length > 0) {
      await api("/api/cards/bulk", {
        method: "POST",
        body: {
          pack_id: packId,
          cards: textCards,
          deleted_card_ids: deletedCardIds,
        },
      });
    }

    return { ok: true };
  } catch (err) {
    // The local copy is already saved by the caller; report the server failure.
    return { ok: false, message: errorMessage(err) };
  }
}

export async function deletePackOnServer(packId: string): Promise<PushResult> {
  try {
    await api(`/api/packs/${uuidFields(packId)}`, { method: "DELETE" });
    return { ok: true };
  } catch (err) {
    if (err instanceof ApiClientError && err.status === 404) return { ok: true };
    return { ok: false, message: errorMessage(err) };
  }
}

export async function submitPackToLibrary(packId: string, note: string): Promise<PushResult> {
  try {
    await api("/api/submissions", {
      method: "POST",
      body: { pack_id: uuidFields(packId), note },
    });
    return { ok: true };
  } catch (err) {
    return { ok: false, message: errorMessage(err) };
  }
}

export async function deleteCardOnServer(cardId: string): Promise<PushResult> {
  try {
    await api(`/api/cards/${uuidFields(cardId)}`, { method: "DELETE" });
    return { ok: true };
  } catch (err) {
    if (err instanceof ApiClientError && err.status === 404) return { ok: true };
    return { ok: false, message: errorMessage(err) };
  }
}

/** Upload a compressed picture blob and return the server image id. */
export async function uploadImage(blob: Blob, filename = "picture.jpg"): Promise<{ ok: true; image: { id: string; width: number; height: number } } | { ok: false; message: string }> {
  try {
    const form = new FormData();
    form.append("file", blob, filename);
    const result = await api<{ image: { id: string; path: string; width: number; height: number } }>("/api/images", {
      method: "POST",
      body: form,
      formData: true,
    });
    return { ok: true, image: result.image };
  } catch (err) {
    return { ok: false, message: errorMessage(err) };
  }
}

/** Create or update a picture card with its uploaded image and mask boxes. */
export async function savePictureCardOnServer(input: {
  packId: string;
  cardId: string;
  question: string;
  answer: string;
  source: string;
  topic: string;
  imageId: string;
  masks: Array<{ x: number; y: number; w: number; h: number; answer: string }>;
  position: number;
}): Promise<PushResult> {
  try {
    const card = await api<{ card: { id: string } | null; stale?: boolean }>("/api/cards", {
      method: "POST",
      body: {
        id: uuidFields(input.cardId),
        pack_id: uuidFields(input.packId),
        type: "picture",
        question: input.question,
        answer: input.answer,
        alternatives: [],
        source: input.source,
        topic: input.topic,
        reversible: false,
        image_id: input.imageId,
        position: input.position,
        updated_at: new Date().toISOString(),
      },
    });
    if (card.card && input.masks.length > 0) {
      await api(`/api/cards/${card.card.id}/masks`, {
        method: "PUT",
        body: { masks: input.masks },
      });
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, message: errorMessage(err) };
  }
}

export { errorMessage };
