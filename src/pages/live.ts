// Layar besar (AL-0019): pertanyaan + 2 pilihan beranimasi + JUMLAH orang yang sudah memilih (realtime).
// Tanpa QR dan tanpa hasil per pilihan (juga setelah ditutup): hasil hanya di halaman admin.
// Acuan: PRD §7, Data-model.md §6. Teks dari DB selalu lewat textContent (h()).
import './common';
import '../styles/figure.css';
import '../styles/live.css';
import { createFigure, createFigureLoop, type Figure, type FigureLoop } from '../figure/figure';
import { isConfigured } from '../lib/config';
import { h, isPlaceholder } from '../lib/dom';
import { subscribeLive, type LiveMode } from '../lib/live';
import { fetchSession } from '../lib/session';
import { prefersReducedMotion, tweenNumber } from '../lib/tween';
import type { LiveSessionState, SessionStatus, SessionWithOptions, VoteOption } from '../lib/types';

const DEFAULT_SLUG = 'wm-posture-live';
const BASE = import.meta.env.BASE_URL;
const TOTAL_TWEEN_MS = 600;
const IDLE_MS = 3000;
const RETRY_MS = 5000;

const app = document.getElementById('app') as HTMLElement;
const body = document.body;
const nf = new Intl.NumberFormat('id-ID');
const slug = new URLSearchParams(location.search).get('s') || DEFAULT_SLUG;

// ---------- Pesan penuh layar (error / tidak ditemukan) ----------
function showMessage(...lines: string[]) {
  app.replaceChildren(
    h(
      'div',
      { class: 'live-message' },
      h('img', { class: 'live-logo', src: `${BASE}assets/logo-wm-center-white.png`, alt: 'WM Center' }),
      ...lines.map((t) => h('p', {}, t)),
    ),
  );
}

// ---------- Tata letak ----------
interface Refs {
  figures: FigureLoop;
  badge: HTMLElement;
  badgeText: HTMLElement;
  headline: HTMLElement;
  totalWrap: HTMLElement;
  total: HTMLElement;
  hint: HTMLElement;
  conn: HTMLElement;
  fsBtn: HTMLButtonElement;
}

function buildSide(option: VoteOption, slot: 1 | 2): { el: HTMLElement; figure: Figure } {
  // Figur kanan dicerminkan agar keduanya menghadap ke tengah.
  const figure = createFigure(option.key, slot === 2);
  const el = h(
    'section',
    { class: 'live-side', 'data-slot': String(slot), 'data-key': option.key },
    h('p', { class: 'live-side-eyebrow' }, `Pilihan ${slot}`),
    h('h2', { class: 'live-side-label' }, option.label),
    h('div', { class: 'live-figure', 'data-figure': option.key, 'aria-hidden': 'true' }, figure.svg),
  );
  return { el, figure };
}

function buildLayout(data: SessionWithOptions): Refs {
  const { session, options } = data;
  const [o1, o2] = options;
  const s1 = buildSide(o1, 1);
  const s2 = buildSide(o2, 2);

  const badgeText = h('span', {});
  const badge = h('span', { class: 'wm-badge live-badge' }, h('span', { class: 'live-badge-dot', 'aria-hidden': 'true' }), badgeText);
  const headline = h('p', { class: 'live-headline' });
  const total = h('span', { class: 'live-total', 'aria-live': 'polite' }, '0');
  const totalWrap = h('div', { class: 'live-total-wrap' }, total, h('span', { class: 'live-total-label' }, 'orang sudah memilih'));
  const hint = h('p', { class: 'live-hint' });

  const center = h(
    'section',
    { class: 'live-center' },
    h('img', { class: 'live-logo', src: `${BASE}assets/logo-wm-center-white.png`, alt: 'WM Center' }),
    h('h1', { class: 'live-title' }, session.title),
    isPlaceholder(session.question) ? null : h('p', { class: 'live-question' }, session.question),
    badge,
    headline,
    totalWrap,
    hint,
  );

  const conn = h('span', { class: 'live-conn', 'data-mode': 'connecting', role: 'status' }, 'Menyambung…');
  const fsBtn = h('button', { class: 'wm-btn wm-btn-outline', type: 'button' }, 'Layar penuh') as HTMLButtonElement;
  const ops = h('div', { class: 'live-ops' }, conn, fsBtn);
  const testFlag = session.is_test ? h('span', { class: 'wm-badge is-warning live-test-flag' }, 'SESI TEST') : null;

  app.replaceChildren(h('div', { class: 'live-grid' }, s1.el, center, s2.el), ops);
  if (testFlag) app.append(testFlag);

  return {
    // Kedua figur selalu memperagakan posenya (tidak ada pemenang di layar).
    figures: createFigureLoop([s1.figure, s2.figure], prefersReducedMotion),
    badge,
    badgeText,
    headline,
    totalWrap,
    total,
    hint,
    conn,
    fsBtn,
  };
}

// ---------- Status & total ----------
let refs: Refs;
let status: SessionStatus | null = null;
let shownTotal = 0;
let targetTotal = 0;
let cancelTotal: () => void = () => {};

