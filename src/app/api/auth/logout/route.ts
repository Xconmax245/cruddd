/**
 * POST /api/auth/logout
 * Ends the caller's session server-side (revokes refresh tokens).
 */

import type { NextRequest } from "next/server";
import { json, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { getAdminClient } from "@/backend/server/supabase";

export const POST = route(async (req: NextRequest) => {
  const ctx = await requireAuth(req, { allowPasswordChangeRequired: true });
  // "local" scope ends this device's session; other devices stay signed in.
  await getAdminClient()
    .auth.admin.signOut(ctx.token, "local")
    .then(({ error }) => {
      if (error) console.error("[auth/logout] signOut error:", error.message);
    });
  return json({ ok: true });
});
