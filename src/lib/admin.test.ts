import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  adminLogin,
  canReset,
  classifyAdminError,
  parseSimCount,
  resetConfirmOk,
  statusAction,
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
