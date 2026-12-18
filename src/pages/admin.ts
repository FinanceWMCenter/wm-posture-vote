import './common';
import '../styles/admin.css';
import {
  adminLogin,
  adminReset,
  adminResults,
  adminSetStatus,
  adminSimulate,
  canReset,
  classifyAdminError,
  parseSimCount,
  resetConfirmOk,
  STATUS_LABEL,
  statusAction,
} from '../lib/admin';
import { isConfigured } from '../lib/config';
import { renderQr, voteUrl } from '../lib/qr';
import { h } from '../lib/dom';
import { computeShares, leader } from '../lib/results';
import { fetchAllSessions, fetchLiveState } from '../lib/session';
import type { SessionStatus, SessionWithOptions } from '../lib/types';

// Halaman admin (P6). Angka per opsi HANYA di sini (admin_get_results, dijaga passphrase).
// Passphrase hanya di variabel memori: tidak di localStorage/sessionStorage/URL/log. Muat ulang = masuk lagi.

const POLL_MS = 2000;
const app = document.getElementById('app') as HTMLElement;
const BASE = import.meta.env.BASE_URL;

let pass: string | null = null;
let sessions: SessionWithOptions[] = [];
let current: SessionWithOptions | null = null;
let pollTimer: number | undefined;
let pollGen = 0;
let ui: PanelRefs | null = null;

interface PanelRefs {
  status: HTMLElement;
  total: HTMLElement;
  rows: Map<string, { row: HTMLElement; count: HTMLElement; pct: HTMLElement; bar: HTMLElement }>;
  updated: HTMLElement;
  statusBox: HTMLElement;
  resetBtn: HTMLButtonElement;
  resetInput: HTMLInputElement;
  resetNote: HTMLElement;
  flash: HTMLElement;
  tabBadges: Map<string, HTMLElement>;
}

// ---------- Login ----------

function showLogin(message?: string) {
  stopPolling();
  pass = null;
  ui = null;
  const input = h('input', {
    class: 'wm-input',
    id: 'admin-pass',
    type: 'password',
    autocomplete: 'current-password',
    required: true,
  });
  const err = h('p', { class: 'wm-error', role: 'alert' }, message ?? '');
  const btn = h('button', { class: 'wm-btn wm-btn-primary admin-login-btn', type: 'submit' }, 'Masuk');
  const form = h(
    'form',
    { class: 'wm-card admin-login', novalidate: true },
    h('img', { class: 'page-logo logo-auto', src: `${BASE}assets/logo-wm-center-navy.png`, alt: 'WM Center' }),
    h('h1', { class: 'page-title' }, 'Admin'),
    h('p', { class: 'page-sub' }, 'WM Posture Vote'),
    h('div', { class: 'admin-field' }, h('label', { class: 'wm-label', for: 'admin-pass' }, 'Passphrase admin'), input),
    err,
    btn,
  );
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const value = input.value;
    if (!value) {
      err.textContent = 'Isi passphrase dulu.';
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Memeriksa…';
    err.textContent = '';
    try {
      const ok = await adminLogin(value);
      if (!ok) {
        err.textContent = 'Passphrase salah.';
        input.select();
        return;
      }
      pass = value;
      input.value = '';
      await loadSessions();
    } catch (ex) {
      err.textContent = classifyAdminError(ex).message;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Masuk';
    }
  });
  app.className = 'admin-page is-login';
  app.replaceChildren(form);
  input.focus();
}

async function loadSessions() {
  sessions = await fetchAllSessions();
  const wanted = new URLSearchParams(location.search).get('s');
  const pick = sessions.find((s) => s.session.slug === wanted) ?? sessions[0] ?? null;
  showDashboard(pick);
}

// ---------- Dashboard ----------

function statusClass(s: SessionStatus): string {
  return s === 'open' ? 'is-good' : s === 'closed' ? 'is-critical' : '';
}

