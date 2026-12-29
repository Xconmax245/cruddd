/**
 * POST /api/auth/refresh
 * Exchanges a stored refresh token for a fresh access token. The UI calls this
 * when its short-lived access token expires so signed-in users are not forced
 * to sign in again mid-session.
 */

import type { NextRequest } from "next/server";
import { refreshSessionSchema } from "@/backend/core/validation";
import { ApiError, clientIp, json, readJson, route } from "@/backend/server/http";
import { enforceRateLimit, RATE_LIMITS } from "@/backend/server/rate-limit";
import { loadProfile } from "@/backend/server/auth";
import { getAdminClient, refreshSessionWithAnon } from "@/backend/server/supabase";

export const dynamic = "force-dynamic";

export const POST = route(async (req: NextRequest) => {
  const { refresh_token } = await readJson(req, refreshSessionSchema, 8 * 1024);
  await enforceRateLimit(RATE_LIMITS.sessionRefresh, clientIp(req));

  const { data, error } = await refreshSessionWithAnon(refresh_token);
  if (error || !data.session || !data.user) {
    throw new ApiError("UNAUTHENTICATED", "Your session has expired. Sign in again.");
  }

  const profile = await loadProfile(data.user.id);
  if (!profile || profile.disabled) {
    // Invalid/disabled account: revoke the fresh session so it cannot be used.
    await getAdminClient()
      .auth.admin.signOut(data.session.access_token, "local")
      .catch(() => undefined);
    throw new ApiError("UNAUTHENTICATED", "Your session has expired. Sign in again.");
  }

  return json({
    session: {
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      expires_at: data.session.expires_at ?? null,
    },
  });
});
