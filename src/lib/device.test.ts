import { describe, expect, it } from 'vitest';
import { TOKEN_KEY, VOTES_KEY, createDeviceStore, newUuid, type KeyValueStore } from './device';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function fakeStorage(init: Record<string, string> = {}): KeyValueStore & { data: Record<string, string> } {
  const data = { ...init };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => void (data[k] = v) };
}

describe('newUuid', () => {
  it('fallback getRandomValues menghasilkan uuid v4 (konteks non-HTTPS)', () => {
    const c = { getRandomValues: <T extends ArrayBufferView>(a: T) => crypto.getRandomValues(a as never) as T };
    for (let i = 0; i < 50; i++) expect(newUuid(c)).toMatch(UUID_V4);
  });
  it('memakai randomUUID bila ada', () => {
    expect(newUuid()).toMatch(UUID_V4);
  });
});

describe('createDeviceStore', () => {
  it('token dibuat sekali lalu dipakai ulang (scan ulang = token sama)', () => {
    const s = fakeStorage();
    const a = createDeviceStore(s).getToken();
    const b = createDeviceStore(s).getToken();
    expect(a).toMatch(UUID_V4);
    expect(b).toBe(a);
    expect(s.data[TOKEN_KEY]).toBe(a);
  });

  it('token rusak diganti', () => {
    const s = fakeStorage({ [TOKEN_KEY]: 'bukan-uuid' });
    expect(createDeviceStore(s).getToken()).toMatch(UUID_V4);
  });

  it('cache pilihan per slug', () => {
    const s = fakeStorage();
    const d = createDeviceStore(s);
    expect(d.getVote('wm-posture-live', 0)).toBeNull();
    d.setVote('wm-posture-live', 'bungkuk', 0);
    d.setVote('wm-posture-test', 'belakang', 0);
    expect(createDeviceStore(s).getVote('wm-posture-live', 0)).toBe('bungkuk');
    expect(createDeviceStore(s).getVote('wm-posture-test', 0)).toBe('belakang');
  });

  it('isi votes rusak tidak membuat error', () => {
    const s = fakeStorage({ [VOTES_KEY]: '{rusak' });
    const d = createDeviceStore(s);
    expect(d.getVote('x', 0)).toBeNull();
    d.setVote('x', 'bungkuk', 0);
    expect(d.getVote('x', 0)).toBe('bungkuk');
  });

  it('tanpa localStorage → memori, persistent=false, tetap berfungsi', () => {
    const d = createDeviceStore(null);
    expect(d.persistent).toBe(false);
    const t = d.getToken();
    expect(d.getToken()).toBe(t);
    d.setVote('x', 'belakang', 0);
    expect(d.getVote('x', 0)).toBe('belakang');
  });

  it('BUG-002: setelah sesi di-reset (reset_count naik), cache lama diabaikan → HP bisa memilih lagi', () => {
    const s = fakeStorage();
    const d = createDeviceStore(s);
    d.setVote('wm-posture-test', 'bungkuk', 0);
    expect(d.getVote('wm-posture-test', 0)).toBe('bungkuk');
    expect(d.getVote('wm-posture-test', 1)).toBeNull();
    d.setVote('wm-posture-test', 'belakang', 1);
    expect(createDeviceStore(s).getVote('wm-posture-test', 1)).toBe('belakang');
  });

  it('BUG-002: cache format lama (string) dianggap reset_count 0', () => {
    const s = fakeStorage({ [VOTES_KEY]: JSON.stringify({ 'wm-posture-test': 'bungkuk' }) });
    const d = createDeviceStore(s);
    expect(d.getVote('wm-posture-test', 0)).toBe('bungkuk');
    expect(d.getVote('wm-posture-test', 1)).toBeNull();
  });
});
