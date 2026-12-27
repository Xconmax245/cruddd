/**
 * Server-only access-code helpers: generation and hashing.
 *
 * Plain codes are never stored. Only the SHA-256 hash is kept in
 * `public.access_codes`; the plaintext is returned once when an admin creates
 * the code. The prefix is a domain separator so the hash cannot be reused
 * against another table.
 */

import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ACCESS_CODE_ALPHABET,
  ACCESS_CODE_LENGTH,
  formatAccessCode,
  normalizeAccessCode,
} from "@/backend/core/access-code";
import { ApiError } from "./http";

/** Random code in display form (XXXX-XXXX), 40 bits of entropy. */
export function generateAccessCode(): string {
  const bytes = randomBytes(ACCESS_CODE_LENGTH);
  let raw = "";
  for (let i = 0; i < ACCESS_CODE_LENGTH; i += 1) raw += ACCESS_CODE_ALPHABET[bytes[i] % ACCESS_CODE_ALPHABET.length];
  return formatAccessCode(raw);
}

/** Stable SHA-256 hex digest of the normalised code. */
export function hashAccessCode(input: string): string {
  return createHash("sha256").update(`crudd.access-code.v1:${normalizeAccessCode(input)}`).digest("hex");
}

/** Pure lookup of the code row for a plain code (admin-only table access). */
export interface AccessCodeRow {
  id: string;
  label: string;
  bound_user_id: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  created_by: string | null;
}
export async function findAccessCodeHashByLookup(
  admin: SupabaseClient,
  codeHash: string,
): Promise<AccessCodeRow | null> {
  const { data: rowData, error } = await admin
    .from("access_codes")
    .select("id, label, bound_user_id, revoked_at, expires_at, created_by")
    .eq("code_hash", codeHash)
    .maybeSingle();
  if (error) throw new Error(`Could not read the access code: ${error.message}`);
  const row = (rowData as AccessCodeRow | null) ?? null;
  return row;
}

/** Return only enough for the client to render a row (no hashes). */
export type AccessCodeListItem = {
  id: string;
  label: string;
  created_at: string;
  expires_at: string | null;
  revoked_at: string | null;
  bound_user_id: string | null;
  bound_name: string | null;
  bound_email: string | null;
  last_used_at: string | null;
  created_by_name: string | null;
};

/** Admin-only listing via the RPC, wrapped for the route layer. */
export async function listAccessCodes(client: SupabaseClient): Promise<AccessCodeListItem[]> {
  const { data, error } = await client.rpc("crudd_admin_list_access_codes");
  if (error) throw new ApiError("INTERNAL_ERROR", "Could not load the access codes.");
  return (data ?? []) as AccessCodeListItem[];
}
