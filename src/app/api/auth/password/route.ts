/**
 * POST /api/auth/password
 * Change the signed-in user's own password. A user who was issued a one-time
 * temporary password must change it at next login: this route is the only one
 * allowed to run while must_change_password is set, and it clears the flag.
 */

import type { NextRequest } from "next/server";
import { changePasswordSchema } from "@/backend/core/validation";
import { ApiError, json, readJson, route } from "@/backend/server/http";
import { enforceRateLimit, RATE_LIMITS } from "@/backend/server/rate-limit";
import { requireAuth } from "@/backend/server/auth";
import { getAdminClient } from "@/backend/server/supabase";
import { getUserClient } from "@/backend/server/supabase";

export const POST = route(async (req: NextRequest) => {
  const ctx = await requireAuth(req, { allowPasswordChangeRequired: true });
  const { current_password, new_password } = await readJson(req, changePasswordSchema, 8 * 1024);

  await enforceRateLimit(RATE_LIMITS.passwordChange, ctx.user.id);

  if (current_password === new_password) {
    throw new ApiError("VALIDATION_ERROR", "Choose a password that is different from your current one.");
  }

  // Verify the current password by attempting a sign-in as this user.
  const admin = getAdminClient();
  const { error: verifyError } = await admin.auth.signInWithPassword({
    email: ctx.user.email ?? "",
    password: current_password,
  });
  if (verifyError) {
    throw new ApiError("FORBIDDEN", "Your current password is incorrect.");
  }

  // Update via the user-scoped client so the change is attributed to the user.
  const userClient = getUserClient(ctx.token);
  const { error: updateError } = await userClient.auth.updateUser({ password: new_password });
  if (updateError) {
    console.error("[auth/password] update failed:", updateError.message);
    throw new ApiError("INTERNAL_ERROR", "Could not update your password. Please try again.");
  }

  // Clear the temporary-password flag (service role is allowed to change flags).
  const { error: profileError } = await admin
    .from("profiles")
    .update({ must_change_password: false })
    .eq("id", ctx.user.id);
  if (profileError) {
    console.error("[auth/password] clearing flag failed:", profileError.message);
    throw new ApiError("INTERNAL_ERROR", "Password changed, but the account flag could not be cleared. Contact an admin.");
  }

  return json({ ok: true, must_change_password: false });
});
