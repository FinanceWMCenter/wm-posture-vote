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
      return { to: 'closed', label: 'Tutup voting', confirm: 'Tutup voting sekarang? Peserta tidak bisa memilih lagi.' };
    case 'closed':
      return { to: 'open', label: 'Buka lagi voting', confirm: 'Buka lagi voting? Peserta yang belum memilih bisa memilih lagi.' };
  }
}

// ---------- Tabel data (0008, AL-0025) ----------

/** Satu suara di tabel admin. Tanpa kode perangkat (server tidak pernah mengirimnya). */
export interface VoteRow {
  vote_no: number;
  created_at: string;
  option_key: string;
  label: string;
  sort_order: number;
  is_simulated: boolean;
}

export interface ActionRow {
  created_at: string;
  action: string;
  payload: Record<string, unknown> | null;
}

/** Suara terbaru dulu. limit 1..5000 (server menolak di luar itu). */
export function adminListVotes(pass: string, sessionId: string, limit = 100, offset = 0): Promise<VoteRow[]> {
  return rpc<VoteRow[]>('admin_list_votes', { p_pass: pass, p_session: sessionId, p_limit: limit, p_offset: offset });
}

export function adminListActions(pass: string, sessionId: string, limit = 30): Promise<ActionRow[]> {
  return rpc<ActionRow[]>('admin_list_actions', { p_pass: pass, p_session: sessionId, p_limit: limit });
}

/** Semua suara satu sesi (untuk CSV), diambil per halaman lalu diurutkan dari yang paling awal. */
export async function adminAllVotes(pass: string, sessionId: string, pageSize = 5000): Promise<VoteRow[]> {
  const out: VoteRow[] = [];
  for (let page = 0; page < 200; page++) {
    const rows = await adminListVotes(pass, sessionId, pageSize, page * pageSize);
    out.push(...rows);
    if (rows.length < pageSize) break;
  }
  return out.sort((a, b) => a.vote_no - b.vote_no);
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Waktu lokal perangkat admin, format yang dikenali Excel: 2026-12-18 21:05:09. */
export function localStamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** Waktu untuk tabel di layar: jam saja bila hari ini, selain itu dengan tanggal. */
export function shortTime(iso: string, now = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  return sameDay ? time : `${d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' })} ${time}`;
}

/** Sel CSV aman: dikutip bila perlu, dan teks yang diawali = + - @ diberi ' (cegah rumus Excel). */
export function csvCell(v: string | number): string {
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * CSV untuk Excel (pemisah titik koma + baris `sep=;` agar langsung terbagi kolom di Excel berbahasa
 * Indonesia maupun Inggris). Urut dari suara paling awal.
 */
export function votesToCsv(rows: VoteRow[]): string {
  const lines = ['sep=;', ['No', 'Waktu', 'Pilihan', 'Label pilihan', 'Jenis'].join(';')];
  for (const r of [...rows].sort((a, b) => a.vote_no - b.vote_no)) {
    lines.push(
      [r.vote_no, localStamp(r.created_at), r.sort_order, r.label, r.is_simulated ? 'Simulasi' : 'Asli'].map(csvCell).join(';'),
    );
  }
  return `${lines.join('\r\n')}\r\n`;
}

export function csvFileName(slug: string, now = new Date()): string {
  return `suara-${slug}-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.csv`;
}

/** Teks riwayat admin. `labels`: option_key → label. */
export function actionText(a: ActionRow, labels: Map<string, string> = new Map()): string {
  const p = a.payload ?? {};
  switch (a.action) {
    case 'set_status': {
      const st = p.status;
      if (st === 'open') return 'Voting dibuka';
      if (st === 'closed') return 'Voting ditutup';
      if (st === 'draft') return 'Status dikembalikan ke "Belum dibuka"';
      return 'Status diubah';
    }
    case 'reset': {
      const n = typeof p.deleted === 'number' ? ` (${p.deleted} suara dihapus)` : '';
      return `Reset suara ke 0${n}${p.by === 'sql-agent' ? ' · lewat sistem' : ''}`;
    }
    case 'simulate': {
      const key = typeof p.option === 'string' ? p.option : '';
      return `Simulasi +${typeof p.count === 'number' ? p.count : '?'} suara ke "${labels.get(key) ?? key}"`;
    }
    default:
      return a.action;
  }
}
