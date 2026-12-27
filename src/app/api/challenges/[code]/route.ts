/**
 * GET   /api/challenges/[code], open a challenge: cards (answers stripped until
 *       the caller has attempted), leaderboard, and the caller's own result.
 * PATCH /api/challenges/[code], creator revokes the link ({ revoked: true }).
 */

import { z } from "zod";
import { ApiError, json, readJson, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { getUserClient } from "@/backend/server/supabase";
import { rpcError } from "@/backend/server/rpc";

export const dynamic = "force-dynamic";

interface Ctx {
  params: Promise<{ code: string }>;
}

const codeSchema = z.string().regex(/^[A-Za-z0-9_-]{12,64}$/, "Invalid challenge code.");
const revokeBodySchema = z.object({ revoked: z.literal(true) }).strict();

interface ChallengeCard {
  id: string;
  type: "text" | "picture";
  prompt?: string;
  question: string | null;
  answer: string | null;
  image_path?: string | null;
  image_url?: string | null;
}

export const GET = route<Ctx>(async (req, ctx) => {
  const auth = await requireAuth(req);
  const code = codeSchema.parse((await ctx.params).code);
  const supabase = getUserClient(auth.token);
  const { data, error } = await supabase.rpc("crudd_get_challenge", { p_code: code });
  if (error) throw rpcError(error);

  const result = data as Record<string, unknown> & { state: string; cards?: ChallengeCard[] };
  if (result.state === "not_found") throw new ApiError("NOT_FOUND", "Challenge not found.");

  if (result.state === "ready" && Array.isArray(result.cards)) {
    // Attach short-lived signed URLs for any picture cards in the frozen
    // snapshot (the bucket is private and owner-only). Strip the raw path.
    const paths = Array.from(new Set(result.cards.map((c) => c.image_path).filter((p): p is string => !!p)));
    const byPath = new Map<string, string>();
    if (paths.length > 0) {
      const { data: signed } = await supabase.storage.from("images").createSignedUrls(paths, 60 * 10);
      for (const s of signed ?? []) {
        const signedUrl = s?.signedUrl ?? null;
        const path = s?.path ?? null;
        if (signedUrl && path) byPath.set(path, signedUrl);
      }
    }
    result.cards = result.cards.map((c) => {
      const { image_path, ...rest } = c;
      return { ...rest, image_url: image_path ? byPath.get(image_path) ?? null : null };
    });
  }

  return json(result);
});

export const PATCH = route<Ctx>(async (req, ctx) => {
  const auth = await requireAuth(req);
  const code = codeSchema.parse((await ctx.params).code);
  await readJson(req, revokeBodySchema, 1024);
  const { data, error } = await getUserClient(auth.token).rpc("crudd_revoke_challenge", { p_code: code });
  if (error) throw rpcError(error);
  return json({ revoked: true, code: data.code });
});
