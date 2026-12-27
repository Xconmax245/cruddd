/**
 * POST /api/auth/access-code
 * Sign in with an admin-issued access code (owner decision, see DECISIONS.md).
 *
 * A valid unbound code creates a standard Supabase account (name from the
 * body) and signs the caller in. A bound code signs the caller straight back
 * in via a server-issued magic-link session, so code-only accounts never store
 * a visible password.
 */

import type { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { accessCodeRedeemSchema } from "@/backend/core/validation";
import { accessCodeState } from "@/backend/core/access-code";
import { ApiError, clientIp, json, readJson, route } from "@/backend/server/http";
import { enforceRateLimit, RATE_LIMITS } from "@/backend/server/rate-limit";
import { loadProfile } from "@/backend/server/auth";
import { getAdminClient } from "@/backend/server/supabase";
import { getPublicEnv } from "@/backend/server/env";
import { findAccessCodeHashByLookup, hashAccessCode } from "@/backend/server/access-code";

export const dynamic = "force-dynamic";

interface IssuedSession {
  access_token: string;
  refresh_token: string;
  expires_at: number | null;
}

/** Exchange a server-generated magic-link token for a normal session. */
async function issueSessionForEmail(email: string): Promise<IssuedSession> {
  const admin = getAdminClient();
  const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (linkError || !link?.properties?.hashed_token) {
    console.error("[auth/access-code] generateLink failed:", linkError?.message);
    throw new ApiError("INTERNAL_ERROR", "Could not sign you in with that code. Please try again.");
  }
  const pub = getPublicEnv();
  const anon = createClient(pub.supabaseUrl, pub.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { "X-Client-Info": "crudd-server-user" } },
  });
  const { data: otp, error: otpError } = await anon.auth.verifyOtp({
    type: "magiclink",
    token_hash: link.properties.hashed_token,
  });
  if (otpError || !otp?.session) {
    console.error("[auth/access-code] verifyOtp failed:", otpError?.message);
    throw new ApiError("INTERNAL_ERROR", "Could not complete the sign-in. Please try again.");
  }
  return {
    access_token: otp.session.access_token,
    refresh_token: otp.session.refresh_token,
    expires_at: otp.session.expires_at ?? null,
  };
}

export const POST = route(async (req: NextRequest) => {
  const { code, name } = await readJson(req, accessCodeRedeemSchema, 8 * 1024);
  const codeHash = hashAccessCode(code);
  await enforceRateLimit(RATE_LIMITS.accessCodeIp, clientIp(req));
  await enforceRateLimit(RATE_LIMITS.accessCodeHash, codeHash);

  const admin = getAdminClient();
  const row = await findAccessCodeHashByLookup(admin, codeHash).catch(() => null);
  if (!row) {
    throw new ApiError("INVALID_ACCESS_CODE", "That access code isn't valid. Check it and try again.");
  }
  if (accessCodeState(row) === "revoked") {
    throw new ApiError("INVALID_ACCESS_CODE", "That access code has been revoked. Ask your department admin for a new one.");
  }
  if (accessCodeState(row) === "expired") {
    throw new ApiError("INVALID_ACCESS_CODE", "That access code has expired. Ask your department admin for a new one.");
  }

  // Already bound: sign the account straight back in.
  if (row.bound_user_id) {
    const { data: userData, error: userError } = await admin.auth.admin.getUserById(row.bound_user_id);
    if (userError || !userData.user?.email) {
      throw new ApiError("INVALID_ACCESS_CODE", "That access code isn't linked to a usable account. Ask your department admin for help.");
    }
    const profile = await loadProfile(userData.user.id);
    if (!profile) {
      throw new ApiError("INVALID_ACCESS_CODE", "Your account profile is missing. Contact an admin.");
    }
    if (profile.disabled) {
      throw new ApiError("ACCOUNT_DISABLED", "This account has been disabled. Contact a department admin.");
    }
    const session = await issueSessionForEmail(userData.user.email);
    try {
      await admin.from("access_codes").update({ last_used_at: new Date().toISOString() }).eq("id", row.id);
    } catch {
      // Best-effort timestamp; sign-in must not fail because of it.
    }
    return json({
      session,
      user: { id: userData.user.id, email: userData.user.email },
      profile,
      must_change_password: profile.must_change_password,
    });
  }

  // Unbound: ask for a name first, then create the account.
  if (!name) {
    return json({ state: "name_required" as const });
  }

  const email = `student-${String(row.id).slice(0, 8)}-${Date.now().toString(36)}@students.crudd.app`;
  const password = `CruddCode-${String(row.id).slice(0, 4)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const created = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { name },
  });
  if (created.error || !created.data.user) {
    console.error("[auth/access-code] createUser failed:", created.error?.message);
    throw new ApiError("INTERNAL_ERROR", "Could not create your account. Please try again.");
  }

  // Bind the code to the new account atomically. If someone else bound it in
  // the meantime, remove the account we just created and report the conflict.
  const { data: boundRows, error: bindError } = await admin
    .from("access_codes")
    .update({ bound_user_id: created.data.user.id, last_used_at: new Date().toISOString() })
    .eq("id", row.id)
    .is("bound_user_id", null)
    .select("id");
  if (bindError || !boundRows || boundRows.length === 0) {
    await admin.auth.admin.deleteUser(created.data.user.id).catch(() => undefined);
    throw new ApiError(
      "INVALID_ACCESS_CODE",
      "That access code was just used to create another account. Ask your department admin for a new one.",
    );
  }

  // The profile trigger fills the name from metadata; upsert is harmless backup.
  try {
    await admin
      .from("profiles")
      .upsert({ id: created.data.user.id, name }, { onConflict: "id", ignoreDuplicates: true });
  } catch {
    // The trigger normally creates the profile already; loadProfile below checks.
  }

  const profile = await loadProfile(created.data.user.id);
  if (!profile) {
    throw new ApiError("INTERNAL_ERROR", "Could not set up your profile. Please try again.");
  }
  const session = await issueSessionForEmail(email);
  return json(
    {
      session,
      user: { id: created.data.user.id, email },
      profile,
      must_change_password: false,
    },
    { status: 201 },
  );
});
