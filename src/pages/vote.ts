import './common';
import '../styles/figure.css';
import '../styles/vote.css';
import { createFigure, createFigureLoop, type FigureLoop } from '../figure/figure';
import { isConfigured, OPTION_KEY_RE } from '../lib/config';
import { createDeviceStore } from '../lib/device';
import { h, isPlaceholder } from '../lib/dom';
import { fetchLiveState, fetchSession } from '../lib/session';
import { prefersReducedMotion } from '../lib/tween';
import type { LiveSessionState, SessionWithOptions, VoteOption, VotePageState } from '../lib/types';
import { MSG, submitVote } from '../lib/vote';

// Halaman vote (AL-0019): satu QR untuk semua → HP menampilkan 2 pilihan beranimasi → pilih → "Kirim pilihan".
// HP hanya melihat JUMLAH orang yang sudah memilih (total_votes); hasil per pilihan hanya di admin.
// Tanpa Realtime & tanpa supabase-js (AGENTS.md): jumlah diperbarui dengan polling ringan.

const COUNT_POLL_MS = 10_000;

const app = document.getElementById('app') as HTMLElement;
const params = new URLSearchParams(location.search);
const slug = (params.get('s') ?? '').trim();
// Kompatibel dengan QR lama per pilihan (?o=…): pilihan itu langsung tertandai, tetap harus Kirim.
const qrOption = (params.get('o') ?? '').trim();
const device = createDeviceStore();
const nf = new Intl.NumberFormat('id-ID');

let data: SessionWithOptions | null = null;
let state: VotePageState = { kind: 'loading' };
let lastAttempt: string | null = null;
let figLoop: FigureLoop | null = null;
let pollTimer: ReturnType<typeof setTimeout> | undefined;

// Elemen tetap (tidak dibangun ulang saat state berubah)
const countNum = h('strong', { class: 'vote-count-num' }, '0');
const countEl = h('p', { class: 'vote-count', 'aria-live': 'polite', hidden: true }, countNum, ' orang sudah memilih');
const headerEl = h('header', { class: 'vote-header' });
const cardEl = h('section', { class: 'vote-card wm-card', 'aria-live': 'polite' });

function optionByKey(key: string | null): VoteOption | undefined {
  return data?.options.find((o) => o.key === key);
}
function slotOf(o: VoteOption | undefined): string {
  return o && o.sort_order >= 1 && o.sort_order <= 2 ? String(o.sort_order) : '0';
}

function setState(next: VotePageState) {
  state = next;
  render();
}

function setCount(n: number) {
  countNum.textContent = nf.format(n);
  countEl.hidden = false;
}

// ---------- Aksi ----------

async function init() {
  setState({ kind: 'loading' });
  if (!isConfigured()) {
    setState({ kind: 'error', message: 'Aplikasi belum dikonfigurasi. Hubungi panitia.', retryable: false });
    return;
  }
  try {
    data = await fetchSession(slug);
  } catch {
    setState({ kind: 'error', message: MSG.network, retryable: true });
    return;
  }
  if (!data) {
    setState({ kind: 'not_found' });
    return;
  }
  renderHeader();
  setCount(data.session.total_votes);
  schedulePoll();
  enterFromStatus(data.session.status);
}

/** State awal sesuai cache perangkat & status sesi. */
function enterFromStatus(status: LiveSessionState['status']) {
  if (!data) return;
  // Cache dari sebelum sesi di-reset diabaikan → HP bisa memilih lagi (AL-0016).
  const cached = device.getVote(data.session.slug, data.session.reset_count ?? 0);
  if (cached) {
    setState({ kind: 'already_voted', optionKey: cached });
    return;
  }
  if (status !== 'open') {
    setState({ kind: 'not_open', status });
    return;
  }
  const preset = OPTION_KEY_RE.test(qrOption) && optionByKey(qrOption) ? qrOption : null;
  setState({ kind: 'choose', optionKey: preset });
}

