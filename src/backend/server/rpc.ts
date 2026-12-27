/**
 * Server helpers shared by API routes: input validation through Zod, mapping
 * Postgres exceptions raised by the SECURITY DEFINER RPCs into ApiErrors, and
 * converting a Supabase query error into a generic internal error.
 *
 * Postgres RPCs raise errors with specific SQLSTATEs:
 *   42501 -> FORBIDDEN, P0002 -> NOT_FOUND, 23505 -> CONFLICT, 22023/23514 -> VALIDATION_ERROR
 */

import type { PostgrestError } from "@supabase/supabase-js";
import { ApiError } from "./http";

const CODE_BY_SQLSTATE: Record<string, ConstructorParameters<typeof ApiError>[0]> = {
  "42501": "FORBIDDEN",
  P0002: "NOT_FOUND",
  "23505": "CONFLICT",
  "22023": "VALIDATION_ERROR",
  "23514": "VALIDATION_ERROR",
  "23503": "CONFLICT",
  "22P02": "BAD_REQUEST",
};

/** Map a PostgREST error coming from an RPC call to an ApiError. */
export function rpcError(error: PostgrestError | null, fallback = "Request failed."): ApiError {
  if (!error) return new ApiError("INTERNAL_ERROR", fallback);
  const code = CODE_BY_SQLSTATE[error.code] ?? "INTERNAL_ERROR";
  // The RPCs raise messages intended for users; keep them for user-facing codes only.
  const userFacing = code !== "INTERNAL_ERROR";
  const message = userFacing ? error.message || fallback : "Something went wrong on our side. Please try again.";
  if (!userFacing) console.error("[rpc] unexpected error:", error.code, error.message);
  return new ApiError(code, message);
}

/** Throw an ApiError if a Supabase query returned an error. */
export function throwIfError(error: PostgrestError | null, message = "Something went wrong on our side. Please try again."): void {
  if (error) {
    console.error("[db] query failed:", error.code, error.message);
    throw new ApiError("INTERNAL_ERROR", message);
  }
}

/** The first role a user with this profile may hold (used in guard messages). */
export function roleLabel(role: string): string {
  switch (role) {
    case "admin":
      return "admin";
    case "reviewer":
      return "reviewer";
    default:
      return "student";
  }
}
