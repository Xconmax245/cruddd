/**
 * Admin feedback + sample pack:
 *   GET  /api/admin/feedback, every user's (and guest's) feedback (newest first)
 *        with rating, comment, date, name or "Guest", plus average and count.
 *   PATCH /api/admin/feedback, mark feedback read/closed ({ id, status }).
 *   POST /api/admin/feedback, not used; see /api/admin/library for sample import.
 */

import type { NextRequest } from "next/server";
import { z } from "zod";
import { json, readJson, route } from "@/backend/server/http";
import { requireRoleAuth } from "@/backend/server/auth";
import { getAdminClient } from "@/backend/server/supabase";
import { throwIfError } from "@/backend/server/rpc";

export const dynamic = "force-dynamic";

export const GET = route(async (req: NextRequest) => {
  await requireRoleAuth(req, "admin");
  const url = new URL(req.url);
  const status = url.searchParams.get("status");
  let query = getAdminClient()
    .from("feedback")
    .select("id, user_id, message, rating, status, created_at")
    .order("created_at", { ascending: false })
    .limit(200);
  if (status && ["new", "read", "closed"].includes(status)) query = query.eq("status", status);

  const [{ data, error }, ratingsRes] = await Promise.all([
    query,
    getAdminClient().from("feedback").select("rating").not("rating", "is", null),
  ]);
  throwIfError(error);
  throwIfError(ratingsRes.error);

  const rows = data ?? [];
  const userIds = Array.from(
    new Set(rows.map((row) => row.user_id).filter((id): id is string => typeof id === "string")),
  );
  const names = new Map<string, string>();
  if (userIds.length > 0) {
    const { data: profiles, error: profilesError } = await getAdminClient()
      .from("profiles")
      .select("id, name")
      .in("id", userIds);
    throwIfError(profilesError);
    for (const profile of profiles ?? []) {
      if (typeof profile.id === "string" && typeof profile.name === "string") {
        names.set(profile.id, profile.name);
      }
    }
  }

  const ratings = (ratingsRes.data ?? [])
    .map((row) => row.rating)
    .filter((value): value is number => typeof value === "number");
  const average =
    ratings.length > 0
      ? Math.round((ratings.reduce((sum, value) => sum + value, 0) / ratings.length) * 10) / 10
      : null;

  return json({
    feedback: rows.map((row) => ({
      ...row,
      name: typeof row.user_id === "string" ? (names.get(row.user_id) ?? null) : null,
    })),
    rating_summary: { average, count: ratings.length },
  });
});

const patchSchema = z.object({ id: z.string().uuid(), status: z.enum(["new", "read", "closed"]) });

export const PATCH = route(async (req: NextRequest) => {
  await requireRoleAuth(req, "admin");
  const input = await readJson(req, patchSchema, 2 * 1024);
  const { data, error } = await getAdminClient()
    .from("feedback")
    .update({ status: input.status })
    .eq("id", input.id)
    .select("id, status")
    .maybeSingle();
  throwIfError(error);
  return json({ feedback: data });
});
