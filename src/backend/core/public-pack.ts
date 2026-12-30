/**
 * Minimal public pack-link support (owner request, 2026-12-29).
 *
 * A public page may expose ONLY the current approved, non-hidden library
 * version of one library pack: title, course, description and cards. This
 * module is pure so the projection rules can be unit tested without Supabase.
 * Private packs, pending/rejected submissions and hidden packs never reach it.
 */

import type { CardType, LibrarySnapshot } from "./types";

export interface PublicPackCard {
  /** Stable snapshot card ref ("<library_pack_id>:<card_id>"). */
  id: string;
  type: CardType;
  question: string;
  answer: string;
  alternatives: string[];
  source: string;
  topic: string;
  reversible: boolean;
  /** Short-lived signed image URL for picture cards; never a raw storage path. */
  imageUrl: string | null;
}

export interface PublicPackData {
  libraryPackId: string;
  title: string;
  course: string;
  description: string;
  cardCount: number;
  approvedAt: string | null;
  cards: PublicPackCard[];
}

export interface PublicLibraryRow {
  id: string;
  current_version_id: string | null;
  hidden: boolean;
}

export interface PublicVersionRow {
  id: string;
  library_pack_id: string;
  snapshot: unknown;
  approved_at?: string | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isPublicPackId(value: string): boolean {
  return UUID_RE.test(value);
}

function cleanText(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function imagePathForCard(card: Record<string, unknown>, imagePaths: Record<string, string>): string {
  const direct = cleanText(card.image_path, 500);
  if (direct) return direct;
  const imageId = cleanText(card.image_id, 200);
  if (imageId && typeof imagePaths[imageId] === "string") return imagePaths[imageId];
  const cardId = cleanText(card.id, 200);
  if (cardId && typeof imagePaths[cardId] === "string") return imagePaths[cardId];
  return "";
}

/** Storage paths referenced by picture cards in a snapshot (for signing). */
export function publicImagePaths(snapshot: unknown): string[] {
  if (!snapshot || typeof snapshot !== "object") return [];
  const snap = snapshot as Partial<LibrarySnapshot>;
  const rawCards = Array.isArray(snap.cards) ? snap.cards : [];
  const imagePaths =
    snap.image_paths && typeof snap.image_paths === "object" && !Array.isArray(snap.image_paths)
      ? (snap.image_paths as Record<string, string>)
      : {};
  const paths = new Set<string>();
  for (const raw of rawCards) {
    if (!raw || typeof raw !== "object") continue;
    const card = raw as unknown as Record<string, unknown>;
    if (card.type !== "picture") continue;
    const path = imagePathForCard(card, imagePaths);
    if (path) paths.add(path);
  }
  return Array.from(paths);
}

/**
 * Build the public projection from a library row + version row.
 * Returns null unless the pack is non-hidden, has a current version, and the
 * version row is that exact current version of the same library pack.
 */
export function buildPublicPack(
  library: PublicLibraryRow | null | undefined,
  version: PublicVersionRow | null | undefined,
  signedUrls: Readonly<Record<string, string>> = {},
): PublicPackData | null {
  if (!library || library.hidden !== false) return null;
  if (!library.current_version_id) return null;
  if (!version) return null;
  if (version.id !== library.current_version_id) return null;
  if (version.library_pack_id !== library.id) return null;

  const snapshot = (version.snapshot && typeof version.snapshot === "object" ? version.snapshot : {}) as Partial<LibrarySnapshot>;
  const pack = snapshot.pack ?? { title: "", course: "", description: "" };
  const rawCards = Array.isArray(snapshot.cards) ? snapshot.cards : [];
  const imagePaths =
    snapshot.image_paths && typeof snapshot.image_paths === "object" && !Array.isArray(snapshot.image_paths)
      ? (snapshot.image_paths as Record<string, string>)
      : {};

  const cards: PublicPackCard[] = [];
  for (const raw of rawCards) {
    if (!raw || typeof raw !== "object") continue;
    const card = raw as unknown as Record<string, unknown>;
    const id = cleanText(card.id, 200);
    if (!id) continue;
    const type: CardType = card.type === "picture" ? "picture" : "text";
    let imageUrl: string | null = null;
    if (type === "picture") {
      const path = imagePathForCard(card, imagePaths);
      imageUrl = path ? (signedUrls[path] ?? null) : null;
    }
    cards.push({
      id,
      type,
      question: cleanText(card.question, 2000),
      answer: cleanText(card.answer, 500),
      alternatives: Array.isArray(card.alternatives)
        ? card.alternatives.filter((a): a is string => typeof a === "string").map((a) => a.trim()).filter(Boolean)
        : [],
      source: cleanText(card.source, 500),
      topic: cleanText(card.topic, 200),
      reversible: type === "text" && card.reversible === true,
      imageUrl,
    });
  }

  return {
    libraryPackId: library.id,
    title: cleanText(pack.title, 200) || "Untitled pack",
    course: cleanText(pack.course, 200),
    description: cleanText(pack.description, 1000),
    cardCount: cards.length,
    approvedAt: typeof version.approved_at === "string" ? version.approved_at : null,
    cards,
  };
}

/**
 * Public library directory (owner request 2026-12-30): guests may browse the
 * approved, non-hidden library like signed-in students, but every item is
 * projected through buildPublicPack so nothing private or hidden can leak.
 * Pure so the filtering rules are unit testable.
 */

export interface PublicLibraryItem {
  library_pack_id: string;
  current_version_id: string;
  title: string;
  course: string;
  description: string;
  card_count: number;
  topics: string[];
  updated_at: string;
}

export interface PublicLibraryEntry {
  library: PublicLibraryRow;
  version: PublicVersionRow | null;
  updated_at: string;
}

export interface PublicLibraryFilters {
  q?: string;
  course?: string;
  topic?: string;
  limit?: number;
  offset?: number;
}

export function buildPublicLibraryList(
  rows: ReadonlyArray<PublicLibraryEntry>,
  filters: PublicLibraryFilters = {},
): { library: PublicLibraryItem[]; total: number } {
  const needle = (filters.q ?? "").trim().toLowerCase();
  const course = (filters.course ?? "").trim().toLowerCase();
  const topic = (filters.topic ?? "").trim().toLowerCase();
  const offset = Math.max(0, Math.floor(filters.offset ?? 0));
  const limit = Math.min(100, Math.max(1, Math.floor(filters.limit ?? 30)));

  const items: PublicLibraryItem[] = [];
  for (const row of rows) {
    const pack = buildPublicPack(row.library, row.version);
    if (!pack) continue;
    const topics = Array.from(new Set(pack.cards.map((c) => c.topic.trim()).filter(Boolean))).sort();
    if (course && pack.course.toLowerCase() !== course) continue;
    if (topic && !topics.some((t) => t.toLowerCase() === topic)) continue;
    if (needle) {
      const haystack = [pack.title, pack.course, topics.join(" ")].join(" ").toLowerCase();
      if (!haystack.includes(needle)) continue;
    }
    items.push({
      library_pack_id: pack.libraryPackId,
      current_version_id: row.library.current_version_id ?? "",
      title: pack.title,
      course: pack.course,
      description: pack.description,
      card_count: pack.cardCount,
      topics,
      updated_at: row.updated_at,
    });
  }
  return { library: items.slice(offset, offset + limit), total: items.length };
}
