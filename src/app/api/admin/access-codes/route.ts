/**
 * Access-code administration (owner decision, see DECISIONS.md):
 *   GET    /api/admin/access-codes     list codes with bound-account details
 *   POST   /api/admin/access-codes     create a new code (shown once)
 *   PATCH  /api/admin/access-codes     revoke a code
 *
 * All actions require the admin role and are rate-limited. Plain codes are
 * never stored: only the SHA-256 hash is kept. Creation returns the plaintext
 * once so the admin can share it.
 */

import type { NextRequest } from "next/server";
import { accessCodeCreateSchema, accessCodeRevokeSchema } from "@/backend/core/validation";
import { ApiError, json, readJson, route } from "@/backend/server/http";
import { requireRoleAuth } from "@/backend/server/auth";
import { enforceRateLimit, RATE_LIMITS } from "@/backend/server/rate-limit";
import { getUserClient, getAdminClient } from "@/backend/server/supabase";
import { rpcError, throwIfError } from "@/backend/server/rpc";
import { generateAccessCode, hashAccessCode } from "@/backend/server/access-code";

export const dynamic = "force-dynamic";

const CODE_COLUMNS = "id, label, created_at, expires_at, revoked_at, bound_user_id, last_used_at";

export const GET = route(async (req: NextRequest) => {
  const auth = await requireRoleAuth(req, "admin");
  const { data, error } = await getUserClient(auth.token).rpc("crudd_admin_list_access_codes");
  if (error) throw rpcError(error);
  return json({ codes: data ?? [] });
});

export const POST = route(async (req: NextRequest) => {
  const auth = await requireRoleAuth(req, "admin");
  await enforceRateLimit(RATE_LIMITS.adminAction, auth.user.id);
  const input = await readJson(req, accessCodeCreateSchema, 4 * 1024);

  const admin = getAdminClient();
  const expiresAt =
    input.expires_in_days === null || input.expires_in_days === undefined
      ? null
      : new Date(Date.now() + input.expires_in_days * 24 * 60 * 60 * 1000).toISOString();

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const code = generateAccessCode();
    const { data, error } = await admin
      .from("access_codes")
      .insert({
        code_hash: hashAccessCode(code),
        label: input.label,
        created_by: auth.user.id,
        expires_at: expiresAt,
      })
      .select(CODE_COLUMNS)
      .single();
    if (!error && data) {
      return json({ code, access_code: data }, { status: 201 });
    }
    if (error?.code === "23505") continue; // hash collision: try another code
    throwIfError(error);
  }
  throw new ApiError("INTERNAL_ERROR", "Could not generate a unique access code. Please try again.");
});

export const PATCH = route(async (req: NextRequest) => {
  const auth = await requireRoleAuth(req, "admin");
  await enforceRateLimit(RATE_LIMITS.adminAction, auth.user.id);
  const input = await readJson(req, accessCodeRevokeSchema, 4 * 1024);

  const admin = getAdminClient();
  const { data: existing, error: readError } = await admin
    .from("access_codes")
    .select(CODE_COLUMNS)
    .eq("id", input.id)
    .maybeSingle();
  throwIfError(readError);
  if (!existing) throw new ApiError("NOT_FOUND", "Access code not found.");
  if (existing.revoked_at) return json({ access_code: existing });

  const { data: updated, error: updateError } = await admin
    .from("access_codes")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", input.id)
    .select(CODE_COLUMNS)
    .single();
  throwIfError(updateError);
  return json({ access_code: updated });
});
