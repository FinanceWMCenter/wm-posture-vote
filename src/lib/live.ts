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
  /** Interval polling cadangan (sebelum/tanpa Realtime). */
  pollMs?: number;
  /** Poll pengaman saat Realtime aktif: memulihkan layar bila ada event yang hilang (BUG-001). */
  safetyPollMs?: number;
  /** Batas tunggu konfirmasi server setelah SUBSCRIBED sebelum dianggap gagal → mode polling. */
  readyTimeoutMs?: number;
  onMode?: (mode: LiveMode) => void;
}

/** Pesan `system` dari server Realtime: perubahan DB baru dikirim setelah postgres_changes ok. */
export function isPostgresChangesReady(payload: unknown): boolean | null {
  const p = payload as { extension?: string; status?: string } | null;
  if (!p || p.extension !== 'postgres_changes') return null;
  return p.status === 'ok';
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
  { pollMs = 2000, safetyPollMs = 15000, readyTimeoutMs = 10000, onMode }: LiveOptions = {},
): { stop(): void } {
  const out = createFrameCoalescer(onState);
  let stopped = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  let safety: ReturnType<typeof setInterval> | null = null;
  let readyTimer: ReturnType<typeof setTimeout> | null = null;

  const poll = async () => {
    try {
      const s = await fetchLiveState(sessionId);
      if (s && !stopped) out.push(s);
    } catch {
      // diam: polling berikutnya mencoba lagi
    }
  };
  const clearReadyTimer = () => {
    if (readyTimer) clearTimeout(readyTimer);
    readyTimer = null;
  };
  const stopSafety = () => {
    if (safety) clearInterval(safety);
    safety = null;
  };
  const startPolling = (announce = true) => {
    stopSafety();
    if (announce) onMode?.('polling');
    if (timer || stopped) return;
    timer = setInterval(poll, pollMs);
    void poll();
  };
  const stopPolling = () => {
    if (timer) clearInterval(timer);
    timer = null;
  };
  /** Server sudah mengirim perubahan DB: polling cepat berhenti, poll pengaman jalan. */
  const markRealtime = () => {
    clearReadyTimer();
    stopPolling();
    void poll(); // sinkronkan perubahan yang terjadi selama menyambung
    if (!safety) safety = setInterval(poll, safetyPollMs);
    onMode?.('realtime');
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
    .on('system', {}, (payload: unknown) => {
      if (stopped) return;
      const ready = isPostgresChangesReady(payload);
      if (ready === true) markRealtime();
      else if (ready === false) {
        clearReadyTimer();
        startPolling();
      }
    })
    .subscribe((status) => {
      if (stopped) return;
      if (status === 'SUBSCRIBED') {
        // BUG-001: SUBSCRIBED belum berarti perubahan DB sudah dikirim. Polling tetap jalan sampai
        // pesan system "postgres_changes ok"; tanpa konfirmasi dalam batas waktu → mode polling.
        clearReadyTimer();
        readyTimer = setTimeout(() => {
          readyTimer = null;
          if (!stopped && !safety) startPolling();
        }, readyTimeoutMs);
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        clearReadyTimer();
        startPolling();
      }
    });

  // Sampai Realtime siap, polling yang memberi data (juga mengisi angka awal). Mode tetap 'connecting'.
  startPolling(false);

  const onVisible = () => {
    if (document.visibilityState === 'visible') void poll();
  };
  document.addEventListener('visibilitychange', onVisible);

  return {
    stop() {
      stopped = true;
      stopPolling();
      stopSafety();
      clearReadyTimer();
      document.removeEventListener('visibilitychange', onVisible);
      void client.removeChannel(channel);
    },
  };
}
