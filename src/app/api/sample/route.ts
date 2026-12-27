/**
 * POST /api/sample, save the owner-supplied sample pack into the caller's
 * private packs (signed in). Idempotent: calling twice returns the same pack.
 * Guests use the device copy of the sample; this route is for synced accounts.
 */

import type { NextRequest } from "next/server";
import { ApiError, json, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { getUserClient } from "@/backend/server/supabase";
import { rpcError } from "@/backend/server/rpc";

export const POST = route(async (req: NextRequest) => {
  const auth = await requireAuth(req);
  const { data, error } = await getUserClient(auth.token).rpc("crudd_create_sample_pack", { p_key: "sample" });
  if (error) {
    if (error.code === "P0002") {
      throw new ApiError("NOT_FOUND", "The sample pack is not available yet. Ask an admin to import it.");
    }
    throw rpcError(error);
  }
  return json({ pack_id: data, pack_ref: `pack:${data}` }, { status: 201 });
});