function showDashboard(pick: SessionWithOptions | null) {
  stopPolling();
  current = pick;
  confirming = false;
  if (pick) {
    const url = new URL(location.href);
    url.searchParams.set('s', pick.session.slug);
    history.replaceState(null, '', url);
  }

  const tabBadges = new Map<string, HTMLElement>();
  const tabs = h(
    'nav',
    { class: 'admin-tabs', 'aria-label': 'Pilih sesi' },
    ...sessions.map((s) => {
      const badge = h('span', { class: `wm-badge ${statusClass(s.session.status)}` }, STATUS_LABEL[s.session.status]);
      tabBadges.set(s.session.id, badge);
      return h(
        'button',
        {
          class: `admin-tab${s === pick ? ' is-active' : ''}`,
          type: 'button',
          'aria-pressed': s === pick ? 'true' : 'false',
          onclick: () => showDashboard(s),
        },
        h('span', { class: 'admin-tab-name' }, s.session.is_test ? 'Sesi TEST (uji coba)' : 'Sesi ACARA'),
        badge,
      );
    }),
  );

  const header = h(
    'header',
    { class: 'admin-header' },
    h('img', { class: 'admin-logo logo-auto', src: `${BASE}assets/logo-wm-center-navy.png`, alt: 'WM Center' }),
    h('div', { class: 'admin-header-text' }, h('strong', {}, 'Admin'), h('span', {}, 'WM Posture Vote')),
    h('button', { class: 'wm-btn wm-btn-outline', type: 'button', onclick: () => showLogin() }, 'Keluar'),
  );

  app.className = 'admin-page';
  if (!pick) {
    app.replaceChildren(header, h('p', { class: 'wm-flash is-error' }, 'Belum ada sesi di database.'));
    return;
  }
  const panel = buildPanel(pick, tabBadges);
  app.replaceChildren(header, tabs, panel);
  void poll();
}

