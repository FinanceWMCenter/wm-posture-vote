import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, isRetryableStatus } from './rest';
import { MSG, mapCastVote, mapError, submitVote } from './vote';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('mapCastVote', () => {
  it('recorded / already_voted membawa opsi', () => {
    expect(mapCastVote({ result: 'recorded', option: 'bungkuk' })).toEqual({ kind: 'recorded', optionKey: 'bungkuk' });
    expect(mapCastVote({ result: 'already_voted', option: 'belakang' })).toEqual({
      kind: 'already_voted',
      optionKey: 'belakang',
    });
  });

  it('not_open membawa status sesi', () => {
    expect(mapCastVote({ result: 'not_open', status: 'draft' })).toEqual({ kind: 'not_open', status: 'draft' });
    expect(mapCastVote({ result: 'not_open', status: 'closed' })).toEqual({ kind: 'not_open', status: 'closed' });
  });

  it('not_found dan invalid_option', () => {
    expect(mapCastVote({ result: 'not_found' })).toEqual({ kind: 'not_found' });
    expect(mapCastVote({ result: 'invalid_option' })).toEqual({
      kind: 'error',
      message: MSG.invalidOption,
      retryable: false,
    });
  });

  it('balasan tak dikenal → error yang bisa dicoba lagi', () => {
    expect(mapCastVote({ result: 'aneh' } as never)).toMatchObject({ kind: 'error', retryable: true });
  });
});

describe('mapError / isRetryableStatus', () => {
  it('jaringan putus → pesan koneksi, bisa dicoba lagi', () => {
    expect(mapError(new ApiError('network', 0, null, true))).toEqual({
      kind: 'error',
      message: MSG.network,
      retryable: true,
    });
  });

  it('5xx/429 → server sibuk', () => {
    expect(mapError(new ApiError('x', 503, null, true))).toMatchObject({ message: MSG.server, retryable: true });
    expect(isRetryableStatus(429)).toBe(true);
    expect(isRetryableStatus(500)).toBe(true);
    expect(isRetryableStatus(400)).toBe(false);
    expect(isRetryableStatus(401)).toBe(false);
  });
});

describe('submitVote (fetch distub)', () => {
  it('mengirim p_slug/p_option_key/p_token ke rpc/cast_vote', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ result: 'recorded', option: 'bungkuk' }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const state = await submitVote('wm-posture-test', 'bungkuk', '00000000-0000-4000-8000-000000000001');
    expect(state).toEqual({ kind: 'recorded', optionKey: 'bungkuk' });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/rest\/v1\/rpc\/cast_vote$/);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({
      p_slug: 'wm-posture-test',
      p_option_key: 'bungkuk',
      p_token: '00000000-0000-4000-8000-000000000001',
    });
  });

  it('fetch gagal (offline) → error jaringan, retryable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    expect(await submitVote('wm-posture-test', 'bungkuk', 't')).toEqual({
      kind: 'error',
      message: MSG.network,
      retryable: true,
    });
  });

  it('HTTP 503 → server sibuk, retryable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: 'down' }), { status: 503 })),
    );
    expect(await submitVote('wm-posture-test', 'bungkuk', 't')).toMatchObject({ message: MSG.server, retryable: true });
  });
});