async function send(optionKey: string) {
  if (!data || state.kind === 'submitting') return; // cegah ketukan ganda
  lastAttempt = optionKey; // "Coba lagi" mengirim ulang pilihan yang sama (token sama → idempoten)
  setState({ kind: 'submitting', optionKey });
  const result = await submitVote(data.session.slug, optionKey, device.getToken());
  if (result.kind === 'recorded' || result.kind === 'already_voted') {
    device.setVote(data.session.slug, result.optionKey, data.session.reset_count ?? 0);
  }
  setState(result);
  if (result.kind === 'recorded') void poll(); // jumlah langsung ikut suaramu
}

// ---------- Jumlah pemilih (polling ringan, berhenti saat tab tersembunyi) ----------

function schedulePoll() {
  clearTimeout(pollTimer);
  if (document.visibilityState === 'visible') pollTimer = setTimeout(() => void poll(), COUNT_POLL_MS);
}

async function poll() {
  clearTimeout(pollTimer);
  if (!data) return;
  try {
    const live = await fetchLiveState(data.session.id);
    if (live) {
      setCount(live.total_votes);
      onStatus(live.status);
    }
  } catch {
    /* jaringan putus: coba lagi di jadwal berikutnya */
  }
  schedulePoll();
}

/** Status berubah saat halaman terbuka: buka otomatis saat voting dimulai, tutup saat ditutup. */
function onStatus(status: LiveSessionState['status']) {
  if (!data || status === data.session.status) return;
  data.session.status = status;
  const k = state.kind;
  if (k === 'not_open' || (k === 'choose' && status !== 'open')) enterFromStatus(status);
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && data) void poll();
  else clearTimeout(pollTimer);
});

// ---------- Tampilan ----------

function renderHeader() {
  const q = data?.session.question;
  const logo = h('img', { class: 'vote-logo logo-auto', src: `${import.meta.env.BASE_URL}assets/logo-wm-center-navy.png`, alt: 'WM Center' });
  if (isPlaceholder(q)) headerEl.replaceChildren(logo, countEl);
  else headerEl.replaceChildren(logo, h('h1', { class: 'vote-question' }, q as string), countEl);
}

/** Kartu pilihan berfigur. `onPick` = bisa diketuk (tombol); tanpa itu = kartu ringkas pilihanmu. */
function optionCard(o: VoteOption, opts: { onPick?: (key: string) => void; selected?: boolean; caption?: string }) {
  const slot = slotOf(o);
  const fig = createFigure(o.key, slot === '2');
  const inner = [
    h('span', { class: 'option-eyebrow' }, opts.caption ?? `Pilihan ${o.sort_order}`),
    h('span', { class: 'option-figure', 'aria-hidden': 'true' }, fig.svg),
    h('strong', { class: 'option-label' }, o.label),
  ];
  const el = opts.onPick
    ? h(
        'button',
        {
          class: `option${opts.selected ? ' is-selected' : ''}`,
          type: 'button',
          'data-slot': slot,
          'data-key': o.key,
          'aria-pressed': opts.selected ? 'true' : 'false',
          onclick: () => opts.onPick?.(o.key),
        },
        ...inner,
      )
    : h('div', { class: 'option is-summary', 'data-slot': slot, 'data-key': o.key }, ...inner);
  return { el, fig };
}

function message(title: string, body: string, icon: 'ok' | 'info' | 'warn' = 'info'): HTMLElement[] {
  return [
    h('div', { class: `status-icon is-${icon}`, 'aria-hidden': 'true' }),
    h('h2', { class: 'vote-title', tabindex: '-1' }, title),
    h('p', { class: 'vote-sub' }, body),
  ];
}

