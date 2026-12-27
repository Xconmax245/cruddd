/**
 * Small HTTP helpers shared by every route handler: consistent JSON error
 * envelopes, request body limits, client IP extraction and no-store headers.
 */

import { NextResponse, type NextRequest } from "next/server";
import { ZodError, type ZodType, type z } from "zod";

export type ErrorCode =
  | "BAD_REQUEST"
  | "VALIDATION_ERROR"
  | "UNAUTHENTICATED"
  | "INVALID_ACCESS_CODE"
  | "PASSWORD_CHANGE_REQUIRED"
  | "FORBIDDEN"
  | "ACCOUNT_DISABLED"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "PAYLOAD_TOO_LARGE"
  | "UNSUPPORTED_MEDIA_TYPE"
  | "INTERNAL_ERROR"
  | "SERVICE_UNAVAILABLE";

const STATUS_BY_CODE: Record<ErrorCode, number> = {
  BAD_REQUEST: 400,
  VALIDATION_ERROR: 422,
  UNAUTHENTICATED: 401,
  INVALID_ACCESS_CODE: 401,
  PASSWORD_CHANGE_REQUIRED: 403,
  FORBIDDEN: 403,
  ACCOUNT_DISABLED: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  INTERNAL_ERROR: 500,
  SERVICE_UNAVAILABLE: 503,
};

export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details?: unknown;
  readonly headers?: Record<string, string>;

  constructor(code: ErrorCode, message: string, options: { details?: unknown; headers?: Record<string, string> } = {}) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = STATUS_BY_CODE[code];
    this.details = options.details;
    this.headers = options.headers;
  }
}

const NO_STORE = { "Cache-Control": "no-store" };

export function json<T>(data: T, init: { status?: number; headers?: Record<string, string> } = {}): NextResponse {
  return NextResponse.json(data, {
    status: init.status ?? 200,
    headers: { ...NO_STORE, ...(init.headers ?? {}) },
  });
}

export function errorResponse(error: ApiError): NextResponse {
  return NextResponse.json(
    { error: { code: error.code, message: error.message, ...(error.details !== undefined ? { details: error.details } : {}) } },
    { status: error.status, headers: { ...NO_STORE, ...(error.headers ?? {}) } },
  );
}

function zodDetails(err: ZodError): Array<{ path: string; message: string }> {
  return err.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }));
}

/**
 * Wrap a route handler so thrown ApiErrors and ZodErrors become consistent
 * JSON responses and unexpected errors never leak stack traces.
 */
export function route<C = unknown>(
  handler: (req: NextRequest, ctx: C) => Promise<NextResponse> | NextResponse,
): (req: NextRequest, ctx: C) => Promise<NextResponse> {
  return async (req, ctx) => {
    try {
      return await handler(req, ctx);
    } catch (err) {
      if (err instanceof ApiError) return errorResponse(err);
      if (err instanceof ZodError) {
        return errorResponse(new ApiError("VALIDATION_ERROR", "Some fields are invalid.", { details: zodDetails(err) }));
      }
      // Log server-side only; never return internal details to the client.
      console.error(`[api] ${req.method} ${new URL(req.url).pathname} failed:`, err instanceof Error ? err.message : err);
      return errorResponse(new ApiError("INTERNAL_ERROR", "Something went wrong on our side. Please try again."));
    }
  };
}

/** Read and validate a JSON body with a byte cap. */
export async function readJson<T>(req: Request, schema: ZodType<T, z.ZodTypeDef, unknown>, maxBytes = 256 * 1024): Promise<T> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new ApiError("PAYLOAD_TOO_LARGE", "The request is too large.");
  }
  const text = await req.text();
  if (new TextEncoder().encode(text).length > maxBytes) {
    throw new ApiError("PAYLOAD_TOO_LARGE", "The request is too large.");
  }
  let raw: unknown;
  try {
    raw = text.length === 0 ? {} : JSON.parse(text);
  } catch {
    throw new ApiError("BAD_REQUEST", "Request body must be valid JSON.");
  }
  try {
    return schema.parse(raw);
  } catch (err) {
    if (err instanceof ZodError) {
      throw new ApiError("VALIDATION_ERROR", "Some fields are invalid.", { details: zodDetails(err) });
    }
    throw err;
  }
}

/** Best-effort client IP from proxy headers (Vercel/Cloudflare set these). */
export function clientIp(req: Request): string {
  const headers = req.headers;
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return headers.get("cf-connecting-ip")?.trim() || headers.get("x-real-ip")?.trim() || "unknown";
}

/** Extract the bearer access token from an Authorization header. */
export function bearerToken(req: Request): string | null {
  const header = req.headers.get("authorization") ?? req.headers.get("Authorization");
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

/** Parse a positive integer query parameter with bounds. */
export function intParam(url: URL, name: string, fallback: number, min: number, max: number): number {
  const raw = url.searchParams.get(name);
  if (raw === null || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n)) return fallback;
  return Math.min(Math.max(n, min), max);
}

export function corsPreflight(): NextResponse {
  return new NextResponse(null, {
    status: 204,
    headers: { "Cache-Control": "no-store" },
  });
}