function buildPanel(s: SessionWithOptions, tabBadges: Map<string, HTMLElement>): HTMLElement {
  const sess = s.session;
  const flash = h('div', { class: 'admin-flash', role: 'status', 'aria-live': 'polite' });

  // Hasil per opsi
  const rows = new Map<string, { row: HTMLElement; count: HTMLElement; pct: HTMLElement; bar: HTMLElement }>();
  const list = h('div', { class: 'admin-results' });
  for (const o of s.options) {
    const count = h('span', { class: 'admin-count' }, '–');
    const pct = h('span', { class: 'admin-pct' }, '');
    const bar = h('span', { class: 'admin-bar-fill' });
    const row = h(
      'div',
      { class: 'admin-row', 'data-slot': String(o.sort_order) },
      h('div', { class: 'admin-row-head' }, h('span', { class: 'admin-row-label' }, o.label), h('span', { class: 'admin-row-num' }, count, pct)),
      h('div', { class: 'admin-bar' }, bar),
    );
    rows.set(o.key, { row, count, pct, bar });
    list.append(row);
  }
  const total = h('span', { class: 'admin-total-num' }, '–');
  const status = h('span', { class: 'wm-badge' }, STATUS_LABEL[sess.status]);
  const updated = h('p', { class: 'admin-updated' }, 'Memuat…');

  const resultsCard = h(
    'section',
    { class: 'wm-card admin-card' },
    h(
      'div',
      { class: 'admin-card-head' },
      h('h2', { class: 'wm-card-title' }, 'Hasil sementara'),
      status,
    ),
    h('p', { class: 'admin-total' }, total, h('span', {}, ' suara masuk')),
    list,
    h(
      'p',
      { class: 'wm-hint' },
      'Angka per pilihan hanya tampil di halaman admin. HP peserta dan layar besar hanya menampilkan jumlah orang yang sudah memilih.',
    ),
    updated,
  );

  // Kontrol status
  const statusBox = h('div', { class: 'admin-status-box' });
  const liveUrl = `${BASE}live.html?s=${encodeURIComponent(sess.slug)}`;
  const controlCard = h(
    'section',
    { class: 'wm-card admin-card' },
    h('h2', { class: 'wm-card-title' }, 'Voting'),
    statusBox,
    h(
      'p',
      { class: 'admin-links' },
      h('a', { href: liveUrl, target: '_blank', rel: 'noopener' }, 'Buka layar besar ↗'),
    ),
  );

  // Reset
  const resetInput = h('input', {
    class: 'wm-input',
    id: 'reset-confirm',
    type: 'text',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    placeholder: sess.slug,
  });
  const resetBtn = h('button', { class: 'wm-btn wm-btn-danger', type: 'button', disabled: true }, 'Reset ke 0');
  const resetNote = h('p', { class: 'wm-hint' });
  resetInput.addEventListener('input', () => refreshResetButton());
  resetBtn.addEventListener('click', () =>
    runAction(resetBtn, 'Mereset…', async () => {
      await adminReset(pass!, sess.id);
      resetInput.value = '';
      return 'Semua suara dihapus. HP peserta bisa memilih lagi.';
    }),
  );
  const resetCard = h(
    'section',
    { class: 'wm-card admin-card' },
    h('h2', { class: 'wm-card-title' }, 'Reset suara'),
    h('p', { class: 'wm-card-subtitle' }, 'Menghapus semua suara sesi ini. Tidak bisa dibatalkan.'),
    h(
      'div',
      { class: 'admin-field' },
      h('label', { class: 'wm-label', for: 'reset-confirm' }, `Ketik ${sess.slug} untuk konfirmasi`),
      resetInput,
    ),
    resetNote,
    resetBtn,
  );

  // QR tunggal untuk peserta (AL-0019): dicetak & ditaruh di kotak/meja, atau ditampilkan di layar.
  const link = voteUrl(location.origin, BASE, sess.slug);
  const qrBox = h('div', { class: 'admin-qr', role: 'img', 'aria-label': `QR menuju ${link}` });
  // Zona sepi 120 px (±4 modul) agar QR cetak mudah dipindai.
  const qr = renderQr(qrBox, link, `${BASE}assets/icon-512.png`, 1200, 120);
  const dlBtn = h('button', { class: 'wm-btn wm-btn-primary', type: 'button' }, 'Unduh QR (PNG)');
  dlBtn.addEventListener('click', () => {
    void qr.download({ name: `qr-${sess.slug}`, extension: 'png' }).catch(() => setFlash('Gagal mengunduh QR. Coba lagi.', true));
  });
  const copyBtn = h('button', { class: 'wm-btn wm-btn-outline', type: 'button' }, 'Salin link');
  copyBtn.addEventListener('click', () => {
    navigator.clipboard
      ?.writeText(link)
      .then(() => setFlash('Link vote disalin.'))
      .catch(() => setFlash('Tidak bisa menyalin otomatis. Salin link di bawah QR secara manual.', true));
  });
  const qrCard = h(
    'section',
    { class: 'wm-card admin-card' },
    h('h2', { class: 'wm-card-title' }, 'QR untuk peserta'),
    h('p', { class: 'wm-card-subtitle' }, 'Satu QR untuk semua peserta. Peserta scan, lalu memilih 1 atau 2 di HP.'),
    qrBox,
    h('p', { class: 'admin-link' }, link),
    h('div', { class: 'admin-actions' }, dlBtn, copyBtn),
  );

  const cards: HTMLElement[] = [resultsCard, controlCard, qrCard];

  // Simulasi (sesi test saja; server juga menolak sesi lain)
  if (sess.is_test) {
    const sel = h(
      'select',
      { class: 'wm-select', id: 'sim-option' },
      ...s.options.map((o) => h('option', { value: o.key }, o.label)),
    );
    const num = h('input', { class: 'wm-input', id: 'sim-count', type: 'number', min: '1', max: '500', step: '1', value: '10', inputmode: 'numeric' });
    const simBtn = h('button', { class: 'wm-btn wm-btn-outline', type: 'button' }, 'Tambah suara simulasi');
    simBtn.addEventListener('click', () => {
      const n = parseSimCount(num.value);
      if (n === null) {
        setFlash('Jumlah simulasi harus 1–500.', true);
        return;
      }
      void runAction(simBtn, 'Menambah…', async () => {
        const added = await adminSimulate(pass!, sess.id, sel.value, n);
        return `${added} suara simulasi ditambahkan.`;
      });
    });
    cards.push(
      h(
        'section',
        { class: 'wm-card admin-card' },
        h('h2', { class: 'wm-card-title' }, 'Simulasi (sesi test)'),
        h('p', { class: 'wm-card-subtitle' }, 'Menambah suara palsu untuk uji layar besar. Hanya untuk sesi test.'),
        h(
          'div',
          { class: 'admin-sim' },
          h('div', { class: 'admin-field' }, h('label', { class: 'wm-label', for: 'sim-option' }, 'Pilihan'), sel),
          h('div', { class: 'admin-field admin-field-num' }, h('label', { class: 'wm-label', for: 'sim-count' }, 'Jumlah'), num),
        ),
        simBtn,
      ),
    );
  }
  cards.push(resetCard);

  ui = { status, total, rows, updated, statusBox, resetBtn, resetInput, resetNote, flash, tabBadges };
  renderStatus(sess.status);
  return h(
    'main',
    { class: 'admin-main' },
    h(
      'div',
      { class: 'admin-title' },
      h('h1', {}, sess.title),
      h('p', { class: 'admin-question' }, sess.question),
    ),
    flash,
    h('div', { class: 'admin-grid' }, ...cards),
  );
}

// ---------- Update bagian dinamis (tanpa membangun ulang input) ----------

let confirming = false;

function renderStatus(st: SessionStatus) {
  if (!ui || !current) return;
  current.session.status = st;
  ui.status.textContent = STATUS_LABEL[st];
  ui.status.className = `wm-badge ${statusClass(st)}`;
  const badge = ui.tabBadges.get(current.session.id);
  if (badge) {
    badge.textContent = STATUS_LABEL[st];
    badge.className = `wm-badge ${statusClass(st)}`;
  }
  if (!confirming) renderStatusBox();
  refreshResetButton();
}

