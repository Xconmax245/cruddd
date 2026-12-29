/**
 * Product identity used by the rating and creator-support prompts.
 * Override with NEXT_PUBLIC_APP_NAME / NEXT_PUBLIC_X_PROFILE_URL at build time.
 */

export const APP_NAME = (process.env.NEXT_PUBLIC_APP_NAME ?? "").trim() || "CRUDD";

export const X_PROFILE_URL =
  (process.env.NEXT_PUBLIC_X_PROFILE_URL ?? "").trim() || "https://x.com/iiamnyxxx";

export const CREATOR_NAME = "Ademola";
