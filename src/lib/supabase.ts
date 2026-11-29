import { createClient, type SupabaseClient } from "@supabase/supabase-js";

type RuntimeSupabase = { url?: string; anon?: string };

function readRuntime(): { url: string; anon: string } {
  const injected =
    typeof window !== "undefined"
      ? (window as Window & { __SENTINEL_SUPABASE__?: RuntimeSupabase })
          .__SENTINEL_SUPABASE__
      : undefined;
  const url = (injected?.url || (import.meta.env.VITE_SUPABASE_URL as string | undefined) || "").trim();
  const anon = (injected?.anon || (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || "").trim();
  return { url, anon };
}

const { url: cloudUrl, anon } = readRuntime();
const useLocalProxy =
  typeof window !== "undefined" &&
  (import.meta.env.DEV ||
    Boolean(
      (window as Window & { __SENTINEL_SUPABASE__?: RuntimeSupabase }).__SENTINEL_SUPABASE__
        ?.url,
    ));

/**
 * En desarrollo y en la app de Ubuntu las llamadas van a /api/supabase
 * y el proceso local las reenvía a Supabase (sin CORS).
 */
function resolveSupabaseUrl(): string {
  if (!cloudUrl) return "";
  if (useLocalProxy) return `${window.location.origin}/api/supabase`;
  return cloudUrl.replace(/\/$/, "");
}

/** true si hay URL + anon key configuradas */
export const isSupabaseConfigured = Boolean(cloudUrl && anon);

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  if (!client) {
    const url = resolveSupabaseUrl();
    if (!url) return null;
    client = createClient(url, anon, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storage: typeof localStorage !== "undefined" ? localStorage : undefined,
        flowType: "pkce",
      },
      global: {
        headers: {
          "X-Client-Info": "sentinel-hq",
        },
      },
    });
  }
  return client;
}
