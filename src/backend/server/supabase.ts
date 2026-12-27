/**
 * Supabase clients for server route handlers.
 *
 * - `getAdminClient()` uses the service role key and bypasses RLS. It is only
 *   imported by files under `src/backend/server` and `src/app/api`, never by
 *   client components. Every admin call must first pass an explicit role check.
 * - `getUserClient(accessToken)` acts as the signed-in user so RLS applies.
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getPublicEnv, getServerEnv } from "./env";

let cachedAdmin: SupabaseClient | null = null;
let cachedAdminKey = "";

export function getAdminClient(): SupabaseClient {
  const env = getServerEnv();
  const cacheKey = `${env.supabaseUrl}|${env.supabaseServiceRoleKey}`;
  if (!cachedAdmin || cachedAdminKey !== cacheKey) {
    cachedAdmin = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { "X-Client-Info": "crudd-server-admin" } },
    });
    cachedAdminKey = cacheKey;
  }
  return cachedAdmin;
}

/** A Supabase client acting as the user identified by their access token (RLS enforced). */
export function getUserClient(accessToken: string): SupabaseClient {
  const env = getPublicEnv();
  if (!env.supabaseUrl || !env.supabaseAnonKey) throw new Error("Supabase public env is not configured.");
  return createClient(env.supabaseUrl, env.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "X-Client-Info": "crudd-server-user",
      },
    },
  });
}

/**
 * The browser-side Supabase client configuration is read-only and safe to
 * expose. This helper does not create a client (session storage is owned by
 * the UI layer); it returns the connection details and auth options the UI
 * should use so both halves agree.
 */
export function getBrowserAuthConfig(): {
  url: string;
  anonKey: string;
  options: { auth: { persistSession: true; autoRefreshToken: true; flowType: "pkce" } };
} {
  const env = getPublicEnv();
  return {
    url: env.supabaseUrl,
    anonKey: env.supabaseAnonKey,
    options: { auth: { persistSession: true, autoRefreshToken: true, flowType: "pkce" } },
  };
}
