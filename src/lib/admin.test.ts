import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  actionText,
  adminAllVotes,
  adminLogin,
  canReset,
  csvCell,
  csvFileName,
  classifyAdminError,
  parseSimCount,
  resetConfirmOk,
  shortTime,
  statusAction,
  votesToCsv,
  type VoteRow,
} from './admin';
import { ApiError } from './rest';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch(status: number, body: unknown) {
  const fn = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fn);
  return fn;
}

describe('classifyAdminError', () => {
  it('28000 / unauthorized → passphrase salah', () => {
    expect(classifyAdminError(new ApiError('unauthorized', 403, '28000', false)).kind).toBe('unauthorized');
    expect(classifyAdminError(new ApiError('unauthorized', 400, null, false)).kind).toBe('unauthorized');
  });

  it('jaringan/5xx → network', () => {
    expect(classifyAdminError(new ApiError('network', 0, null, true)).kind).toBe('network');
    expect(classifyAdminError(new ApiError('x', 503, null, true)).kind).toBe('network');
    expect(classifyAdminError(new Error('?')).kind).toBe('network');
  });

  it('pesan server → teks UI Indonesia', () => {
    const e = new ApiError('sesi live yang sedang open tidak boleh di-reset; tutup dulu', 400, 'P0001', false);
    expect(classifyAdminError(e)).toEqual({
      kind: 'rejected',
      message: 'Sesi acara yang sedang terbuka tidak bisa di-reset. Tutup voting dulu.',
    });
    expect(classifyAdminError(new ApiError('simulasi hanya untuk sesi test', 400, 'P0001', false)).message).toBe(
      'Simulasi hanya untuk sesi test.',
    );
  });
});

describe('adminLogin', () => {
  it('benar → true, passphrase dikirim di body (bukan URL)', async () => {
    const fn = stubFetch(200, true);
    await expect(adminLogin('rahasia-uji')).resolves.toBe(true);
    const [url, init] = fn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/\/rest\/v1\/rpc\/admin_login_check$/);
    expect(url).not.toContain('rahasia-uji');
    expect(JSON.parse(String(init.body))).toEqual({ p_pass: 'rahasia-uji' });
  });

  it('salah → false (bukan error)', async () => {
    stubFetch(403, { code: '28000', message: 'unauthorized' });
    await expect(adminLogin('salah')).resolves.toBe(false);
  });

  it('jaringan putus → error dilempar', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    await expect(adminLogin('x')).rejects.toBeInstanceOf(ApiError);
  });
});

describe('aturan UI', () => {
  it('reset: sesi acara yang open ditolak, lainnya boleh', () => {
    expect(canReset({ is_test: false, status: 'open' })).toBe(false);
    expect(canReset({ is_test: false, status: 'closed' })).toBe(true);
    expect(canReset({ is_test: false, status: 'draft' })).toBe(true);
    expect(canReset({ is_test: true, status: 'open' })).toBe(true);
  });

  it('konfirmasi reset harus slug persis', () => {
    expect(resetConfirmOk('wm-posture-test', 'wm-posture-test')).toBe(true);
    expect(resetConfirmOk('  wm-posture-test ', 'wm-posture-test')).toBe(true);
    expect(resetConfirmOk('wm-posture', 'wm-posture-test')).toBe(false);
    expect(resetConfirmOk('', 'wm-posture-test')).toBe(false);
  });

  it('jumlah simulasi 1..500 bilangan bulat', () => {
    expect(parseSimCount('1')).toBe(1);
    expect(parseSimCount('500')).toBe(500);
    expect(parseSimCount('0')).toBeNull();
    expect(parseSimCount('501')).toBeNull();
    expect(parseSimCount('2.5')).toBeNull();
    expect(parseSimCount('-3')).toBeNull();
    expect(parseSimCount('')).toBeNull();
  });

  it('tombol status per status', () => {
    expect(statusAction('draft').to).toBe('open');
    expect(statusAction('open').to).toBe('closed');
    expect(statusAction('closed').to).toBe('open');
  });
});

