/**
 * GET /api/library?q=&course=&topic=&limit=&offset=
 * Browse and search the department library by title, course or topic.
 * Only approved, non-hidden library packs are returned (RLS enforces it too).
 * Signed-in students read through RLS; guests get the same list projected
 * through the public loader (BUILD_DIRECTIVE §7 owner exception, 2026-12-30).
 */

import type { NextRequest } from "next/server";
import { clientIp, json, intParam, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { getUserClient } from "@/backend/server/supabase";
import { throwIfError } from "@/backend/server/rpc";
import { bearerToken } from "@/backend/server/http";
import { enforceRateLimit, RATE_LIMITS } from "@/backend/server/rate-limit";
import { loadPublicLibrary } from "@/backend/server/public-pack";
import type { LibrarySnapshot } from "@/backend/core/types";

export const dynamic = "force-dynamic";

function sanitizeSearch(raw: string | null): string {
  // PostgREST `or` filter uses commas/parens as syntax; strip them and wildcards.
  return (raw ?? "").replace(/[,()%*\\]/g, " ").trim().slice(0, 80);
}

export interface LibraryListItem {
  library_pack_id: string;
  current_version_id: string;
  title: string;
  course: string;
  description: string;
  card_count: number;
  topics: string[];
  updated_at: string;
}

export const GET = route(async (req: NextRequest) => {
  const url = new URL(req.url);
  const q = sanitizeSearch(url.searchParams.get("q"));
  const course = sanitizeSearch(url.searchParams.get("course"));
  const topic = sanitizeSearch(url.searchParams.get("topic"));
  const limit = intParam(url, "limit", 30, 1, 100);
  const offset = intParam(url, "offset", 0, 0, 100000);

  // Guests browse the approved library read-only via the public projection.
  if (!bearerToken(req)) {
    await enforceRateLimit(RATE_LIMITS.libraryGuest, clientIp(req));
    const result = await loadPublicLibrary({ q, course, topic, limit, offset });
    return json({ ...result, limit, offset });
  }

  const auth = await requireAuth(req);
  const supabase = getUserClient(auth.token);

  // Two-step read (RLS: current version rows are visible to active students).
  const { data: packs, error: packError } = await supabase
    .from("library_packs")
    .select("id, current_version_id, updated_at")
    .not("current_version_id", "is", null)
    .eq("hidden", false)
    .order("updated_at", { ascending: false })
    .limit(500);
  throwIfError(packError);

  const versionIds = (packs ?? []).map((p) => p.current_version_id).filter(Boolean) as string[];
  const snapshotByVersion = new Map<string, LibrarySnapshot>();
  if (versionIds.length > 0) {
    const { data: versions, error: versionError } = await supabase
      .from("library_versions")
      .select("id, snapshot")
      .in("id", versionIds);
    throwIfError(versionError);
    for (const v of versions ?? []) snapshotByVersion.set(v.id, v.snapshot as LibrarySnapshot);
  }

  type Row = { id: string; current_version_id: string; updated_at: string };

  const needle = q.toLowerCase();
  const items: LibraryListItem[] = [];
  for (const row of (packs ?? []) as Row[]) {
    const snap = snapshotByVersion.get(row.current_version_id);
    if (!snap) continue;
    const title = snap.pack?.title ?? "";
    const packCourse = snap.pack?.course ?? "";
    const description = snap.pack?.description ?? "";
    const cards = Array.isArray(snap.cards) ? snap.cards : [];
    const topics = Array.from(new Set(cards.map((c) => (c.topic ?? "").trim()).filter(Boolean))).sort();

    if (course && packCourse.toLowerCase() !== course.toLowerCase()) continue;
    if (topic && !topics.some((t) => t.toLowerCase() === topic.toLowerCase())) continue;
    if (needle) {
      const haystack = [title, packCourse, topics.join(" ")].join(" ").toLowerCase();
      if (!haystack.includes(needle)) continue;
    }
    items.push({
      library_pack_id: row.id,
      current_version_id: row.current_version_id,
      title,
      course: packCourse,
      description,
      card_count: cards.length,
      topics,
      updated_at: row.updated_at,
    });
  }

  return json({
    library: items.slice(offset, offset + limit),
    total: items.length,
    limit,
    offset,
  });
});
