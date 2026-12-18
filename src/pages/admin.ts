import './common';
import '../styles/admin.css';
import {
  actionText,
  adminAllVotes,
  adminListActions,
  adminListVotes,
  adminLogin,
  adminReset,
  adminResults,
  adminSetStatus,
  adminSimulate,
  canReset,
  classifyAdminError,
  csvFileName,
  parseSimCount,
  resetConfirmOk,
  shortTime,
  STATUS_LABEL,
  statusAction,
  votesToCsv,
  type VoteRow,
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
/** Baris tabel data di layar (CSV tetap berisi semua suara). */
const TABLE_ROWS = 100;
const HISTORY_ROWS = 30;
const app = document.getElementById('app') as HTMLElement;
const BASE = import.meta.env.BASE_URL;

let pass: string | null = null;
let sessions: SessionWithOptions[] = [];
let current: SessionWithOptions | null = null;
let pollTimer: number | undefined;
let pollGen = 0;
let ui: PanelRefs | null = null;
// Tabel data (AL-0025): dimuat ulang saat jumlah suara berubah.
let dataTotal = -1;
let dataLoading = false;
let dataQueued = false;
let historyLoading = false;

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
  dataBody: HTMLElement;
  dataInfo: HTMLElement;
  historyBody: HTMLElement;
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
  dataTotal = -1;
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
  void loadHistory();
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

  // Tabel data suara (AL-0025): 100 terbaru di layar, CSV berisi semua. Tanpa kode perangkat.
  const th = (t: string) => h('th', { scope: 'col' }, t);
  const dataBody = h('tbody', {});
  const dataInfo = h('span', { class: 'admin-data-info' }, 'Memuat…');
  const csvBtn = h('button', { class: 'wm-btn wm-btn-primary', type: 'button' }, 'Unduh CSV (Excel)');
  csvBtn.addEventListener('click', () => void downloadCsv(csvBtn, sess.slug, sess.id));
  const reloadBtn = h('button', { class: 'wm-btn wm-btn-outline', type: 'button' }, 'Muat ulang tabel');
  reloadBtn.addEventListener('click', () => {
    void loadVotes();
    void loadHistory();
  });
  const dataCard = h(
    'section',
    { class: 'wm-card admin-card admin-wide admin-data' },
    h('div', { class: 'admin-card-head' }, h('h2', { class: 'wm-card-title' }, 'Data suara'), dataInfo),
    h(
      'div',
      { class: 'admin-table-wrap' },
      h('table', { class: 'admin-table' }, h('thead', {}, h('tr', {}, th('No'), th('Waktu'), th('Pilihan'), th('Jenis'))), dataBody),
    ),
    h('div', { class: 'admin-actions' }, csvBtn, reloadBtn),
    h(
      'p',
      { class: 'wm-hint' },
      `Tabel menampilkan ${TABLE_ROWS} suara terbaru dan diperbarui otomatis. CSV berisi semua suara sesi ini dan bisa dibuka di Excel. Tidak ada data pribadi atau kode perangkat.`,
    ),
  );

  // Riwayat aksi admin (AL-0025)
  const historyBody = h('tbody', {});
  const historyCard = h(
    'section',
    { class: 'wm-card admin-card admin-wide admin-history' },
    h('h2', { class: 'wm-card-title' }, 'Riwayat admin'),
    h(
      'div',
      { class: 'admin-table-wrap admin-table-short' },
      h('table', { class: 'admin-table' }, h('thead', {}, h('tr', {}, th('Waktu'), th('Aksi'))), historyBody),
    ),
    h('p', { class: 'wm-hint' }, `${HISTORY_ROWS} aksi terakhir di sesi ini: buka/tutup voting, reset, simulasi.`),
  );

  const cards: HTMLElement[] = [resultsCard, controlCard, dataCard, qrCard];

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
  cards.push(resetCard, historyCard);

  ui = { status, total, rows, updated, statusBox, resetBtn, resetInput, resetNote, flash, tabBadges, dataBody, dataInfo, historyBody };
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
  void loadHistory();
}

// ---------- Tabel data & riwayat (AL-0025) ----------

