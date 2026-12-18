// RPC admin (P6). Passphrase hanya dipegang di memori halaman admin, tidak pernah disimpan atau di-log.
import { ApiError, rpc } from './rest';
import type { ResultRow, SessionStatus, VoteSession } from './types';

export type AdminErrorKind = 'unauthorized' | 'network' | 'rejected';
export interface AdminError {
  kind: AdminErrorKind;
  message: string;
}

/** Pesan server (raise exception di 0002/0006) → teks UI. */
const SERVER_MSG: [RegExp, string][] = [
  [/tidak boleh di-reset/i, 'Sesi acara yang sedang terbuka tidak bisa di-reset. Tutup voting dulu.'],
  [/simulasi hanya untuk sesi test/i, 'Simulasi hanya untuk sesi test.'],
  [/count harus/i, 'Jumlah simulasi harus 1–500.'],
  [/option not found/i, 'Pilihan tidak ditemukan.'],
  [/session not found/i, 'Sesi tidak ditemukan. Muat ulang halaman.'],
];

export function classifyAdminError(e: unknown): AdminError {
  if (e instanceof ApiError) {
    if (e.code === '28000' || /unauthorized/i.test(e.message)) {
      return { kind: 'unauthorized', message: 'Passphrase salah.' };
    }
    if (e.retryable) return { kind: 'network', message: 'Koneksi bermasalah. Coba lagi.' };
    const hit = SERVER_MSG.find(([re]) => re.test(e.message));
    return { kind: 'rejected', message: hit ? hit[1] : 'Ditolak server. Muat ulang halaman lalu coba lagi.' };
  }
  return { kind: 'network', message: 'Koneksi bermasalah. Coba lagi.' };
}

/** true = passphrase benar; false = salah (server sudah menahan 1 dtk). Error jaringan dilempar. */
export async function adminLogin(pass: string): Promise<boolean> {
  try {
    return (await rpc<boolean>('admin_login_check', { p_pass: pass })) === true;
  } catch (e) {
    if (classifyAdminError(e).kind === 'unauthorized') return false;
    throw e;
  }
}

/** Hitungan per opsi kapan saja (termasuk saat open). Hanya untuk admin. */
export function adminResults(pass: string, sessionId: string): Promise<ResultRow[]> {
  return rpc<ResultRow[]>('admin_get_results', { p_pass: pass, p_session: sessionId });
}

export function adminSetStatus(pass: string, sessionId: string, status: SessionStatus): Promise<null> {
  return rpc<null>('admin_set_status', { p_pass: pass, p_session: sessionId, p_status: status });
}

/** Hapus semua suara sesi + reset_count naik (HP bisa memilih lagi, AL-0016). */
export function adminReset(pass: string, sessionId: string): Promise<null> {
  return rpc<null>('admin_reset_session', { p_pass: pass, p_session: sessionId });
}

export function adminSimulate(pass: string, sessionId: string, optionKey: string, count: number): Promise<number> {
  return rpc<number>('admin_simulate_votes', { p_pass: pass, p_session: sessionId, p_option_key: optionKey, p_count: count });
}

// ---------- Aturan UI (sama dengan aturan server) ----------

/** Sesi acara yang sedang open tidak boleh di-reset (server juga menolak). */
export function canReset(s: Pick<VoteSession, 'is_test' | 'status'>): boolean {
  return s.is_test || s.status !== 'open';
}

/** Reset wajib konfirmasi dengan mengetik slug sesi persis. */
export function resetConfirmOk(input: string, slug: string): boolean {
  return input.trim() === slug;
}

/** Jumlah simulasi valid 1..500 (bilangan bulat), selain itu null. */
export function parseSimCount(raw: string): number | null {
  const t = raw.trim();
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= 500 ? n : null;
}

export const STATUS_LABEL: Record<SessionStatus, string> = {
  draft: 'Belum dibuka',
  open: 'Voting terbuka',
  closed: 'Voting ditutup',
};

export interface StatusAction {
  to: SessionStatus;
  label: string;
  confirm: string;
}

/** Tombol status yang tersedia per status saat ini. */
export function statusAction(status: SessionStatus): StatusAction {
  switch (status) {
    case 'draft':
      return { to: 'open', label: 'Buka voting', confirm: 'Buka voting sekarang? Peserta bisa langsung memilih.' };
    case 'open':
      return { to: 'closed', label: 'Tutup voting & tampilkan hasil', confirm: 'Tutup voting sekarang? Hasil langsung tampil di layar besar.' };
    case 'closed':
      return { to: 'open', label: 'Buka lagi voting', confirm: 'Buka lagi voting? Hasil di layar besar disembunyikan lagi.' };
  }
}
