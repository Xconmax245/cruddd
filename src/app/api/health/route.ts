/**
 * GET /api/health, unauthenticated liveness/config check. Reveals only
 * whether server env vars are present, never their values.
 */

import { json, route } from "@/backend/server/http";
import { hasServerEnv } from "@/backend/server/env";

export const dynamic = "force-dynamic";

export const GET = route(async () => {
  return json({ ok: true, service: "crudd", env_configured: hasServerEnv(), time: new Date().toISOString() });
});
