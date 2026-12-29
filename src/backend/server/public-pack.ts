/**
 * Server-only loader for the minimal public pack page at /p/{libraryPackId}.
 *
 * Explicit, narrow read using the service-role client because guests have no
 * session and RLS stays unchanged (BUILD_DIRECTIVE §7/§9 exception). It reads:
 *  1. library_packs  where id = <id>, hidden = false
 *  2. library_versions where id = current_version_id AND library_pack_id = <id>
 * and nothing else: never submissions (pending/rejected), private packs,
 * profiles, emails or other user data. Picture-card images are returned only
 * as short-lived signed URLs; raw storage paths stay on the server.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  buildPublicPack,
  isPublicPackId,
  publicImagePaths,
  type PublicLibraryRow,
  type PublicPackData,
  type PublicVersionRow,
} from "@/backend/core/public-pack";
import { getServerEnv } from "./env";
import { getAdminClient } from "./supabase";

type PublicPackClient = Pick<SupabaseClient, "from" | "storage">;

const SIGNED_URL_TTL_SECONDS = 60 * 10;

/**
 * Testable core: given a Supabase-compatible client, fetch and project the
 * current approved, non-hidden version of one library pack.
 */
export async function loadPublicPackWith(
  client: PublicPackClient,
  id: string,
  bucket = "images",
): Promise<PublicPackData | null> {
  if (!isPublicPackId(id)) return null;

  const { data: libRow, error: libError } = await client
    .from("library_packs")
    .select("id, current_version_id, hidden")
    .eq("id", id)
    .eq("hidden", false)
    .maybeSingle();
  if (libError) throw new Error(`Could not load public pack: ${libError.message}`);
  if (!libRow) return null;

  const library = libRow as PublicLibraryRow;
  if (library.hidden !== false || !library.current_version_id) return null;

  const { data: versionRow, error: versionError } = await client
    .from("library_versions")
    .select("id, library_pack_id, snapshot, approved_at")
    .eq("id", library.current_version_id)
    .eq("library_pack_id", library.id)
    .maybeSingle();
  if (versionError) throw new Error(`Could not load public pack: ${versionError.message}`);
  if (!versionRow) return null;

  const version = versionRow as PublicVersionRow;
  const paths = publicImagePaths(version.snapshot);
  const signedUrls: Record<string, string> = {};
  if (paths.length > 0) {
    const { data: signed } = await client.storage.from(bucket).createSignedUrls(paths, SIGNED_URL_TTL_SECONDS);
    for (const item of signed ?? []) {
      if (item?.path && item?.signedUrl) signedUrls[item.path] = item.signedUrl;
    }
  }

  return buildPublicPack(library, version, signedUrls);
}

/** Production entry point used by the /p/{id} server page and its OG image. */
export async function loadPublicPack(id: string): Promise<PublicPackData | null> {
  let bucket = "images";
  try {
    bucket = getServerEnv().imagesBucket;
  } catch {
    // Env is read again below; let the admin client throw its normal error.
  }
  return loadPublicPackWith(getAdminClient(), id, bucket);
}