const STATUS_UI: Record<SessionStatus, { badge: string; tone: string; headline: string; hint: string }> = {
  draft: { badge: 'Belum dibuka', tone: '', headline: 'Voting segera dimulai', hint: 'Siapkan HP-mu untuk memilih' },
  open: { badge: 'Live', tone: 'is-good', headline: '', hint: 'Scan QR, lalu pilih 1 atau 2 di HP-mu' },
  closed: { badge: 'Voting ditutup', tone: 'is-warning', headline: 'Terima kasih!', hint: 'Hasil akan diumumkan oleh panitia' },
};

function setTotal(next: number, animate: boolean) {
  const prev = targetTotal;
  targetTotal = next;
  cancelTotal();
  if (!animate) {
    shownTotal = next;
    refs.total.textContent = nf.format(next);
    return;
  }
  cancelTotal = tweenNumber(shownTotal, next, TOTAL_TWEEN_MS, (v) => {
    shownTotal = v;
    refs.total.textContent = nf.format(v);
  });
  if (status === 'open' && next > prev) pulse(next - prev);
}

/** Efek netral yang sama untuk vote mana pun: cincin + "+N" di angka total (tanpa petunjuk pilihan). */
function pulse(delta: number) {
  const el = refs.total;
  el.classList.remove('is-pulse');
  void el.offsetWidth; // ulang animasi
  el.classList.add('is-pulse');
  if (prefersReducedMotion()) return;
  const bump = h('span', { class: 'live-bump', 'aria-hidden': 'true' }, `+${nf.format(delta)}`);
  bump.addEventListener('animationend', () => bump.remove());
  refs.totalWrap.append(bump);
}

function setStatus(next: SessionStatus) {
  status = next;
  body.dataset.status = next;
  const ui = STATUS_UI[next];
  refs.badge.className = `wm-badge live-badge ${ui.tone}`.trim();
  refs.badgeText.textContent = ui.badge;
  refs.headline.textContent = ui.headline;
  refs.headline.hidden = !ui.headline;
  refs.hint.textContent = ui.hint;
  refs.totalWrap.hidden = next === 'draft';
}

function applyState(s: LiveSessionState, initial = false) {
  // Urutan: status dulu (agar pulse hanya saat open), lalu total.
  if (s.status !== status) setStatus(s.status);
  if (s.total_votes !== targetTotal || initial) setTotal(s.total_votes, !initial);
}

// ---------- Operator: koneksi, layar penuh, kursor ----------
const MODE_TEXT: Record<LiveMode, string> = {
  connecting: 'Menyambung…',
  realtime: 'Tersambung (realtime)',
  polling: 'Mode cadangan: cek tiap 2 dtk',
};

function setMode(mode: LiveMode) {
  refs.conn.dataset.mode = mode;
  refs.conn.textContent = MODE_TEXT[mode];
}

function setupOperator() {
  const syncFsLabel = () => {
    refs.fsBtn.textContent = document.fullscreenElement ? 'Keluar layar penuh' : 'Layar penuh';
  };
  const toggleFs = () => {
    if (document.fullscreenElement) void document.exitFullscreen?.();
    else void document.documentElement.requestFullscreen?.().catch(() => {});
  };
  refs.fsBtn.hidden = !document.fullscreenEnabled;
  refs.fsBtn.addEventListener('click', toggleFs);
  document.addEventListener('fullscreenchange', syncFsLabel);
  document.addEventListener('keydown', (e) => {
    if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey) toggleFs();
  });

  // Kursor & tombol operator hilang setelah 3 dtk diam.
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  const wake = () => {
    body.classList.remove('is-idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => body.classList.add('is-idle'), IDLE_MS);
  };
  ['mousemove', 'mousedown', 'keydown', 'touchstart'].forEach((ev) => document.addEventListener(ev, wake, { passive: true }));
  wake();

  // Cegah layar laptop/proyektor tidur (bila browser mendukung).
  // Kunci dilepas otomatis saat tab tersembunyi; minta lagi saat terlihat.
  const wl = (navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<unknown> } }).wakeLock;
  const requestLock = () => {
    if (wl && document.visibilityState === 'visible') wl.request('screen').catch(() => {});
  };
  document.addEventListener('visibilitychange', requestLock);
  requestLock();
}

// ---------- Mulai ----------
async function init(): Promise<void> {
  if (!isConfigured()) {
    showMessage('Konfigurasi Supabase belum diisi.', 'Isi VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY lalu build ulang.');
    return;
  }
  let data: SessionWithOptions | null;
  try {
    data = await fetchSession(slug);
  } catch {
    showMessage('Gagal memuat sesi.', `Mencoba lagi dalam ${RETRY_MS / 1000} detik…`);
    setTimeout(() => void init(), RETRY_MS);
    return;
  }
  if (!data) {
    showMessage(`Sesi "${slug}" tidak ditemukan.`, 'Periksa parameter ?s= di alamat halaman.');
    return;
  }
  if (data.options.length !== 2) {
    showMessage('Sesi ini harus punya tepat 2 pilihan.', `Saat ini: ${data.options.length} pilihan.`);
    return;
  }

  document.title = `${data.session.title} · Layar live`;
  refs = buildLayout(data);
  setupOperator();
  applyState({ status: data.session.status, total_votes: data.session.total_votes }, true);
  subscribeLive(data.session.id, (s) => applyState(s), { onMode: setMode });
}

void init();
