/**
 * POST /api/auth/signup
 * Supabase email + password sign-up with name, email, password (8+ chars).
 * Email confirmation is off: the session is returned immediately so the UI can
 * offer the one-time guest-data import.
 *
 * Rate-limited per IP and per email (BUILD_DIRECTIVE §3).
 */

import type { NextRequest } from "next/server";
import { signUpSchema } from "@/backend/core/validation";
import { ApiError, clientIp, json, readJson, route } from "@/backend/server/http";
import { enforceRateLimit, RATE_LIMITS } from "@/backend/server/rate-limit";
import { getAdminClient } from "@/backend/server/supabase";
import { getServerEnv } from "@/backend/server/env";

interface SignUpResult {
  user: { id: string; email: string | null; name: string } | null;
  session: { access_token: string; refresh_token: string; expires_at: number | null } | null;
  needsEmailConfirmation: boolean;
}

export const POST = route(async (req: NextRequest) => {
  const { name, email, password } = await readJson(req, signUpSchema, 8 * 1024);

  await enforceRateLimit(RATE_LIMITS.signUpIp, clientIp(req));
  await enforceRateLimit(RATE_LIMITS.signUpEmail, email);

  const admin = getAdminClient();
  const { data, error } = await admin.auth.signUp({
    email,
    password,
    options: {
      // Only `name` is read by the profile trigger; roles are never taken from metadata.
      data: { name },
      emailRedirectTo: undefined,
    },
  });

  if (error) {
    const message = error.message.toLowerCase();
    if (message.includes("already registered") || message.includes("already exists") || error.status === 422) {
      throw new ApiError("CONFLICT", "An account with this email already exists. Try logging in.");
    }
    if (error.status === 429) {
      throw new ApiError("RATE_LIMITED", "Too many attempts. Please wait a little and try again.");
    }
    console.error("[auth/signup] failed:", error.status, error.message);
    throw new ApiError("INTERNAL_ERROR", "Could not create your account. Please try again.");
  }

  // Email confirmation is off, so Supabase returns a session. If the project
  // still has confirmation enabled, tell the user clearly instead of failing.
  if (!data.session || !data.user) {
    return json<SignUpResult>(
      { user: null, session: null, needsEmailConfirmation: true },
      { status: 201 },
    );
  }

  // Harmless if the auth trigger already created the profile: fill the name.
  const { error: profileError } = await admin
    .from("profiles")
    .upsert({ id: data.user.id, name }, { onConflict: "id", ignoreDuplicates: true });
  if (profileError) {
    console.error("[auth/signup] profile upsert failed:", profileError.message);
  }

  // Best-effort welcome-free path: nothing else to write.
  void getServerEnv();

  return json<SignUpResult>(
    {
      user: { id: data.user.id, email: data.user.email ?? email, name },
      session: {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
        expires_at: data.session.expires_at ?? null,
      },
      needsEmailConfirmation: false,
    },
    { status: 201 },
  );
});