function render() {
  figLoop?.stop();
  figLoop = null;
  const figures: ReturnType<typeof createFigure>[] = [];
  const nodes: (HTMLElement | null)[] = [];
  const opts = data?.options ?? [];

  switch (state.kind) {
    case 'loading':
      nodes.push(h('div', { class: 'spinner', role: 'status', 'aria-label': 'Memuat' }), h('p', { class: 'vote-sub' }, 'Memuat…'));
      break;

    case 'choose':
    case 'submitting': {
      const busy = state.kind === 'submitting';
      const selected = state.optionKey;
      const sendBtn = h(
        'button',
        { class: 'wm-btn wm-btn-primary btn-block', type: 'button', disabled: busy || !selected, 'aria-busy': busy ? 'true' : undefined },
        busy ? 'Mengirim…' : 'Kirim pilihan',
      );
      const hint = h('p', { class: 'vote-hint' }, selected ? '' : 'Ketuk salah satu pilihan, lalu tekan Kirim pilihan.');
      const cardsEls: HTMLElement[] = [];
      // Pilih tanpa membangun ulang halaman: animasi jalan terus, fokus tidak melompat.
      const pick = (key: string) => {
        if (state.kind !== 'choose') return;
        state = { kind: 'choose', optionKey: key };
        for (const c of cardsEls) {
          const on = c.dataset.key === key;
          c.classList.toggle('is-selected', on);
          c.setAttribute('aria-pressed', on ? 'true' : 'false');
        }
        sendBtn.disabled = false;
        hint.textContent = '';
      };
      for (const o of opts) {
        const c = optionCard(o, { selected: o.key === selected, onPick: busy ? undefined : pick });
        cardsEls.push(c.el);
        figures.push(c.fig);
      }
      sendBtn.addEventListener('click', () => {
        if (state.kind === 'choose' && state.optionKey) void send(state.optionKey);
      });
      nodes.push(
        h('h2', { class: 'vote-title', tabindex: '-1' }, 'Pilih salah satu'),
        h('div', { class: `option-grid${busy ? ' is-busy' : ''}` }, ...cardsEls),
        hint,
        sendBtn,
      );
      break;
    }

    case 'recorded':
    case 'already_voted': {
      const o = optionByKey(state.optionKey);
      nodes.push(
        ...(state.kind === 'recorded'
          ? message('Terima kasih!', 'Suaramu sudah tercatat.', 'ok')
          : message('Kamu sudah memilih', 'Setiap HP hanya bisa memberi satu suara.', 'ok')),
      );
      if (o) {
        const c = optionCard(o, { caption: 'Pilihanmu' });
        figures.push(c.fig);
        nodes.push(c.el);
      }
      nodes.push(h('p', { class: 'vote-sub' }, 'Hasil akan diumumkan oleh panitia.'));
      break;
    }

    case 'not_open':
      if (state.status === 'draft') {
        nodes.push(
          ...message('Voting belum dibuka', 'Halaman ini terbuka otomatis saat voting dimulai.'),
          h('button', { class: 'wm-btn wm-btn-outline btn-block', type: 'button', onclick: () => void init() }, 'Muat ulang'),
        );
      } else {
        nodes.push(...message('Voting sudah ditutup', 'Terima kasih sudah ikut. Hasil akan diumumkan oleh panitia.'));
      }
      break;

    case 'not_found':
      nodes.push(...message('Sesi tidak ditemukan', 'Tautan tidak lengkap atau salah. Scan ulang QR dari panitia.', 'warn'));
      break;

    case 'error': {
      const retry = state.retryable
        ? h(
            'button',
            { class: 'wm-btn wm-btn-primary btn-block', type: 'button', onclick: () => void (lastAttempt && data ? send(lastAttempt) : init()) },
            'Coba lagi',
          )
        : null;
      nodes.push(...message('Belum berhasil', state.message, 'warn'), retry);
      break;
    }
  }

  cardEl.replaceChildren(...nodes.filter((n): n is HTMLElement => !!n));
  if (!headerEl.isConnected || !cardEl.isConnected) app.replaceChildren(headerEl, cardEl);
  if (figures.length) figLoop = createFigureLoop(figures, prefersReducedMotion);
  // Fokus ke judul agar pembaca layar mengumumkan perubahan
  (cardEl.querySelector('.vote-title') as HTMLElement | null)?.focus({ preventScroll: true });
}

void init();
