// Klien supabase-js HANYA untuk layar live (Realtime). Halaman vote/admin memakai rest.ts (lebih ringan).
// Tanpa login: sesi auth tidak disimpan, tidak di-refresh.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_KEY, SUPABASE_URL } from './config';

let client: SupabaseClient | null = null;

export function getClient(): SupabaseClient {
  client ??= createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return client;
}