describe('tabel data admin (AL-0025)', () => {
  const at = (y: number, mo: number, d: number, hh: number, mm: number, ss: number) => new Date(y, mo - 1, d, hh, mm, ss).toISOString();
  const rows: VoteRow[] = [
    { vote_no: 2, created_at: at(2026, 12, 18, 21, 5, 9), option_key: 'belakang', label: 'Saat badan condong ke belakang', sort_order: 2, is_simulated: true },
    { vote_no: 1, created_at: at(2026, 12, 18, 9, 0, 1), option_key: 'bungkuk', label: 'Saat badan membungkuk', sort_order: 1, is_simulated: false },
  ];

  it('votesToCsv: sep=;, header, urut dari paling awal, waktu lokal, CRLF', () => {
    expect(votesToCsv(rows)).toBe(
      'sep=;\r\nNo;Waktu;Pilihan;Label pilihan;Jenis\r\n' +
        '1;2026-12-18 09:00:01;1;Saat badan membungkuk;Asli\r\n' +
        '2;2026-12-18 21:05:09;2;Saat badan condong ke belakang;Simulasi\r\n',
    );
  });
  it('votesToCsv: tanpa suara → hanya header', () => {
    expect(votesToCsv([])).toBe('sep=;\r\nNo;Waktu;Pilihan;Label pilihan;Jenis\r\n');
  });
  it('csvCell: kutip ; dan ", cegah rumus Excel', () => {
    expect(csvCell('a;b')).toBe('"a;b"');
    expect(csvCell('kata "x"')).toBe('"kata ""x"""');
    expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvCell('+62')).toBe("'+62");
    expect(csvCell(-5)).toBe('-5');
  });
  it('shortTime: hari ini jam saja, hari lain dengan tanggal', () => {
    const now = new Date(2026, 11, 18, 22, 0, 0);
    expect(shortTime(at(2026, 12, 18, 21, 5, 9), now)).toBe('21:05:09');
    expect(shortTime(at(2026, 12, 17, 8, 0, 0), now)).toMatch(/^17 .+ 08:00:00$/);
    expect(shortTime('bukan-waktu', now)).toBe('');
  });
  it('csvFileName memuat slug + tanggal-jam', () => {
    expect(csvFileName('wm-posture-live', new Date(2026, 11, 18, 21, 5))).toBe('suara-wm-posture-live-20261218-2105.csv');
  });
  it('actionText: buka/tutup, reset (+jumlah, lewat sistem), simulasi dengan label', () => {
    const labels = new Map([['belakang', 'Saat badan condong ke belakang']]);
    const a = (action: string, payload: Record<string, unknown> | null) => actionText({ created_at: '', action, payload }, labels);
    expect(a('set_status', { status: 'open' })).toBe('Voting dibuka');
    expect(a('set_status', { status: 'closed' })).toBe('Voting ditutup');
    expect(a('reset', null)).toBe('Reset suara ke 0');
    expect(a('reset', { by: 'sql-agent', deleted: 22 })).toBe('Reset suara ke 0 (22 suara dihapus) · lewat sistem');
    expect(a('simulate', { option: 'belakang', count: 25 })).toBe('Simulasi +25 suara ke "Saat badan condong ke belakang"');
    expect(a('lainnya', null)).toBe('lainnya');
  });
  it('adminAllVotes: ambil per halaman sampai habis, urut dari paling awal', async () => {
    const mk = (n: number): VoteRow => ({ vote_no: n, created_at: '', option_key: 'bungkuk', label: 'x', sort_order: 1, is_simulated: false });
    const pages = [[mk(5), mk(4)], [mk(3), mk(2)], [mk(1)]];
    const fn = vi.fn(async () => new Response(JSON.stringify(pages.shift() ?? []), { status: 200 }));
    vi.stubGlobal('fetch', fn);
    const all = await adminAllVotes('p', 's', 2);
    expect(all.map((r) => r.vote_no)).toEqual([1, 2, 3, 4, 5]);
    expect(fn).toHaveBeenCalledTimes(3);
    const body = JSON.parse((fn.mock.calls[1] as unknown as [string, RequestInit])[1].body as string);
    expect(body).toMatchObject({ p_limit: 2, p_offset: 2, p_session: 's' });
  });
});
