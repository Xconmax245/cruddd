/**
 * Environment access. Public values may be read in the browser; the service
 * role key must only ever be read in server route handlers (BUILD_DIRECTIVE §2).
 */

export interface PublicEnv {
  supabaseUrl: string;
  supabaseAnonKey: string;
}

export interface ServerEnv extends PublicEnv {
  supabaseServiceRoleKey: string;
  imagesBucket: string;
  siteUrl: string;
}

function read(name: string): string {
  const value = process.env[name];
  return typeof value === "string" ? value.trim() : "";
}

export function getPublicEnv(): PublicEnv {
  return {
    supabaseUrl: read("NEXT_PUBLIC_SUPABASE_URL"),
    supabaseAnonKey: read("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
  };
}

export class EnvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EnvError";
  }
}

/** Read server-only configuration; throws a clear error when misconfigured. */
export function getServerEnv(): ServerEnv {
  const pub = getPublicEnv();
  const supabaseServiceRoleKey = read("SUPABASE_SERVICE_ROLE_KEY");
  if (!pub.supabaseUrl) throw new EnvError("NEXT_PUBLIC_SUPABASE_URL is not set.");
  if (!pub.supabaseAnonKey) throw new EnvError("NEXT_PUBLIC_SUPABASE_ANON_KEY is not set.");
  if (!supabaseServiceRoleKey) throw new EnvError("SUPABASE_SERVICE_ROLE_KEY is not set on the server.");
  return {
    ...pub,
    supabaseServiceRoleKey,
    imagesBucket: read("SUPABASE_IMAGES_BUCKET") || "images",
    siteUrl: read("CRUDD_SITE_URL") || read("NEXT_PUBLIC_SITE_URL") || "http://localhost:3000",
  };
}

export function hasServerEnv(): boolean {
  try {
    getServerEnv();
    return true;
  } catch {
    return false;
  }
}
