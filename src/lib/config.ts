// Hanya dua nilai publik ini yang boleh ada di build (AGENTS.md). Key = publishable/anon key.
export const SUPABASE_URL: string = (import.meta.env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '');
export const SUPABASE_KEY: string = import.meta.env.VITE_SUPABASE_ANON_KEY ?? '';

export function isConfigured(): boolean {
  return SUPABASE_URL.startsWith('https://') && SUPABASE_KEY.length > 20;
}

/** Slug sesi yang valid (sama dengan CHECK di DB). */
export const SLUG_RE = /^[a-z0-9-]{3,40}$/;
/** Key opsi yang valid (sama dengan CHECK di DB). */
export const OPTION_KEY_RE = /^[a-z0-9_-]{2,30}$/;
