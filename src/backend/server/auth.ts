/**
 * Authentication and role guards for API routes (BUILD_DIRECTIVE §3 & §9).
 *
 * Every route resolves the caller through `requireAuth`, which:
 *  - verifies the bearer access token with Supabase Auth,
 *  - loads the caller's profile (role, disabled, must_change_password),
 *  - denies disabled accounts all server access,
 *  - blocks routes until a temporary password has been changed.
 */

import type { User } from "@supabase/supabase-js";
import type { Role } from "@/backend/core/types";
import { ROLE_RANK } from "@/backend/core/types";
import { getAdminClient } from "./supabase";
import { ApiError, bearerToken } from "./http";

export interface ProfileRow {
  id: string;
  name: string;
  role: Role;
  disabled: boolean;
  must_change_password: boolean;
  created_at: string;
}

export interface AuthContext {
  user: User;
  profile: ProfileRow;
  token: string;
}

export interface RequireAuthOptions {
  /** Allow access while must_change_password is set (only the change-password flow). */
  allowPasswordChangeRequired?: boolean;
}

export function profileIsUsable(profile: Pick<ProfileRow, "disabled" | "must_change_password">): void {
  if (profile.disabled) {
    throw new ApiError("ACCOUNT_DISABLED", "This account has been disabled. Contact a department admin.");
  }
}

export async function loadProfile(userId: string): Promise<ProfileRow | null> {
  const { data, error } = await getAdminClient()
    .from("profiles")
    .select("id, name, role, disabled, must_change_password, created_at")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw new Error(`Could not load profile: ${error.message}`);
  return (data as ProfileRow | null) ?? null;
}

/** Resolve and verify the caller. Throws ApiError on any failure. */
export async function requireAuth(req: Request, options: RequireAuthOptions = {}): Promise<AuthContext> {
  const token = bearerToken(req);
  if (!token) throw new ApiError("UNAUTHENTICATED", "Sign in to continue.");

  const admin = getAdminClient();
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) throw new ApiError("UNAUTHENTICATED", "Your session has expired. Sign in again.");

  const profile = await loadProfile(data.user.id);
  if (!profile) throw new ApiError("UNAUTHENTICATED", "Your account profile is missing. Contact an admin.");

  profileIsUsable(profile);
  if (profile.must_change_password && !options.allowPasswordChangeRequired) {
    throw new ApiError("PASSWORD_CHANGE_REQUIRED", "Change your temporary password before continuing.");
  }

  return { user: data.user, profile, token };
}

/** Require at least the given role (student < reviewer < admin). */
export function requireRole(ctx: AuthContext, minimum: Role): void {
  const have = ROLE_RANK[ctx.profile.role] ?? 0;
  const need = ROLE_RANK[minimum];
  if (have < need) {
    throw new ApiError("FORBIDDEN", "You do not have permission to do that.");
  }
}

/** Convenience: authenticate and require a role in one call. */
export async function requireRoleAuth(req: Request, minimum: Role): Promise<AuthContext> {
  const ctx = await requireAuth(req);
  requireRole(ctx, minimum);
  return ctx;
}
