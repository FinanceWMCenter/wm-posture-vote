// Kode perangkat (1 HP = 1 suara) + cache pilihan. Acuan: docs/Data-model.md §4.
// Kode = uuid acak, bukan data pribadi, tidak ditautkan ke identitas apa pun.

export const TOKEN_KEY = 'wmpv.token';
export const VOTES_KEY = 'wmpv.votes';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** uuid v4. Pakai crypto.randomUUID bila ada (butuh konteks aman/HTTPS), selain itu getRandomValues. */
export function newUuid(c: Pick<Crypto, 'getRandomValues'> & { randomUUID?: () => string } = crypto): string {
  if (typeof c.randomUUID === 'function') return c.randomUUID();
  const b = c.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** localStorage bila bisa ditulis; null bila diblokir (mode privat lama / webview tertentu). */
export function safeLocalStorage(): KeyValueStore | null {
  try {
    const ls = globalThis.localStorage;
    const probe = '__wmpv_probe__';
    ls.setItem(probe, '1');
    ls.removeItem(probe);
    return ls;
  } catch {
    return null;
  }
}

function memoryStore(): KeyValueStore {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
}

export interface DeviceStore {
  /** true bila tersimpan permanen (localStorage); false = hanya selama halaman terbuka. */
  readonly persistent: boolean;
  getToken(): string;
  getVote(slug: string): string | null;
  setVote(slug: string, optionKey: string): void;
}

export function createDeviceStore(storage: KeyValueStore | null = safeLocalStorage()): DeviceStore {
  const store = storage ?? memoryStore();

  function readVotes(): Record<string, string> {
    try {
      const v: unknown = JSON.parse(store.getItem(VOTES_KEY) ?? '{}');
      return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, string>) : {};
    } catch {
      return {};
    }
  }

  return {
    persistent: storage !== null,
    getToken() {
      const existing = store.getItem(TOKEN_KEY);
      if (existing && UUID_RE.test(existing)) return existing;
      const fresh = newUuid();
      store.setItem(TOKEN_KEY, fresh);
      return fresh;
    },
    getVote(slug) {
      const v = readVotes()[slug];
      return typeof v === 'string' ? v : null;
    },
    setVote(slug, optionKey) {
      const all = readVotes();
      all[slug] = optionKey;
      store.setItem(VOTES_KEY, JSON.stringify(all));
    },
  };
}
