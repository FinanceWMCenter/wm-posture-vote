// Ambil sesi + opsi by slug (satu request, embed vote_options). Publik (anon).
import { SLUG_RE } from './config';
import { restGet } from './rest';
import type { LiveSessionState, SessionWithOptions, VoteOption, VoteSession } from './types';

const SESSION_COLS = 'id,slug,title,question,status,is_test,total_votes,reset_count';
const OPTION_COLS = 'id,key,label,description,sort_order';

type Row = VoteSession & { vote_options: VoteOption[] };

/** null bila slug tidak valid atau sesi tidak ada. */
export async function fetchSession(slug: string): Promise<SessionWithOptions | null> {
  if (!SLUG_RE.test(slug)) return null;
  const q =
    `select=${SESSION_COLS},vote_options(${OPTION_COLS})` +
    `&slug=eq.${encodeURIComponent(slug)}&vote_options.order=sort_order.asc&limit=1`;
  const rows = await restGet<Row[]>('vote_sessions', q);
  const row = rows[0];
  if (!row) return null;
  const { vote_options, ...session } = row;
  return { session, options: [...vote_options].sort((a, b) => a.sort_order - b.sort_order) };
}

/** Semua sesi + opsi (halaman admin). Sesi test lebih dulu. */
export async function fetchAllSessions(): Promise<SessionWithOptions[]> {
  const q =
    `select=${SESSION_COLS},vote_options(${OPTION_COLS})` +
    `&order=is_test.desc,slug.asc&vote_options.order=sort_order.asc`;
  const rows = await restGet<Row[]>('vote_sessions', q);
  return rows.map(({ vote_options, ...session }) => ({
    session,
    options: [...vote_options].sort((a, b) => a.sort_order - b.sort_order),
  }));
}

/** Status + total terkini (untuk polling layar live). */
export async function fetchLiveState(sessionId: string): Promise<LiveSessionState | null> {
  const rows = await restGet<LiveSessionState[]>(
    'vote_sessions',
    `select=status,total_votes&id=eq.${encodeURIComponent(sessionId)}&limit=1`,
  );
  return rows[0] ?? null;
}