function renderStatusBox() {
  if (!ui || !current) return;
  const act = statusAction(current.session.status);
  const btn = h(
    'button',
    { class: `wm-btn ${act.to === 'closed' ? 'wm-btn-orange' : 'wm-btn-primary'} admin-status-btn`, type: 'button' },
    act.label,
  );
  btn.addEventListener('click', () => {
    confirming = true;
    const yes = h('button', { class: 'wm-btn wm-btn-primary', type: 'button' }, 'Ya, lanjutkan');
    const no = h('button', { class: 'wm-btn wm-btn-outline', type: 'button' }, 'Batal');
    const sessionId = current!.session.id;
    yes.addEventListener('click', async () => {
      no.disabled = true;
      await runAction(yes, 'Menyimpan…', async () => {
        await adminSetStatus(pass!, sessionId, act.to);
        return act.to === 'closed' ? 'Voting ditutup. Peserta tidak bisa memilih lagi.' : 'Voting dibuka.';
      });
      confirming = false;
      renderStatusBox();
    });
    no.addEventListener('click', () => {
      confirming = false;
      renderStatusBox();
    });
    ui!.statusBox.replaceChildren(
      h('p', { class: 'admin-confirm' }, act.confirm),
      h('div', { class: 'admin-actions' }, yes, no),
    );
    yes.focus();
  });
  ui.statusBox.replaceChildren(btn);
}

function refreshResetButton() {
  if (!ui || !current) return;
  const allowed = canReset(current.session);
  ui.resetInput.disabled = !allowed;
  ui.resetNote.textContent = allowed ? '' : 'Sesi acara sedang terbuka. Tutup voting dulu sebelum reset.';
  if (!ui.resetBtn.dataset.busy) {
    ui.resetBtn.disabled = !allowed || !resetConfirmOk(ui.resetInput.value, current.session.slug);
  }
}

function setFlash(text: string, isError = false) {
  if (!ui) return;
  ui.flash.textContent = text;
  ui.flash.className = `admin-flash wm-flash${isError ? ' is-error' : ''}`;
}

async function runAction(btn: HTMLButtonElement, busyText: string, fn: () => Promise<string>) {
  if (!pass || btn.dataset.busy) return;
  const label = btn.textContent;
  btn.dataset.busy = '1';
  btn.disabled = true;
  btn.textContent = busyText;
  try {
    setFlash(await fn());
  } catch (e) {
    const err = classifyAdminError(e);
    if (err.kind === 'unauthorized') {
      showLogin('Passphrase tidak berlaku lagi. Masuk lagi.');
      return;
    }
    setFlash(err.message, true);
  } finally {
    delete btn.dataset.busy;
    btn.disabled = false;
    btn.textContent = label;
    refreshResetButton();
  }
  void poll();
}

// ---------- Polling angka admin ----------

function stopPolling() {
  pollGen++;
  clearTimeout(pollTimer);
  pollTimer = undefined;
}

async function poll() {
  stopPolling();
  const gen = pollGen;
  if (!pass || !current || document.hidden) return;
  const sess = current.session;
  try {
    const [rows, live] = await Promise.all([adminResults(pass, sess.id), fetchLiveState(sess.id)]);
    if (gen !== pollGen || !ui) return;
    const shares = computeShares(rows);
    const lead = leader(shares);
    let sum = 0;
    for (const sh of shares) {
      sum += sh.count;
      const r = ui.rows.get(sh.key);
      if (!r) continue;
      r.count.textContent = sh.count.toLocaleString('id-ID');
      r.pct.textContent = `${sh.pct}%`;
      r.bar.style.width = `${sh.pct}%`;
      r.row.classList.toggle('is-lead', sh.key === lead);
    }
    ui.total.textContent = sum.toLocaleString('id-ID');
    if (live && live.status !== sess.status) renderStatus(live.status);
    ui.updated.textContent = `Diperbarui otomatis · ${new Date().toLocaleTimeString('id-ID')}`;
    ui.updated.classList.remove('is-error');
  } catch (e) {
    if (gen !== pollGen || !ui) return;
    const err = classifyAdminError(e);
    if (err.kind === 'unauthorized') {
      showLogin('Passphrase tidak berlaku lagi. Masuk lagi.');
      return;
    }
    ui.updated.textContent = 'Koneksi terputus, mencoba lagi…';
    ui.updated.classList.add('is-error');
  }
  if (gen === pollGen) pollTimer = window.setTimeout(() => void poll(), POLL_MS);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopPolling();
  else if (pass && current) void poll();
});

// ---------- Mulai ----------

if (!isConfigured()) {
  app.className = 'admin-page is-login';
  app.replaceChildren(h('p', { class: 'wm-flash is-error' }, 'Aplikasi belum dikonfigurasi.'));
} else {
  showLogin();
}
