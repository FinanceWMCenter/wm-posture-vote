// Layar live (P4): 2 QR statis, total realtime + pulse netral, reveal hasil saat sesi ditutup.
// Acuan: PRD §7, Data-model.md §5–6. Teks dari DB selalu lewat textContent (h()).
import './common';
import '../styles/live.css';
import { createFigure, createFigureLoop, type Figure, type FigureLoop } from '../figure/figure';
import { isConfigured } from '../lib/config';
import { h, isPlaceholder } from '../lib/dom';
import { subscribeLive, type LiveMode } from '../lib/live';
import { renderQr, voteUrl } from '../lib/qr';
import { computeShares, fetchResults, leader } from '../lib/results';
import { fetchSession } from '../lib/session';
import { prefersReducedMotion, tweenNumber } from '../lib/tween';
import type { LiveSessionState, SessionStatus, SessionWithOptions, VoteOption } from '../lib/types';

const DEFAULT_SLUG = 'wm-posture-live';
const BASE = import.meta.env.BASE_URL;
const TOTAL_TWEEN_MS = 600;
const REVEAL_MS = 1200;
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
interface SideRefs {
  option: VoteOption;
  root: HTMLElement;
  pct: HTMLElement;
  count: HTMLElement;
  bar: HTMLElement;
}
interface Refs {
  sides: [SideRefs, SideRefs];
  figures: FigureLoop;
  badge: HTMLElement;
  badgeText: HTMLElement;
  headline: HTMLElement;
  totalWrap: HTMLElement;
  total: HTMLElement;
  totalLabel: HTMLElement;
  hint: HTMLElement;
  barWrap: HTMLElement;
  winner: HTMLElement;
  conn: HTMLElement;
  fsBtn: HTMLButtonElement;
}

