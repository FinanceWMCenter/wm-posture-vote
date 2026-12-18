import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Klien Realtime & polling dipalsukan: yang dites logika peralihan mode (BUG-001).
const fake = vi.hoisted(() => {
  const state = {
    handlers: {} as Record<string, (p: unknown) => void>,
    subscribeCb: null as null | ((status: string) => void),
    polls: 0,
  };
  const channel = {
    on(type: string, _filter: unknown, cb: (p: unknown) => void) {
      state.handlers[type] = cb;
      return channel;
    },
    subscribe(cb: (status: string) => void) {
      state.subscribeCb = cb;
      return channel;
    },
  };
  return { state, channel };
});
vi.mock('./supabase', () => ({ getClient: () => ({ channel: () => fake.channel, removeChannel: async () => {} }) }));
vi.mock('./session', () => ({
  fetchLiveState: async () => {
    fake.state.polls++;
    return { status: 'open', total_votes: fake.state.polls };
  },
}));

import { createFrameCoalescer, isPostgresChangesReady, subscribeLive, type LiveMode } from './live';

function manualFrames() {
  const queue: (() => void)[] = [];
  return {
    schedule: (cb: () => void) => void queue.push(cb),
    flush: () => queue.splice(0).forEach((cb) => cb()),
    pending: () => queue.length,
  };
}

describe('createFrameCoalescer', () => {
  it('burst 200 update dalam satu frame → 1 render dengan nilai terakhir', () => {
    const f = manualFrames();
    const apply = vi.fn();
    const c = createFrameCoalescer<number>(apply, f.schedule);
    for (let i = 1; i <= 200; i++) c.push(i);
    expect(f.pending()).toBe(1);
    expect(apply).not.toHaveBeenCalled();
    f.flush();
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledWith(200);
  });

  it('update setelah frame dijadwalkan ulang', () => {
    const f = manualFrames();
    const apply = vi.fn();
    const c = createFrameCoalescer<string>(apply, f.schedule);
    c.push('a');
    f.flush();
    c.push('b');
    c.push('c');
    f.flush();
    expect(apply.mock.calls.map((x) => x[0])).toEqual(['a', 'c']);
  });

  it('frame tanpa nilai baru tidak memanggil apply', () => {
    const f = manualFrames();
    const apply = vi.fn();
    createFrameCoalescer<number>(apply, f.schedule);
    f.flush();
    expect(apply).not.toHaveBeenCalled();
  });
});

describe('isPostgresChangesReady', () => {
  it('ok / error / pesan lain', () => {
    expect(isPostgresChangesReady({ extension: 'postgres_changes', status: 'ok' })).toBe(true);
    expect(isPostgresChangesReady({ extension: 'postgres_changes', status: 'error' })).toBe(false);
    expect(isPostgresChangesReady({ message: 'lain' })).toBeNull();
    expect(isPostgresChangesReady(null)).toBeNull();
  });
});

describe('subscribeLive — peralihan mode (BUG-001)', () => {
  let modes: LiveMode[];
  let live: { stop(): void };
  const SYSTEM_OK = { extension: 'postgres_changes', status: 'ok', message: 'Subscribed to PostgreSQL' };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('document', { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} });
    vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => void) => cb(0));
    fake.state.handlers = {};
    fake.state.subscribeCb = null;
    fake.state.polls = 0;
    modes = [];
    live = subscribeLive('sid', () => {}, { onMode: (m) => modes.push(m) });
  });
  afterEach(() => {
    live.stop();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const lastMode = () => modes[modes.length - 1];

  it('SUBSCRIBED saja tidak menghentikan polling dan belum "realtime"', () => {
    fake.state.subscribeCb!('SUBSCRIBED');
    const p0 = fake.state.polls;
    vi.advanceTimersByTime(6000);
    expect(fake.state.polls - p0).toBe(3); // poll tiap 2 dtk tetap jalan
    expect(lastMode()).toBe('connecting');
  });

  it('system ok → realtime: polling 2 dtk berhenti, poll pengaman tiap 15 dtk', () => {
    fake.state.subscribeCb!('SUBSCRIBED');
    fake.state.handlers.system(SYSTEM_OK);
    expect(lastMode()).toBe('realtime');
    const p0 = fake.state.polls; // termasuk 1 poll sinkronisasi
    vi.advanceTimersByTime(14000);
    expect(fake.state.polls).toBe(p0);
    vi.advanceTimersByTime(1000);
    expect(fake.state.polls).toBe(p0 + 1);
  });

  it('tanpa konfirmasi system dalam 10 dtk → mode polling', () => {
    fake.state.subscribeCb!('SUBSCRIBED');
    vi.advanceTimersByTime(9999);
    expect(lastMode()).toBe('connecting');
    vi.advanceTimersByTime(1);
    expect(lastMode()).toBe('polling');
  });

  it('system error → mode polling', () => {
    fake.state.subscribeCb!('SUBSCRIBED');
    fake.state.handlers.system({ extension: 'postgres_changes', status: 'error' });
    expect(lastMode()).toBe('polling');
  });

  it('realtime lalu CHANNEL_ERROR → polling 2 dtk, pengaman berhenti', () => {
    fake.state.subscribeCb!('SUBSCRIBED');
    fake.state.handlers.system(SYSTEM_OK);
    fake.state.subscribeCb!('CHANNEL_ERROR');
    expect(lastMode()).toBe('polling');
    const p0 = fake.state.polls;
    vi.advanceTimersByTime(30000);
    expect(fake.state.polls - p0).toBe(15);
  });

  it('event postgres_changes diteruskan ke onState', () => {
    const seen: number[] = [];
    live.stop();
    live = subscribeLive('sid', (s) => seen.push(s.total_votes));
    fake.state.handlers.postgres_changes({ new: { status: 'open', total_votes: 42 } });
    expect(seen).toContain(42);
  });
});
