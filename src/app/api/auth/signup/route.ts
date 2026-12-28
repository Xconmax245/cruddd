/**
 * POST /api/auth/signup
 * Supabase email + password sign-up with name, email and password (8+ chars).
 * An admin-issued access code is optional; when supplied it is validated and
 * bound to the new account. Email
 * confirmation is off: the session is returned immediately so the UI can
 * offer the one-time guest-data import.
 *
 * Rate-limited per IP, per email and per code (BUILD_DIRECTIVE §3).
 */

import type { NextRequest } from "next/server";
import { accessCodeState } from "@/backend/core/access-code";
import { signUpSchema } from "@/backend/core/validation";
import { ApiError, clientIp, json, readJson, route } from "@/backend/server/http";
import { enforceRateLimit, RATE_LIMITS } from "@/backend/server/rate-limit";
import { getAdminClient, signUpWithAnon } from "@/backend/server/supabase";
import { findAccessCodeHashByLookup, hashAccessCode } from "@/backend/server/access-code";

interface SignUpResult {
  user: { id: string; email: string | null; name: string } | null;
  session: { access_token: string; refresh_token: string; expires_at: number | null } | null;
  needsEmailConfirmation: boolean;
}

export const POST = route(async (req: NextRequest) => {
  const { name, email, password, access_code } = await readJson(req, signUpSchema, 8 * 1024);

  await enforceRateLimit(RATE_LIMITS.signUpIp, clientIp(req));
  await enforceRateLimit(RATE_LIMITS.signUpEmail, email);
  const admin = getAdminClient();
  const codeRow = access_code
    ? await findAccessCodeHashByLookup(admin, hashAccessCode(access_code)).catch(() => null)
    : null;
  if (access_code) {
    await enforceRateLimit(RATE_LIMITS.accessCodeHash, hashAccessCode(access_code));
    if (!codeRow) {
      throw new ApiError("INVALID_ACCESS_CODE", "That access code isn't valid. Check it and try again.");
    }
    if (accessCodeState(codeRow) === "revoked") {
      throw new ApiError("INVALID_ACCESS_CODE", "That access code has been revoked. Ask your department admin for a new one.");
    }
    if (accessCodeState(codeRow) === "expired") {
      throw new ApiError("INVALID_ACCESS_CODE", "That access code has expired. Ask your department admin for a new one.");
    }
    if (codeRow.bound_user_id) {
      throw new ApiError(
        "INVALID_ACCESS_CODE",
        "That access code has already been used to create an account. Ask your department admin for a new one.",
      );
    }
  }

  // Only `name` is read by the profile trigger; roles are never taken from metadata.
  const { data, error } = await signUpWithAnon(email, password, name);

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

  // Bind the access code to the new account atomically. If another request
  // bound it in the meantime, undo the new account and report the conflict.
  if (access_code && codeRow) {
    const { data: boundRows, error: bindError } = await admin
      .from("access_codes")
      .update({ bound_user_id: data.user.id, last_used_at: new Date().toISOString() })
      .eq("id", codeRow.id)
      .is("bound_user_id", null)
      .select("id");
    if (bindError || !boundRows || boundRows.length === 0) {
      await admin.auth.admin.deleteUser(data.user.id).catch(() => undefined);
      throw new ApiError(
        "INVALID_ACCESS_CODE",
        "That access code was just used to create another account. Ask your department admin for a new one.",
      );
    }
  }

  // Harmless if the auth trigger already created the profile: fill the name.
  const { error: profileError } = await admin
    .from("profiles")
    .upsert({ id: data.user.id, name }, { onConflict: "id", ignoreDuplicates: true });
  if (profileError) {
    console.error("[auth/signup] profile upsert failed:", profileError.message);
  }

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
