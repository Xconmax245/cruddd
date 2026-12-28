/**
 * GET /api/auth/me
 * Returns the signed-in user's profile and temporary-password status. Used by
 * the UI on boot to decide whether to force a password change.
 */

import type { NextRequest } from "next/server";
import { json, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { getUserClient } from "@/backend/server/supabase";
import { recordSignIn } from "@/backend/server/xp";

export const dynamic = "force-dynamic";

export const GET = route(async (req: NextRequest) => {
  const ctx = await requireAuth(req, { allowPasswordChangeRequired: true });
  // Daily sign-in ledger for XP (best effort: never block boot on it).
  let signIn = null;
  if (!ctx.profile.must_change_password) {
    try {
      signIn = await recordSignIn(getUserClient(ctx.token));
    } catch {
      signIn = null;
    }
  }
  return json({
    sign_in: signIn,
    user: { id: ctx.user.id, email: ctx.user.email ?? null },
    profile: ctx.profile,
    must_change_password: ctx.profile.must_change_password,
  });
});