function buildSide(
  option: VoteOption,
  slot: 1 | 2,
): { el: HTMLElement; qr: HTMLElement; pct: HTMLElement; count: HTMLElement; figure: Figure } {
  const qr = h('div', { class: 'live-qr', role: 'img', 'aria-label': `QR untuk memilih: ${option.label}` });
  const pct = h('span', { class: 'live-result-pct' }, '0%');
  const count = h('span', { class: 'live-result-count' }, '0 suara');
  const figure = createFigure(option.key, slot === 2);
  const el = h(
    'section',
    { class: 'live-side', 'data-slot': String(slot), 'data-key': option.key },
    h('p', { class: 'live-side-eyebrow' }, `Pilihan ${slot}`),
    h('h2', { class: 'live-side-label' }, option.label),
    h(
      'div',
      { class: 'live-qr-slot' },
      h('div', { class: 'live-qr-tile' }, qr),
      h('div', { class: 'live-result', 'aria-live': 'polite' }, pct, count),
    ),
    // Ilustrasi postur (P5). Figur kanan dicerminkan agar keduanya menghadap ke tengah.
    h('div', { class: 'live-figure', 'data-figure': option.key, 'aria-hidden': 'true' }, figure.svg),
  );
  return { el, qr, pct, count, figure };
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
  const totalLabel = h('span', { class: 'live-total-label' }, 'suara masuk');
  const totalWrap = h('div', { class: 'live-total-wrap' }, total, totalLabel);
  const hint = h('p', { class: 'live-hint' });
  const bar1 = h('div', { class: 'live-bar-seg', 'data-slot': '1' });
  const bar2 = h('div', { class: 'live-bar-seg', 'data-slot': '2' });
  const barWrap = h('div', { class: 'live-bar', 'aria-hidden': 'true' }, bar1, bar2);
  const winner = h('p', { class: 'live-winner', 'aria-live': 'polite' });

  const center = h(
    'section',
    { class: 'live-center' },
    h('img', { class: 'live-logo', src: `${BASE}assets/logo-wm-center-white.png`, alt: 'WM Center' }),
    h('h1', { class: 'live-title' }, session.title),
    isPlaceholder(session.question) ? null : h('p', { class: 'live-question' }, session.question),
    badge,
    headline,
    totalWrap,
    barWrap,
    winner,
    hint,
  );

  const conn = h('span', { class: 'live-conn', 'data-mode': 'connecting', role: 'status' }, 'Menyambung…');
  const fsBtn = h('button', { class: 'wm-btn wm-btn-outline', type: 'button' }, 'Layar penuh') as HTMLButtonElement;
  const ops = h('div', { class: 'live-ops' }, conn, fsBtn);
  const testFlag = session.is_test ? h('span', { class: 'wm-badge is-warning live-test-flag' }, 'SESI TEST') : null;

  app.replaceChildren(h('div', { class: 'live-grid' }, s1.el, center, s2.el), ops);
  if (testFlag) app.append(testFlag);

  // QR statis: tidak berubah sepanjang sesi (AL-0002).
  const logo = `${BASE}assets/icon-512.png`;
  renderQr(s1.qr, voteUrl(location.origin, BASE, session.slug, o1.key), logo);
  renderQr(s2.qr, voteUrl(location.origin, BASE, session.slug, o2.key), logo);

  return {
    figures: createFigureLoop([s1.figure, s2.figure], prefersReducedMotion),
    sides: [
      { option: o1, root: s1.el, pct: s1.pct, count: s1.count, bar: bar1 },
      { option: o2, root: s2.el, pct: s2.pct, count: s2.count, bar: bar2 },
    ],
    badge,
    badgeText,
    headline,
    totalWrap,
    total,
    totalLabel,
    hint,
    barWrap,
    winner,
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
let revealGen = 0;
let revealCancels: Array<() => void> = [];

const STATUS_UI: Record<SessionStatus, { badge: string; tone: string; headline: string; hint: string }> = {
  draft: { badge: 'Belum dibuka', tone: '', headline: 'Voting segera dimulai', hint: 'Siapkan HP untuk memindai QR' },
  open: { badge: 'Live', tone: 'is-good', headline: '', hint: 'Pindai QR sesuai pilihanmu, lalu tekan Kirim pilihan' },
  closed: { badge: 'Voting ditutup', tone: 'is-warning', headline: '', hint: 'Terima kasih sudah ikut memilih' },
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

/** Efek netral yang sama untuk vote mana pun: cincin + "+N" di angka total (tanpa petunjuk sisi). */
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
  const prev = status;
  status = next;
  body.dataset.status = next;
  const ui = STATUS_UI[next];
  refs.badge.className = `wm-badge live-badge ${ui.tone}`.trim();
  refs.badgeText.textContent = ui.badge;
  refs.headline.textContent = ui.headline;
  refs.headline.hidden = !ui.headline;
  refs.hint.textContent = ui.hint;
  refs.totalWrap.hidden = next === 'draft';
  refs.totalLabel.textContent = next === 'closed' ? 'total suara' : 'suara masuk';
  const showReveal = next === 'closed';
  refs.barWrap.hidden = !showReveal;
  refs.winner.hidden = !showReveal;

  if (next === 'closed' && prev !== 'closed') void reveal();
  if (next !== 'closed' && prev === 'closed') hideResults();
}

function applyState(s: LiveSessionState, initial = false) {
  // Urutan: status dulu (agar pulse hanya saat open), lalu total.
  if (s.status !== status) setStatus(s.status);
  if (s.total_votes !== targetTotal || initial) setTotal(s.total_votes, !initial);
}

// ---------- Reveal ----------
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function resetResultViews() {
  revealCancels.forEach((c) => c());
  revealCancels = [];
  body.classList.remove('is-revealed');
  for (const s of refs.sides) {
    s.root.classList.remove('is-winner', 'is-loser');
    s.bar.style.width = '0';
    s.pct.textContent = '0%';
    s.count.textContent = '0 suara';
  }
  refs.winner.textContent = '';
}

function hideResults() {
  revealGen++;
  resetResultViews();
}

async function reveal() {
  const gen = ++revealGen;
  resetResultViews();
  refs.winner.textContent = 'Menghitung hasil…';

  // get_results hanya mengisi baris bila sesi closed; ulangi bila jaringan gagal atau data belum terbaca.
  let rows = null as Awaited<ReturnType<typeof fetchResults>> | null;
  for (let attempt = 0; gen === revealGen; attempt++) {
    try {
      rows = await fetchResults(slug);
    } catch {
      rows = null;
    }
    if (gen !== revealGen) return;
    if (rows && rows.length > 0) break;
    await sleep(Math.min(1000 * 2 ** attempt, 8000));
  }
  if (gen !== revealGen || !rows) return;

  const shares = computeShares(rows);
  const win = leader(shares);
  const byKey = new Map(shares.map((s) => [s.key, s]));
  const totalCount = shares.reduce((a, s) => a + s.count, 0);

  refs.winner.textContent = '';
  body.classList.add('is-revealed');
  // Frame berikut agar transisi lebar bar berjalan dari 0.
  requestAnimationFrame(() => {
    if (gen !== revealGen) return;
    for (const side of refs.sides) {
      const sh = byKey.get(side.option.key);
      const pct = sh?.pct ?? 0;
      const count = sh?.count ?? 0;
      side.bar.style.width = `${pct}%`;
      revealCancels.push(
        tweenNumber(0, pct, REVEAL_MS, (v) => (side.pct.textContent = `${v}%`)),
        tweenNumber(0, count, REVEAL_MS, (v) => (side.count.textContent = `${nf.format(v)} suara`)),
      );
    }
    // Pemenang diumumkan dari frame yang sama dengan awal animasi, agar tidak mendahului angka.
    const t = setTimeout(finish, prefersReducedMotion() ? 0 : REVEAL_MS);
    revealCancels.push(() => clearTimeout(t));
  });

  const finish = () => {
    if (gen !== revealGen) return;
    for (const side of refs.sides) {
      // Angka akhir dipastikan tepat, walau frame terakhir tween belum jalan.
      const sh = byKey.get(side.option.key);
      side.pct.textContent = `${sh?.pct ?? 0}%`;
      side.count.textContent = `${nf.format(sh?.count ?? 0)} suara`;
      if (win !== null) side.root.classList.add(side.option.key === win ? 'is-winner' : 'is-loser');
    }
    if (totalCount === 0) refs.winner.textContent = 'Belum ada suara';
    else if (win === null) refs.winner.textContent = 'Seri';
    else
      refs.winner.replaceChildren(
        h('span', { class: 'live-winner-eyebrow' }, 'Pilihan terbanyak'),
        h('span', {}, byKey.get(win)?.label ?? ''),
      );
    body.dataset.winner = win ?? '';
    // Ilustrasi: pemenang terus memperagakan posenya, yang kalah berdiri tegak. Seri/nol → keduanya bergerak.
    if (win !== null) {
      refs.figures.setModes(Object.fromEntries(refs.sides.map((sd) => [sd.option.key, sd.option.key === win ? 'loop' : 'neutral'])));
    }
  };
  revealCancels.push(() => {
    delete body.dataset.winner;
    refs.figures.setModes({});
  });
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
