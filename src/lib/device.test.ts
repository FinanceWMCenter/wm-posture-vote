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
    expect(d.getVote('wm-posture-live')).toBeNull();
    d.setVote('wm-posture-live', 'bungkuk');
    d.setVote('wm-posture-test', 'belakang');
    expect(createDeviceStore(s).getVote('wm-posture-live')).toBe('bungkuk');
    expect(createDeviceStore(s).getVote('wm-posture-test')).toBe('belakang');
  });

  it('isi votes rusak tidak membuat error', () => {
    const s = fakeStorage({ [VOTES_KEY]: '{rusak' });
    const d = createDeviceStore(s);
    expect(d.getVote('x')).toBeNull();
    d.setVote('x', 'bungkuk');
    expect(d.getVote('x')).toBe('bungkuk');
  });

  it('tanpa localStorage → memori, persistent=false, tetap berfungsi', () => {
    const d = createDeviceStore(null);
    expect(d.persistent).toBe(false);
    const t = d.getToken();
    expect(d.getToken()).toBe(t);
    d.setVote('x', 'belakang');
    expect(d.getVote('x')).toBe('belakang');
  });
});
