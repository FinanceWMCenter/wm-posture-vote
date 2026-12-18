import './common';
import '../styles/vote.css';
import { isConfigured, OPTION_KEY_RE } from '../lib/config';
import { createDeviceStore } from '../lib/device';
import { h, isPlaceholder } from '../lib/dom';
import { fetchSession } from '../lib/session';
import type { SessionWithOptions, VoteOption, VotePageState } from '../lib/types';
import { MSG, submitVote } from '../lib/vote';

// Halaman vote (P3). Tanpa Realtime, tanpa supabase-js (AGENTS.md).
// Flow: scan QR → tampil pilihan → "Kirim pilihan" (1 ketukan) → terima kasih. KR-06: jangan auto-submit.

const app = document.getElementById('app') as HTMLElement;
const params = new URLSearchParams(location.search);
const slug = (params.get('s') ?? '').trim();
const qrOption = (params.get('o') ?? '').trim();
const device = createDeviceStore();

let data: SessionWithOptions | null = null;
let state: VotePageState = { kind: 'loading' };
let lastAttempt: string | null = null;

function optionByKey(key: string | null): VoteOption | undefined {
  return data?.options.find((o) => o.key === key);
}
function labelOf(key: string): string {
  return optionByKey(key)?.label ?? key;
}
function slotOf(key: string): string {
  const o = optionByKey(key);
  return o && o.sort_order >= 1 && o.sort_order <= 2 ? String(o.sort_order) : '0';
}

function setState(next: VotePageState) {
  state = next;
  render();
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
  // Cache dari sebelum sesi di-reset diabaikan → HP bisa memilih lagi (AL-0016).
  const cached = device.getVote(data.session.slug, data.session.reset_count ?? 0);
  if (cached) {
    setState({ kind: 'already_voted', optionKey: cached });
    return;
  }
  if (data.session.status !== 'open') {
    setState({ kind: 'not_open', status: data.session.status });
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
}

// ---------- Tampilan ----------

function header(): HTMLElement {
  const q = data?.session.question;
  return h(
    'header',
    { class: 'vote-header' },
    h('img', { class: 'vote-logo logo-auto', src: `${import.meta.env.BASE_URL}assets/logo-wm-center-navy.png`, alt: 'WM Center' }),
    !isPlaceholder(q) ? h('p', { class: 'vote-question' }, q as string) : null,
  );
}

function choiceCard(key: string, caption: string): HTMLElement {
  return h(
    'div',
    { class: 'choice', 'data-slot': slotOf(key) },
    h('span', { class: 'choice-caption' }, caption),
    h('strong', { class: 'choice-label' }, labelOf(key)),
  );
}

function message(title: string, body: string, icon: 'ok' | 'info' | 'warn' = 'info'): HTMLElement[] {
  return [
    h('div', { class: `status-icon is-${icon}`, 'aria-hidden': 'true' }),
    h('h1', { class: 'vote-title', tabindex: '-1' }, title),
    h('p', { class: 'vote-sub' }, body),
  ];
}

function view(): (HTMLElement | null)[] {
  switch (state.kind) {
    case 'loading':
      return [h('div', { class: 'spinner', role: 'status', 'aria-label': 'Memuat' }), h('p', { class: 'vote-sub' }, 'Memuat…')];

    case 'choose': {
      const opts = data?.options ?? [];
      if (!state.optionKey) {
        return [
          h('h1', { class: 'vote-title', tabindex: '-1' }, 'Pilih salah satu'),
          h(
            'div',
            { class: 'choice-list' },
            ...opts.map((o) =>
              h(
                'button',
                { class: 'choice choice-button', type: 'button', 'data-slot': slotOf(o.key), onclick: () => setState({ kind: 'choose', optionKey: o.key }) },
                h('strong', { class: 'choice-label' }, o.label),
              ),
            ),
          ),
        ];
      }
      const chosen = state.optionKey;
      const others = opts.filter((o) => o.key !== chosen);
      return [
        h('h1', { class: 'vote-title', tabindex: '-1' }, 'Konfirmasi pilihanmu'),
        choiceCard(chosen, 'Pilihanmu'),
        h('button', { class: 'wm-btn wm-btn-primary btn-block', type: 'button', onclick: () => void send(chosen) }, 'Kirim pilihan'),
        others.length
          ? h(
              'p',
              { class: 'switch' },
              'Bukan ini? ',
              ...others.flatMap((o, i) => [
                i > 0 ? ' atau ' : '',
                h('button', { class: 'wm-btn-text', type: 'button', onclick: () => setState({ kind: 'choose', optionKey: o.key }) }, `Pilih ${o.label}`),
              ]),
            )
          : null,
      ];
    }

    case 'submitting':
      return [
        h('h1', { class: 'vote-title', tabindex: '-1' }, 'Konfirmasi pilihanmu'),
        choiceCard(state.optionKey, 'Pilihanmu'),
        h('button', { class: 'wm-btn wm-btn-primary btn-block', type: 'button', disabled: true, 'aria-busy': 'true' }, 'Mengirim…'),
      ];

    case 'recorded':
      return [
        ...message('Terima kasih!', 'Suaramu sudah tercatat. Lihat layar untuk hasilnya.', 'ok'),
        choiceCard(state.optionKey, 'Pilihanmu'),
      ];

    case 'already_voted':
      return [
        ...message('Kamu sudah memilih', 'Setiap HP hanya bisa memberi satu suara. Lihat layar untuk hasilnya.', 'ok'),
        choiceCard(state.optionKey, 'Pilihanmu'),
      ];

    case 'not_open':
      return state.status === 'draft'
        ? [
            ...message('Voting belum dibuka', 'Tunggu aba-aba dari panitia, lalu tekan Muat ulang.'),
            h('button', { class: 'wm-btn wm-btn-outline btn-block', type: 'button', onclick: () => void init() }, 'Muat ulang'),
          ]
        : message('Voting sudah ditutup', 'Terima kasih sudah ikut. Lihat layar untuk hasilnya.');

    case 'not_found':
      return message('Sesi tidak ditemukan', 'Tautan tidak lengkap atau salah. Scan ulang QR di layar acara.', 'warn');

    case 'error': {
      const retry = state.retryable
        ? h(
            'button',
            { class: 'wm-btn wm-btn-primary btn-block', type: 'button', onclick: () => void (lastAttempt && data ? send(lastAttempt) : init()) },
            'Coba lagi',
          )
        : null;
      return [...message('Belum berhasil', state.message, 'warn'), retry];
    }
  }
}

function render() {
  const card = h('section', { class: 'vote-card wm-card', 'aria-live': 'polite' }, ...view());
  app.replaceChildren(header(), card);
  // Fokus ke judul agar pembaca layar mengumumkan perubahan
  (card.querySelector('.vote-title') as HTMLElement | null)?.focus({ preventScroll: true });
}

void init();
