/**
 * POST /api/auth/forgot-password
 * BUILD_DIRECTIVE §3: forgotten passwords are handled by an admin who issues a
 * one-time temporary password through a server route. There is no self-service
 * email reset and no invite codes.
 *
 * This endpoint never reveals whether the email exists; it always returns 202.
 */

import type { NextRequest } from "next/server";
import { z } from "zod";
import { emailSchema } from "@/backend/core/validation";
import { clientIp, json, readJson, route } from "@/backend/server/http";
import { enforceRateLimit, RATE_LIMITS } from "@/backend/server/rate-limit";

const schema = z.object({ email: emailSchema });

export const POST = route(async (req: NextRequest) => {
  const { email } = await readJson(req, schema, 4 * 1024);
  await enforceRateLimit(RATE_LIMITS.signUpIp, `forgot:${clientIp(req)}`);
  await enforceRateLimit(RATE_LIMITS.loginEmail, `forgot:${email}`);
  return json(
    {
      ok: true,
      message:
        "Ask a department admin to issue you a one-time temporary password. You will be asked to choose a new password when you next log in.",
    },
    { status: 202 },
  );
});
