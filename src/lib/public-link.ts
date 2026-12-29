"use client";

/**
 * Public pack-link helpers. Only approved, non-hidden library packs have a
 * public page at /p/{libraryPackId} (see DECISIONS.md).
 */

import { APP_NAME } from "@/lib/brand";

export function publicPackUrl(libraryPackId: string): string {
  if (typeof window === "undefined") return `/p/${libraryPackId}`;
  return `${window.location.origin}/p/${libraryPackId}`;
}

export function whatsappPublicPackUrl(title: string, libraryPackId: string, cardCount?: number): string {
  const url = publicPackUrl(libraryPackId);
  const count = cardCount !== undefined ? ` — ${cardCount} ${cardCount === 1 ? "card" : "cards"}` : "";
  const text = `${title}${count} on ${APP_NAME}. Study it free, no sign-up: ${url}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/** Copy text to the clipboard; returns false when the browser blocks it. */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
