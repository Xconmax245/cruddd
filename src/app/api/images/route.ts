/**
 * POST /api/images, upload a picture for a picture card.
 *
 * Build stage (BUILD_DIRECTIVE §9): limit upload type and size. The browser
 * compresses to about 200 KB; the server re-checks the bytes (magic numbers,
 * not the file name), enforces a hard 1 MB cap, and stores the object under
 * "<owner_id>/<image_id>.<ext>" in the private "images" bucket. The returned
 * image id is then attached to a picture card.
 */

import type { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { ApiError, json, route } from "@/backend/server/http";
import { requireAuth } from "@/backend/server/auth";
import { enforceRateLimit, RATE_LIMITS } from "@/backend/server/rate-limit";
import { getAdminClient } from "@/backend/server/supabase";
import { getServerEnv } from "@/backend/server/env";
import { extensionFor, mimeFor, sniffImageKind } from "@/backend/core/images";
import { LIMITS } from "@/backend/core/types";
import { rpcError } from "@/backend/server/rpc";

const MAX_BYTES = 1024 * 1024;
const WARN_BYTES = LIMITS.imageBytes * 3;

function readDimension(bytes: Uint8Array, kind: "jpg" | "png" | "webp"): { width: number; height: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    if (kind === "png" && bytes.length >= 24) {
      return { width: view.getUint32(16), height: view.getUint32(20) };
    }
    if (kind === "jpg") {
      let offset = 2;
      while (offset + 9 < bytes.length) {
        if (bytes[offset] !== 0xff) return null;
        const marker = bytes[offset + 1];
        const length = view.getUint16(offset + 2);
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return { height: view.getUint16(offset + 5), width: view.getUint16(offset + 7) };
        }
        offset += 2 + length;
      }
      return null;
    }
    if (kind === "webp" && bytes.length >= 30) {
      const chunk = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
      if (chunk === "VP8X") {
        const w = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16));
        const h = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16));
        return { width: w, height: h };
      }
      if (chunk === "VP8 ") {
        return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
      }
      if (chunk === "VP8L") {
        const bits = view.getUint32(21, true);
        return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
      }
    }
  } catch {
    return null;
  }
  return null;
}

export const POST = route(async (req: NextRequest) => {
  const auth = await requireAuth(req);
  await enforceRateLimit(RATE_LIMITS.imageUpload, auth.user.id);

  const contentType = req.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data")) {
    throw new ApiError("UNSUPPORTED_MEDIA_TYPE", "Upload the image as multipart/form-data.");
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new ApiError("BAD_REQUEST", "Could not read the upload.");
  }
  const file = form.get("file");
  if (!(file instanceof File)) throw new ApiError("BAD_REQUEST", "Attach an image as the 'file' field.");
  if (file.size <= 0) throw new ApiError("VALIDATION_ERROR", "The file is empty.");
  if (file.size > MAX_BYTES) throw new ApiError("PAYLOAD_TOO_LARGE", "Images must be 1 MB or smaller after compression.");

  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniffImageKind(bytes);
  if (!kind) throw new ApiError("UNSUPPORTED_MEDIA_TYPE", "Only JPG, PNG or WebP images are allowed.");
  const dims = readDimension(bytes, kind);
  if (!dims || dims.width < 1 || dims.height < 1 || dims.width > 20000 || dims.height > 20000) {
    throw new ApiError("VALIDATION_ERROR", "Could not read the image dimensions.");
  }

  const env = getServerEnv();
  const admin = getAdminClient();
  const imageId = randomUUID();
  const path = `${auth.user.id}/${imageId}.${extensionFor(kind)}`;

  const { error: uploadError } = await admin.storage.from(env.imagesBucket).upload(path, bytes, {
    contentType: mimeFor(kind),
    cacheControl: "31536000",
    upsert: false,
  });
  if (uploadError) {
    console.error("[images] upload failed:", uploadError.message);
    throw new ApiError("INTERNAL_ERROR", "Could not store the image. Please try again.");
  }

  const { data, error } = await admin
    .from("images")
    .insert({ id: imageId, owner_id: auth.user.id, path, width: dims.width, height: dims.height })
    .select("id, path, width, height")
    .single();
  if (error) {
    // Roll back the stored object so no orphan is left behind.
    await admin.storage.from(env.imagesBucket).remove([path]).catch(() => undefined);
    throw rpcError(error);
  }

  return json(
    { image: data, compressed_warning: file.size > WARN_BYTES ? "Image is larger than expected; it will be served as is." : null },
    { status: 201 },
  );
});
