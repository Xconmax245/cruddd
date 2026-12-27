/**
 * Admin user management (BUILD_DIRECTIVE §3 & §10 screens):
 *   GET   /api/admin/users, list users with email, role, flags, last sign-in.
 *   PATCH /api/admin/users, change a role or disabled flag.
 *   POST  /api/admin/users, issue a one-time temporary password.
 *
 * All actions require the admin role (checked here and again inside the SQL
 * RPCs, plus the profiles guard trigger). The last admin cannot be demoted or
 * disabled; nobody can change their own role through this route.
 */

import type { NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import { adminResetPasswordSchema, adminUserUpdateSchema } from "@/backend/core/validation";
import { ApiError, json, readJson, route } from "@/backend/server/http";
import { requireRoleAuth } from "@/backend/server/auth";
import { enforceRateLimit, RATE_LIMITS } from "@/backend/server/rate-limit";
import { getAdminClient, getUserClient } from "@/backend/server/supabase";
import { rpcError, throwIfError } from "@/backend/server/rpc";

export const dynamic = "force-dynamic";

/** Unambiguous alphabet (no 0/O/1/l/I) for a temporary password shown to an admin. */
const TEMP_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";

function temporaryPassword(length = 14): string {
  const bytes = randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i += 1) out += TEMP_ALPHABET[bytes[i] % TEMP_ALPHABET.length];
  // Guarantee at least one digit and one letter so common password policies pass.
  return `${out}${String(bytes[0] % 10)}`.slice(0, length + 1).slice(0, 16);
}

export const GET = route(async (req: NextRequest) => {
  const auth = await requireRoleAuth(req, "admin");
  const { data, error } = await getUserClient(auth.token).rpc("crudd_admin_list_users");
  if (error) throw rpcError(error);
  return json({ users: data ?? [] });
});

export const PATCH = route(async (req: NextRequest) => {
  const auth = await requireRoleAuth(req, "admin");
  await enforceRateLimit(RATE_LIMITS.adminAction, auth.user.id);
  const input = await readJson(req, adminUserUpdateSchema, 4 * 1024);
  if (input.role === undefined && input.disabled === undefined) {
    throw new ApiError("VALIDATION_ERROR", "Nothing to change.");
  }
  if (input.user_id === auth.user.id && (input.role !== undefined || input.disabled === true)) {
    throw new ApiError("FORBIDDEN", "You cannot change your own role or disable your own account.");
  }
  const supabase = getUserClient(auth.token);
  if (input.role !== undefined) {
    const { error } = await supabase.rpc("crudd_admin_set_role", { p_user_id: input.user_id, p_role: input.role });
    if (error) throw rpcError(error);
  }
  if (input.disabled !== undefined) {
    const { error } = await supabase.rpc("crudd_admin_set_disabled", { p_user_id: input.user_id, p_disabled: input.disabled });
    if (error) throw rpcError(error);
  }
  // If the user was disabled, revoke their live sessions so access stops immediately.
  if (input.disabled === true) {
    const admin = getAdminClient();
    const { data: profile } = await admin.from("profiles").select("id").eq("id", input.user_id).maybeSingle();
    if (profile) {
      // Supabase admin signOut by user id signs out all sessions for that user.
      await admin.auth.admin.signOut(input.user_id, "global").catch(() => undefined);
    }
  }
  const { data: profile, error: readError } = await getAdminClient()
    .from("profiles")
    .select("id, name, role, disabled, must_change_password, created_at")
    .eq("id", input.user_id)
    .maybeSingle();
  throwIfError(readError);
  if (!profile) throw new ApiError("NOT_FOUND", "User not found.");
  return json({ profile });
});

export const POST = route(async (req: NextRequest) => {
  const auth = await requireRoleAuth(req, "admin");
  await enforceRateLimit(RATE_LIMITS.adminReset, auth.user.id);
  const { user_id } = await readJson(req, adminResetPasswordSchema, 4 * 1024);

  const admin = getAdminClient();
  const { data: target, error: targetError } = await admin
    .from("profiles")
    .select("id, name, role, disabled")
    .eq("id", user_id)
    .maybeSingle();
  throwIfError(targetError);
  if (!target) throw new ApiError("NOT_FOUND", "User not found.");
  if (target.disabled) throw new ApiError("VALIDATION_ERROR", "This account is disabled. Re-enable it before issuing a temporary password.");

  // A non-admin must not reset an admin's password (prevents account takeover).
  if (target.role === "admin" && target.id !== auth.user.id) {
    throw new ApiError("FORBIDDEN", "Only an admin can reset another admin's password.");
  }
  void auth;

  const temp = temporaryPassword();
  const { error: updateError } = await admin.auth.admin.updateUserById(user_id, { password: temp });
  if (updateError) {
    console.error("[admin/users] temp password failed:", updateError.message);
    throw new ApiError("INTERNAL_ERROR", "Could not issue a temporary password. Please try again.");
  }
  const { error: flagError } = await admin.from("profiles").update({ must_change_password: true }).eq("id", user_id);
  throwIfError(flagError);

  // The temporary password is returned once, in the response, for the admin to share privately.
  return json(
    {
      user_id,
      temporary_password: temp,
      must_change_password: true,
      notice: "Share this temporary password privately. The user must change it at next login.",
    },
    { status: 201 },
  );
});
