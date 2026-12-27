/**
 * POST /api/sync, offline queue upload (BUILD_DIRECTIVE §10).
 *
 * The client generates ids for packs, cards, runs and attempts and queues them
 * locally; repeated syncs must create no duplicates. Two layers of idempotency:
 *  1. A sync receipt keyed by (user, sync_id): an identical retry returns the
 *     stored result without re-applying anything.
 *  2. Row-level dedupe by client-generated primary keys inside the engine.
 *
 * Attempts are never discarded: an attempt that fails a server re-grade is still
 * stored, with its strict result recomputed where trusted card content exists.
 */

import type { NextRequest } from "next/server";
import { syncRequestSchema } from "@/backend/core/validation";
import { json, readJson, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { enforceRateLimit, RATE_LIMITS } from "@/backend/server/rate-limit";
import { getAdminClient, getUserClient } from "@/backend/server/supabase";
import { throwIfError } from "@/backend/server/rpc";
import { runSync } from "@/backend/server/sync";

export const dynamic = "force-dynamic";

const MAX_SYNC_BYTES = 4 * 1024 * 1024;

export const POST = route(async (req: NextRequest) => {
  const auth = await requireAuth(req);
  await enforceRateLimit(RATE_LIMITS.sync, auth.user.id);
  const payload = await readJson(req, syncRequestSchema, MAX_SYNC_BYTES);

  // Layer 1: an already-completed batch returns its stored result unchanged.
  const { data: receipt, error: receiptError } = await getAdminClient()
    .from("sync_receipts")
    .select("result")
    .eq("user_id", auth.user.id)
    .eq("sync_id", payload.sync_id)
    .maybeSingle();
  throwIfError(receiptError);
  if (receipt?.result) {
    return json({ ...(receipt.result as Record<string, unknown>), replayed: true });
  }

  // Layer 2: apply row by row with client-generated ids.
  const result = await runSync(getUserClient(auth.token), auth.user.id, payload);
  return json(result);
});
