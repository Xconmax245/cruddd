/**
 * Access-code format helpers shared by the server, validation and tests.
 *
 * Owner-requested sign-in / sign-up method (see DECISIONS.md): admins issue
 * single-account codes from the admin dashboard. Codes use an unambiguous
 * alphabet (no 0/O, 1/I/l) and are compared after stripping spaces/dashes and
 * upper-casing, so students can type them however is convenient.
 */

export const ACCESS_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const ACCESS_CODE_LENGTH = 8;
export const ACCESS_CODE_MIN_LENGTH = 8;
export const ACCESS_CODE_MAX_LENGTH = 32;

/** Upper-case and drop formatting characters (spaces, dashes). */
export function normalizeAccessCode(input: string): string {
  if (typeof input !== "string") return "";
  return input
    .normalize("NFKC")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

/** Display form for generated codes: XXXX-XXXX. */
export function formatAccessCode(input: string): string {
  const code = normalizeAccessCode(input);
  if (code.length === ACCESS_CODE_LENGTH) return `${code.slice(0, 4)}-${code.slice(4)}`;
  return code;
}

/** Loose format check; an unknown code is rejected by the server lookup. */
export function isValidAccessCodeFormat(input: string): boolean {
  const code = normalizeAccessCode(input);
  return code.length >= ACCESS_CODE_MIN_LENGTH && code.length <= ACCESS_CODE_MAX_LENGTH && /^[A-Z0-9]+$/.test(code);
}

export type AccessCodeState = "active" | "expired" | "revoked";

/** Expired/revoked state for a code row. Revoked wins over expired. */
export function accessCodeState(
  row: { revoked_at: string | null; expires_at: string | null },
  now: number = Date.now(),
): AccessCodeState {
  if (row.revoked_at) return "revoked";
  if (row.expires_at) {
    const expiresAt = new Date(row.expires_at).getTime();
    if (Number.isFinite(expiresAt) && expiresAt <= now) return "expired";
  }
  return "active";
}