function renderVotes(rows: VoteRow[]) {
  if (!ui) return;
  const now = new Date();
  const total = rows[0]?.vote_no ?? 0;
  ui.dataBody.replaceChildren(
    ...(rows.length
      ? rows.map((r) =>
          h(
            'tr',
            { 'data-slot': String(r.sort_order) },
            h('td', { class: 'num' }, String(r.vote_no)),
            h('td', { class: 'num' }, shortTime(r.created_at, now)),
            h('td', {}, h('span', { class: 'admin-dot', 'aria-hidden': 'true' }), `Pilihan ${r.sort_order}`, h('span', { class: 'admin-opt-label' }, ` · ${r.label}`)),
            h('td', {}, r.is_simulated ? 'Simulasi' : 'Asli'),
          ),
        )
      : [h('tr', {}, h('td', { class: 'admin-empty', colspan: '4' }, 'Belum ada suara.'))]),
  );
  const n = total.toLocaleString('id-ID');
  ui.dataInfo.textContent = total > rows.length ? `${n} suara · ${rows.length} terbaru` : `${n} suara`;
}

async function loadVotes() {
  if (!pass || !current || !ui) return;
  if (dataLoading) {
    dataQueued = true;
    return;
  }
  dataLoading = true;
  const ref = ui;
  try {
    const rows = await adminListVotes(pass, current.session.id, TABLE_ROWS, 0);
    if (ui !== ref) return;
    dataTotal = rows[0]?.vote_no ?? 0;
    renderVotes(rows);
  } catch (e) {
    if (ui !== ref) return;
    const err = classifyAdminError(e);
    if (err.kind === 'unauthorized') {
      showLogin('Passphrase tidak berlaku lagi. Masuk lagi.');
      return;
    }
    dataTotal = -1; // polling berikutnya mencoba lagi
    ref.dataInfo.textContent = 'Gagal memuat tabel, mencoba lagi…';
  } finally {
    dataLoading = false;
    if (dataQueued) {
      dataQueued = false;
      void loadVotes();
    }
  }
}

async function loadHistory() {
  if (!pass || !current || !ui || historyLoading) return;
  historyLoading = true;
  const ref = ui;
  const labels = new Map(current.options.map((o) => [o.key, o.label]));
  try {
    const rows = await adminListActions(pass, current.session.id, HISTORY_ROWS);
    if (ui !== ref) return;
    const now = new Date();
    ref.historyBody.replaceChildren(
      ...(rows.length
        ? rows.map((a) => h('tr', {}, h('td', { class: 'num' }, shortTime(a.created_at, now)), h('td', {}, actionText(a, labels))))
        : [h('tr', {}, h('td', { class: 'admin-empty', colspan: '2' }, 'Belum ada aksi.'))]),
    );
  } catch (e) {
    if (ui !== ref) return;
    if (classifyAdminError(e).kind === 'unauthorized') showLogin('Passphrase tidak berlaku lagi. Masuk lagi.');
  } finally {
    historyLoading = false;
  }
}

async function downloadCsv(btn: HTMLButtonElement, slug: string, sessionId: string) {
  if (!pass || btn.dataset.busy) return;
  const label = btn.textContent;
  btn.dataset.busy = '1';
  btn.disabled = true;
  btn.textContent = 'Menyiapkan…';
  try {
    const rows = await adminAllVotes(pass, sessionId);
    const url = URL.createObjectURL(new Blob([votesToCsv(rows)], { type: 'text/csv;charset=utf-8' }));
    const a = h('a', { href: url, download: csvFileName(slug) });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setFlash(`CSV diunduh: ${rows.length.toLocaleString('id-ID')} suara.`);
  } catch (e) {
    const err = classifyAdminError(e);
    if (err.kind === 'unauthorized') {
      showLogin('Passphrase tidak berlaku lagi. Masuk lagi.');
      return;
    }
    setFlash(`Gagal mengunduh CSV. ${err.message}`, true);
  } finally {
    delete btn.dataset.busy;
    btn.disabled = false;
    btn.textContent = label;
  }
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
    if (sum !== dataTotal) void loadVotes();
    if (live && live.status !== sess.status) {
      renderStatus(live.status);
      void loadHistory();
    }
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
