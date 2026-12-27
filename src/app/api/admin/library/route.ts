/**
 * Admin library management (BUILD_DIRECTIVE §3 & §10 screens):
 *   GET   /api/admin/library, every library pack with version history, hidden flag, source status.
 *   PATCH /api/admin/library, hide or show a library pack ({ library_pack_id, hidden }).
 *   DELETE /api/admin/library?id=, remove a library pack from the library.
 *   POST  /api/admin/library, import approved content from a validated JSON payload
 *        (used by scripts/import-content.ts and the admin content screen).
 */

import type { NextRequest } from "next/server";
import { z } from "zod";
import { libraryVisibilitySchema } from "@/backend/core/validation";
import { ApiError, json, readJson, route } from "@/backend/server/http";
import { requireRoleAuth } from "@/backend/server/auth";
import { enforceRateLimit, RATE_LIMITS } from "@/backend/server/rate-limit";
import { getUserClient, getAdminClient } from "@/backend/server/supabase";
import { rpcError, throwIfError } from "@/backend/server/rpc";

export const dynamic = "force-dynamic";

export const GET = route(async (req: NextRequest) => {
  const auth = await requireRoleAuth(req, "admin");
  const supabase = getUserClient(auth.token);
  const { data: packs, error } = await supabase
    .from("library_packs")
    .select("id, source_pack_id, current_version_id, hidden, created_at, updated_at")
    .order("updated_at", { ascending: false });
  throwIfError(error);

  const versionIds = (packs ?? []).map((p) => p.current_version_id).filter(Boolean) as string[];
  const titles = new Map<string, { title: string; course: string; card_count: number }>();
  if (versionIds.length > 0) {
    const { data: versions } = await supabase.from("library_versions").select("id, snapshot").in("id", versionIds);
    for (const v of versions ?? []) {
      const snap = v.snapshot as { pack?: { title?: string; course?: string }; cards?: unknown[] };
      titles.set(v.id, {
        title: snap.pack?.title ?? "Untitled",
        course: snap.pack?.course ?? "",
        card_count: (snap.cards ?? []).length,
      });
    }
  }

  return json({
    library: (packs ?? []).map((p) => ({
      ...p,
      ...(p.current_version_id && titles.get(p.current_version_id) ? titles.get(p.current_version_id) : { title: "", course: "", card_count: 0 }),
    })),
  });
});

export const PATCH = route(async (req: NextRequest) => {
  const auth = await requireRoleAuth(req, "admin");
  await enforceRateLimit(RATE_LIMITS.adminAction, auth.user.id);
  const input = await readJson(req, libraryVisibilitySchema, 4 * 1024);
  const { data, error } = await getUserClient(auth.token).rpc("crudd_admin_set_library_hidden", {
    p_library_pack_id: input.library_pack_id,
    p_hidden: input.hidden,
  });
  if (error) throw rpcError(error);
  return json({ library_pack: data });
});

export const DELETE = route(async (req: NextRequest) => {
  const auth = await requireRoleAuth(req, "admin");
  await enforceRateLimit(RATE_LIMITS.adminAction, auth.user.id);
  const id = z.string().uuid().parse(new URL(req.url).searchParams.get("id"));
  const { error } = await getUserClient(auth.token).rpc("crudd_admin_delete_library_pack", { p_library_pack_id: id });
  if (error) throw rpcError(error);
  return json({ ok: true, id });
});

const contentCardSchema = z.object({
  question: z.string().trim().min(1).max(500),
  answer: z.string().trim().min(1).max(120),
  alternatives: z.array(z.string().trim().min(1).max(120)).max(10).default([]),
  source: z.string().trim().max(200).default(""),
  topic: z.string().trim().max(80).default(""),
  reversible: z.boolean().default(false),
});

const contentPackSchema = z.object({
  key: z.string().regex(/^[a-z0-9-]{2,60}$/),
  title: z.string().trim().min(1).max(120),
  course: z.string().trim().max(120).default(""),
  description: z.string().trim().max(500).default(""),
  cards: z.array(contentCardSchema).min(1).max(500),
});

const importBodySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("sample_pack"), payload: contentPackSchema }),
  z.object({
    kind: z.literal("admin_pack"),
    payload: contentPackSchema,
  }),
]);

/**
 * Content import (admin only):
 *  - "sample_pack": stores the approved sample in sample_contents so signed-in
 *    users can save it with crudd_create_sample_pack. The sample uses only
 *    content supplied by the owner (BUILD_DIRECTIVE §13).
 *  - "admin_pack": publishes owner-supplied content directly as a library pack
 *    (approved by the importing admin).
 */
export const POST = route(async (req: NextRequest) => {
  const auth = await requireRoleAuth(req, "admin");
  await enforceRateLimit(RATE_LIMITS.adminAction, auth.user.id);
  const { kind, payload } = await readJson(req, importBodySchema, 2 * 1024 * 1024);
  const admin = getAdminClient();

  for (const card of payload.cards) {
    for (const value of [card.question, card.answer, card.source, card.topic, ...(card.alternatives ?? [])]) {
      if (value.includes("|")) throw new ApiError("VALIDATION_ERROR", 'Content cannot contain "|".');
    }
  }

  if (kind === "sample_pack") {
    const { error } = await admin.from("sample_contents").upsert(
      { key: payload.key, title: payload.title, course: payload.course, description: payload.description, cards: payload.cards },
      { onConflict: "key" },
    );
    throwIfError(error);
    return json({ ok: true, kind, key: payload.key, card_count: payload.cards.length }, { status: 201 });
  }

  // admin_pack: create a library pack + approved version with a server-built snapshot.
  const libraryId = crypto.randomUUID();
  const versionId = crypto.randomUUID();
  const snapshot = {
    version: 1,
    pack: { title: payload.title, course: payload.course, description: payload.description },
    // Library card refs are frozen, stable ids live at "[library_pack_id]:[card]".
    cards: payload.cards.map((c, i) => ({
      id: `${libraryId}:${i + 1}`,
      pack_ref: `lib:${libraryId}`,
      type: "text",
      question: c.question,
      answer: c.answer,
      alternatives: c.alternatives,
      source: c.source,
      topic: c.topic,
      reversible: c.reversible,
      image_id: null,
      image_path: null,
    })),
    image_paths: {},
  };
  const { error: libError } = await admin.from("library_packs").insert({ id: libraryId, hidden: false, updated_at: new Date().toISOString() });
  throwIfError(libError);
  const { error: versionError } = await admin
    .from("library_versions")
    .insert({ id: versionId, library_pack_id: libraryId, snapshot, approved_by: auth.user.id });
  throwIfError(versionError);
  const { error: setError } = await admin.from("library_packs").update({ current_version_id: versionId }).eq("id", libraryId);
  throwIfError(setError);
  return json({ ok: true, kind, library_pack_id: libraryId, version_id: versionId, card_count: snapshot.cards.length }, { status: 201 });
});
