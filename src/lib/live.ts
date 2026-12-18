// Total & status sesi secara live: Realtime (UPDATE vote_sessions) + fallback polling 2 dtk.
// Semua update digabung per frame (requestAnimationFrame) agar burst tidak memicu render berulang (KR-04).
import { fetchLiveState } from './session';
import { getClient } from './supabase';
import type { LiveSessionState, SessionStatus } from './types';

type Schedule = (cb: () => void) => void;
const rafSchedule: Schedule = (cb) => {
  requestAnimationFrame(() => cb());
};

/** Simpan nilai terakhir, terapkan paling banyak sekali per frame. */
export function createFrameCoalescer<T>(apply: (value: T) => void, schedule: Schedule = rafSchedule) {
  let latest: { v: T } | null = null;
  let scheduled = false;
  return {
    push(value: T) {
      latest = { v: value };
      if (scheduled) return;
      scheduled = true;
      schedule(() => {
        scheduled = false;
        const item = latest;
        latest = null;
        if (item) apply(item.v);
      });
    },
  };
}

export type LiveMode = 'connecting' | 'realtime' | 'polling';

export interface LiveOptions {
  pollMs?: number;
  onMode?: (mode: LiveMode) => void;
}

const STATUSES: readonly SessionStatus[] = ['draft', 'open', 'closed'];

function toState(row: unknown): LiveSessionState | null {
  const r = row as Partial<LiveSessionState> | null;
  if (!r || typeof r.total_votes !== 'number' || !STATUSES.includes(r.status as SessionStatus)) return null;
  return { status: r.status as SessionStatus, total_votes: r.total_votes };
}

export function subscribeLive(
  sessionId: string,
  onState: (state: LiveSessionState) => void,
  { pollMs = 2000, onMode }: LiveOptions = {},
): { stop(): void } {
  const out = createFrameCoalescer(onState);
  let stopped = false;
  let timer: ReturnType<typeof setInterval> | null = null;

  const poll = async () => {
    try {
      const s = await fetchLiveState(sessionId);
      if (s && !stopped) out.push(s);
    } catch {
      // diam: polling berikutnya mencoba lagi
    }
  };
  const startPolling = (announce = true) => {
    if (timer || stopped) return;
    timer = setInterval(poll, pollMs);
    void poll();
    if (announce) onMode?.('polling');
  };
  const stopPolling = () => {
    if (timer) clearInterval(timer);
    timer = null;
  };

  onMode?.('connecting');
  const client = getClient();
  const channel = client
    .channel(`live-${sessionId}`)
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'vote_sessions', filter: `id=eq.${sessionId}` },
      (payload) => {
        const s = toState(payload.new);
        if (s && !stopped) out.push(s);
      },
    )
    .subscribe((status) => {
      if (stopped) return;
      if (status === 'SUBSCRIBED') {
        stopPolling();
        void poll(); // sinkronkan perubahan yang terjadi selama menyambung
        onMode?.('realtime');
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        startPolling();
      }
    });

  // Sampai Realtime tersambung, polling yang memberi data (juga mengisi angka awal). Mode tetap 'connecting'.
  startPolling(false);

  const onVisible = () => {
    if (document.visibilityState === 'visible') void poll();
  };
  document.addEventListener('visibilitychange', onVisible);

  return {
    stop() {
      stopped = true;
      stopPolling();
      document.removeEventListener('visibilitychange', onVisible);
      void client.removeChannel(channel);
    },
  };
}
