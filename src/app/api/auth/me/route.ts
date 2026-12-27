/**
 * GET /api/auth/me
 * Returns the signed-in user's profile and temporary-password status. Used by
 * the UI on boot to decide whether to force a password change.
 */

import type { NextRequest } from "next/server";
import { json, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";

export const dynamic = "force-dynamic";

export const GET = route(async (req: NextRequest) => {
  const ctx = await requireAuth(req, { allowPasswordChangeRequired: true });
  return json({
    user: { id: ctx.user.id, email: ctx.user.email ?? null },
    profile: ctx.profile,
    must_change_password: ctx.profile.must_change_password,
  });
});
