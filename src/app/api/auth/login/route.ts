/**
 * POST /api/auth/login
 * Email + password login. Disabled accounts are refused with a clear message
 * and rate limits apply per IP and per email (BUILD_DIRECTIVE §3).
 */

import type { NextRequest } from "next/server";
import { loginSchema } from "@/backend/core/validation";
import { ApiError, clientIp, json, readJson, route } from "@/backend/server/http";
import { enforceRateLimit, RATE_LIMITS } from "@/backend/server/rate-limit";
import { loadProfile } from "@/backend/server/auth";
import { getAdminClient, verifyPasswordWithAnon } from "@/backend/server/supabase";

export const POST = route(async (req: NextRequest) => {
  const { email, password } = await readJson(req, loginSchema, 8 * 1024);

  await enforceRateLimit(RATE_LIMITS.loginIp, clientIp(req));
  await enforceRateLimit(RATE_LIMITS.loginEmail, email);

  const admin = getAdminClient();
  const { data, error } = await verifyPasswordWithAnon(email, password);
  if (error || !data.session || !data.user) {
    // Generic message: never reveal whether the email exists.
    throw new ApiError("UNAUTHENTICATED", "Email or password is incorrect.");
  }

  const profile = await loadProfile(data.user.id);
  if (!profile) {
    throw new ApiError("UNAUTHENTICATED", "Your account profile is missing. Contact an admin.");
  }

  if (profile.disabled) {
    // Invalidate the session server-side as well: disabled accounts lose all access.
    await admin.auth.admin.signOut(data.session.access_token, "global").catch(() => undefined);
    throw new ApiError("ACCOUNT_DISABLED", "This account has been disabled. Contact a department admin.");
  }

  return json({
    session: {
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      expires_at: data.session.expires_at ?? null,
    },
    user: { id: data.user.id, email: data.user.email ?? email },
    profile,
    must_change_password: profile.must_change_password,
  });
});
