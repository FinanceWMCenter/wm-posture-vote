// E2E halaman admin (P6) lewat Chrome DevTools Protocol + Edge/Chrome headless.
// Pakai: jalankan `npm run dev` dulu, lalu `npm run test:e2e:admin`.
// Bagian 1 (server nyata): passphrase SALAH ditolak + ditahan ±1 dtk. Tidak mengubah DB.
// Bagian 2 (server disulap lewat CDP Fetch): semua RPC admin_* dijawab skrip, TIDAK pernah sampai ke Supabase,
//   sehingga alur login → angka live → buka/tutup → reset → simulasi bisa diuji tanpa passphrase asli
//   dan tanpa mengubah DB. Passphrase asli diuji manual oleh user (R-18).
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';

const BASE = process.env.E2E_BASE ?? 'http://localhost:5173';
const OUT = process.env.E2E_OUT ?? join(tmpdir(), 'wmpv-e2e-admin');
const EDGE = process.env.BROWSER_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9335;
// Profil unik per run: Edge headless run sebelumnya bisa masih mengunci folder profilnya (Windows EPERM).
const PROFILE = join(OUT, `edge-profile-${process.pid}`);
mkdirSync(OUT, { recursive: true });
for (const d of readdirSync(OUT)) if (d.startsWith('edge-profile')) try { rmSync(join(OUT, d), { recursive: true, force: true }); } catch { /* masih dikunci */ }

const env = Object.fromEntries(
  readFileSync('.env', 'utf8').split(/\r?\n/).map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)).filter(Boolean).map((m) => [m[1], m[2]]),
);
const API = env.VITE_SUPABASE_URL;
const hdr = { apikey: env.VITE_SUPABASE_ANON_KEY };
const realSessions = await (await fetch(`${API}/rest/v1/vote_sessions?select=id,slug,status,total_votes`, { headers: hdr })).json();
const TEST = realSessions.find((s) => s.slug === 'wm-posture-test');
const LIVE = realSessions.find((s) => s.slug === 'wm-posture-live');

const edge = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '--no-first-run', '--disable-gpu',
  '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 50; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); if (targets.find((t) => t.type === 'page')) break; } catch {}
  await sleep(200);
}
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let seq = 0; const pending = new Map(); const listeners = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  else if (m.method) listeners.forEach((l) => l(m));
});
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, (m) => (m.error ? rej(new Error(`${method}: ${m.error.message}`)) : res(m.result))); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result.value;
const waitFor = async (expr, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await evaluate(expr)) return true; await sleep(50); } return false; };
const goto = async (path) => { await send('Page.navigate', { url: BASE + path }); await waitFor(`document.readyState === 'complete'`); };
const shot = async (name) => { const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true }); writeFileSync(join(OUT, `${name}.png`), Buffer.from(data, 'base64')); };
const viewport = (width, height, mobile = false) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
const q = (sel, prop = 'textContent') => evaluate(`document.querySelector(${JSON.stringify(sel)})?.${prop} ?? null`);
const typeInto = (sel, value) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.value = ${JSON.stringify(value)}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
const clickText = (text) => evaluate(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(text)}); if (!b) return false; b.click(); return true; })()`);
const btnDisabled = (text) => evaluate(`[...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${JSON.stringify(text)})?.disabled ?? null`);
const counts = () => evaluate(`[...document.querySelectorAll('.admin-row')].map((r) => r.querySelector('.admin-count').textContent + '/' + r.querySelector('.admin-pct').textContent + (r.classList.contains('is-lead') ? '*' : '')).join(' ')`);

let pass = 0, fail = 0;
const check = (id, name, ok, detail = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name}${!ok ? ` — ${detail}` : ''}`); };

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setFocusEmulationEnabled', { enabled: true });
await viewport(1280, 900);

// ================= Bagian 1: server nyata =================
await goto('/admin.html');
await waitFor(`!!document.querySelector('#admin-pass')`);
await clickText('Masuk');
check('A1', 'passphrase kosong → "Isi passphrase dulu."', (await q('.wm-error')) === 'Isi passphrase dulu.');
await typeInto('#admin-pass', `salah-${randomUUID()}`);
const t0 = Date.now();
await clickText('Masuk');
await waitFor(`document.querySelector('.wm-error')?.textContent === 'Passphrase salah.'`, 10000);
const dt = Date.now() - t0;
check('A2', 'passphrase salah (server nyata) → ditolak + ditahan ≥ 0,9 dtk, tetap di layar login', (await q('.wm-error')) === 'Passphrase salah.' && dt >= 900 && !!(await q('#admin-pass', 'id')), `${dt} ms`);
await shot('01-login-salah');

// ================= Bagian 2: RPC admin disulap =================
const MOCK_PASS = `uji-mock-${randomUUID()}`;
const fake = { bungkuk: 3, belakang: 1 };
const fakeStatus = { [TEST.id]: 'open', [LIVE.id]: 'open' };
const calls = [];
let unauthorized = false;
let leaked = 0; // RPC admin yang lolos ke server (harus 0)
const b64 = (s) => Buffer.from(s).toString('base64');
const H = [{ name: 'Content-Type', value: 'application/json' }, { name: 'Access-Control-Allow-Origin', value: '*' }];
// Tabel data (AL-0025): suara palsu dari hitungan palsu, terbaru dulu; riwayat palsu ikut aksi.
const fakeActions = [];
const OPT = [['bungkuk', 1, 'Saat badan membungkuk'], ['belakang', 2, 'Saat badan condong ke belakang']];
const voteRows = () => {
  const out = []; let n = 0;
  for (const [k, so, label] of OPT) for (let i = 0; i < fake[k]; i++) { n++; out.push({ vote_no: n, created_at: new Date(Date.now() - (5000 - n) * 1000).toISOString(), option_key: k, label, sort_order: so, is_simulated: k === 'belakang' }); }
  return out.reverse();
};
const rowsOf = () => [
  { option_key: 'bungkuk', label: 'Saat badan membungkuk', sort_order: 1, vote_count: fake.bungkuk },
  { option_key: 'belakang', label: 'Saat badan condong ke belakang', sort_order: 2, vote_count: fake.belakang },
];
listeners.push(async (m) => {
  if (m.method !== 'Fetch.requestPaused') return;
  const { requestId, request, responseStatusCode, responseHeaders = [] } = m.params;
  try {
    if (request.method === 'OPTIONS') return void (await send('Fetch.continueRequest', { requestId }));
    const fn = (request.url.match(/\/rpc\/(admin_[a-z_]+)/) ?? [])[1];
    if (fn && responseStatusCode === undefined) {
      const body = JSON.parse(request.postData ?? '{}');
      calls.push({ fn, body });
      const reply = (code, obj) => send('Fetch.fulfillRequest', { requestId, responseCode: code, responseHeaders: H, body: b64(JSON.stringify(obj)) });
      if (unauthorized || body.p_pass !== MOCK_PASS) return void (await reply(403, { code: '28000', message: 'unauthorized' }));
      if (fn === 'admin_login_check') return void (await reply(200, true));
      if (fn === 'admin_get_results') return void (await reply(200, rowsOf()));
      const act = (action, payload) => fakeActions.unshift({ created_at: new Date().toISOString(), action, payload });
      if (fn === 'admin_set_status') { fakeStatus[body.p_session] = body.p_status; act('set_status', { status: body.p_status }); return void (await reply(200, null)); }
      if (fn === 'admin_reset_session') { fake.bungkuk = 0; fake.belakang = 0; act('reset', null); return void (await reply(200, null)); }
      if (fn === 'admin_simulate_votes') { fake[body.p_option_key] += body.p_count; act('simulate', { option: body.p_option_key, count: body.p_count }); return void (await reply(200, body.p_count)); }
      if (fn === 'admin_list_votes') return void (await reply(200, voteRows().slice(body.p_offset, body.p_offset + body.p_limit)));
      if (fn === 'admin_list_actions') return void (await reply(200, fakeActions.slice(0, body.p_limit)));
      leaked++;
      return void (await send('Fetch.failRequest', { requestId, errorReason: 'Failed' }));
    }
    if (responseStatusCode === undefined) return void (await send('Fetch.continueRequest', { requestId }));
    // vote_sessions (tahap Response): status disesuaikan dengan state palsu
    const headers = responseHeaders.filter((h) => !/^(content-encoding|content-length)$/i.test(h.name));
    const { body, base64Encoded } = await send('Fetch.getResponseBody', { requestId });
    const data = JSON.parse(base64Encoded ? Buffer.from(body, 'base64').toString() : body);
    if (Array.isArray(data)) data.forEach((r) => {
      const id = r.id ?? (request.url.match(/id=eq\.([0-9a-f-]+)/) ?? [])[1];
      if (id && fakeStatus[id] && 'status' in r) r.status = fakeStatus[id];
    });
    await send('Fetch.fulfillRequest', { requestId, responseCode: responseStatusCode, responseHeaders: headers, body: b64(JSON.stringify(data)) });
  } catch (e) {
    if (!/not enabled|Invalid InterceptionId/.test(e.message)) console.log('intercept error', e.message);
  }
});
await send('Fetch.enable', { patterns: [
  { urlPattern: '*/rest/v1/rpc/admin_*', requestStage: 'Request' },
  { urlPattern: '*/rest/v1/vote_sessions*', requestStage: 'Response' },
] });

await goto('/admin.html');
await waitFor(`!!document.querySelector('#admin-pass')`);
await typeInto('#admin-pass', MOCK_PASS);
await clickText('Masuk');
const okDash = await waitFor(`document.querySelectorAll('.admin-row').length === 2 && document.querySelector('.admin-count').textContent !== '–'`);
check('M1', 'login → dasbor sesi TEST, angka per opsi + total + unggul', okDash && (await counts()) === '3/75%* 1/25%' && (await q('.admin-total-num')) === '4' && (await q('.admin-tab.is-active .admin-tab-name')) === 'Sesi TEST (uji coba)', `${await counts()} total ${await q('.admin-total-num')}`);
const leakCheck = await evaluate(`[JSON.stringify(localStorage), JSON.stringify(sessionStorage), location.href, document.cookie, [...document.querySelectorAll('input')].map(i => i.value).join('|')].join('#')`);
check('M2', 'passphrase tidak ada di localStorage/sessionStorage/URL/cookie/input', !leakCheck.includes(MOCK_PASS) && (await evaluate('location.search')) === '?s=wm-posture-test');
await shot('02-dasbor-test');
const qrInfo = await evaluate(`({ svg: !!document.querySelector('.admin-qr svg'), link: document.querySelector('.admin-link')?.textContent })`);
const table = () => evaluate(`({ n: document.querySelectorAll('.admin-data tbody tr').length, first: document.querySelector('.admin-data tbody tr td')?.textContent, info: document.querySelector('.admin-data-info')?.textContent, hist: [...document.querySelectorAll('.admin-history tbody tr')].map(r => r.lastElementChild.textContent) })`);
await waitFor(`document.querySelector('.admin-data-info')?.textContent === '4 suara'`, 4000);
const t1 = await table();
check('M16', 'tabel data: 4 suara, terbaru dulu (#4), riwayat kosong', t1.n === 4 && t1.first === '4' && t1.info === '4 suara' && t1.hist.join() === 'Belum ada aksi.', JSON.stringify(t1));
const cells = await evaluate(`[...document.querySelectorAll('.admin-data tbody tr')[3].children].map(c => c.textContent)`);
const headTxt = await evaluate(`document.querySelector('.admin-data thead').textContent`);
check('M16b', 'baris tabel: no, jam, pilihan + label, jenis; tanpa kolom kode perangkat', cells.length === 4 && cells[0] === '1' && /^\d{2}:\d{2}:\d{2}$/.test(cells[1]) && cells[2] === 'Pilihan 1 · Saat badan membungkuk' && cells[3] === 'Asli' && !/token|perangkat/i.test(headTxt), JSON.stringify(cells));
check('M2b', 'kartu QR tunggal: QR ter-render, link vote tanpa ?o= (satu QR untuk semua)', qrInfo.svg && qrInfo.link === `${BASE.replace(/\/$/, '')}/vote.html?s=wm-posture-test`, JSON.stringify(qrInfo));
check('M2c', 'tombol Unduh QR (PNG) & Salin link tersedia', (await btnDisabled('Unduh QR (PNG)')) === false && (await btnDisabled('Salin link')) === false);
const DL = join(OUT, 'unduhan');
rmSync(DL, { recursive: true, force: true }); mkdirSync(DL, { recursive: true });
await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: DL });
await clickText('Unduh QR (PNG)');
let png = null;
for (let i = 0; i < 50 && !png; i++) { await sleep(200); png = readdirSync(DL).find((f) => f === 'qr-wm-posture-test.png') ?? null; }
const pngOk = !!png && readFileSync(join(DL, png)).subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) && statSync(join(DL, png)).size > 20000;
check('M2d', 'Unduh QR → file qr-wm-posture-test.png (PNG valid)', pngOk, String(png));

fake.bungkuk = 10;
check('M3', 'angka ter-update otomatis ≤ 3 dtk tanpa reload', await waitFor(`document.querySelector('.admin-total-num').textContent === '11'`, 3500), await counts());
const t2ok = await waitFor(`document.querySelector('.admin-data-info')?.textContent === '11 suara' && document.querySelector('.admin-data tbody tr td')?.textContent === '11'`, 3500);
check('M17', 'tabel data ikut ter-update otomatis (11 suara, #11 di atas)', t2ok, JSON.stringify(await table()));
for (const f of readdirSync(DL)) if (f.endsWith('.csv')) rmSync(join(DL, f));
await clickText('Unduh CSV (Excel)');
let csvName = null;
for (let i = 0; i < 50 && !csvName; i++) { await sleep(200); csvName = readdirSync(DL).find((f) => /^suara-wm-posture-test-\d{8}-\d{4}\.csv$/.test(f)) ?? null; }
const csv = csvName ? readFileSync(join(DL, csvName), 'utf8').split('\r\n') : [];
check('M18', 'Unduh CSV → semua suara (11), sep=;, header, urut dari #1, label & jenis', csv[0] === 'sep=;' && csv[1] === 'No;Waktu;Pilihan;Label pilihan;Jenis' && csv.length === 2 + 11 + 1 && /^1;\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2};1;Saat badan membungkuk;Asli$/.test(csv[2]) && /^11;.*;2;Saat badan condong ke belakang;Simulasi$/.test(csv[12]) && (await q('.admin-flash')) === 'CSV diunduh: 11 suara.', `${csvName} ${csv.slice(0, 3).join(' | ')}`);

// Status: konfirmasi dua langkah
const before = calls.length;
await clickText('Tutup voting');
const asked = (await q('.admin-confirm')) === 'Tutup voting sekarang? Peserta tidak bisa memilih lagi.';
await clickText('Batal');
check('M4', 'Tutup → minta konfirmasi; Batal → tidak mengirim apa pun', asked && !!(await clickText('Tutup voting')) && calls.filter((c) => c.fn === 'admin_set_status').length === 0, `calls ${calls.length - before}`);
await clickText('Ya, lanjutkan');
await waitFor(`document.querySelector('.admin-card-head .wm-badge')?.textContent === 'Voting ditutup'`);
const sc = calls.find((c) => c.fn === 'admin_set_status');
check('M5', 'Ya → admin_set_status(closed) untuk sesi yang benar; badge + tombol berubah', sc?.body.p_status === 'closed' && sc?.body.p_session === TEST.id && !!(await waitFor(`[...document.querySelectorAll('button')].some(b => b.textContent === 'Buka lagi voting')`)) && (await q('.admin-flash')) === 'Voting ditutup. Peserta tidak bisa memilih lagi.', JSON.stringify(sc));
check('M19', 'riwayat admin: "Voting ditutup" muncul di atas', await waitFor(`document.querySelector('.admin-history tbody td:last-child')?.textContent === 'Voting ditutup'`, 3000), JSON.stringify((await table()).hist));
await shot('03-ditutup');

// Status berubah dari tempat lain (admin lain) → ikut berubah lewat polling
fakeStatus[TEST.id] = 'open';
check('M6', 'status diubah admin lain → badge ikut berubah', await waitFor(`document.querySelector('.admin-card-head .wm-badge')?.textContent === 'Voting terbuka'`, 3500));

// Simulasi
await typeInto('#sim-count', '0');
await clickText('Tambah suara simulasi');
const simBad = (await q('.admin-flash')) === 'Jumlah simulasi harus 1–500.' && !calls.some((c) => c.fn === 'admin_simulate_votes');
await evaluate(`(() => { const s = document.querySelector('#sim-option'); s.value = 'belakang'; })()`);
await typeInto('#sim-count', '25');
await clickText('Tambah suara simulasi');
await waitFor(`document.querySelector('.admin-flash')?.textContent === '25 suara simulasi ditambahkan.'`);
const sim = calls.find((c) => c.fn === 'admin_simulate_votes');
check('M7', 'simulasi: 0 ditolak di klien; 25 ke "belakang" terkirim & angka naik', simBad && sim?.body.p_option_key === 'belakang' && sim?.body.p_count === 25 && (await waitFor(`document.querySelector('.admin-total-num').textContent === '36'`, 3500)), `${JSON.stringify(sim)} ${await counts()}`);

// Reset: konfirmasi ketik slug
const d0 = await btnDisabled('Reset ke 0');
await typeInto('#reset-confirm', 'wm-posture');
const d1 = await btnDisabled('Reset ke 0');
await typeInto('#reset-confirm', 'wm-posture-test');
const d2 = await btnDisabled('Reset ke 0');
check('M19b', 'riwayat: simulasi tercatat dengan label pilihan', await waitFor(`document.querySelector('.admin-history tbody td:last-child')?.textContent === 'Simulasi +25 suara ke "Saat badan condong ke belakang"'`, 3000), JSON.stringify((await table()).hist));
check('M8', 'tombol reset aktif hanya bila slug diketik persis', d0 === true && d1 === true && d2 === false, `${d0} ${d1} ${d2}`);
await clickText('Reset ke 0');
await waitFor(`document.querySelector('.admin-total-num').textContent === '0'`, 3500);
const rs = calls.find((c) => c.fn === 'admin_reset_session');
check('M9', 'reset → RPC untuk sesi TEST, angka 0, kolom konfirmasi dikosongkan', rs?.body.p_session === TEST.id && (await q('.admin-total-num')) === '0' && (await q('#reset-confirm', 'value')) === '' && (await btnDisabled('Reset ke 0')) === true, JSON.stringify(rs));
const t3ok = await waitFor(`document.querySelector('.admin-data-info')?.textContent === '0 suara' && document.querySelector('.admin-data tbody td')?.textContent === 'Belum ada suara.' && document.querySelector('.admin-history tbody td:last-child')?.textContent === 'Reset suara ke 0'`, 3500);
check('M20', 'setelah reset: tabel kosong ("Belum ada suara.") + riwayat "Reset suara ke 0"', t3ok, JSON.stringify(await table()));

// Pindah ke sesi ACARA (open) → reset dikunci, tanpa simulasi
fake.bungkuk = 7; fake.belakang = 9;
await evaluate(`[...document.querySelectorAll('.admin-tab')].find(b => b.textContent.includes('Sesi ACARA')).click()`);
await waitFor(`document.querySelector('.admin-total-num')?.textContent === '16'`);
check('M10', 'tab Sesi ACARA → URL ?s=wm-posture-live, angka sesi itu, tanpa kartu simulasi', (await evaluate('location.search')) === '?s=wm-posture-live' && !(await evaluate(`!!document.querySelector('#sim-count')`)) && (await counts()) === '7/44% 9/56%*', await counts());
check('M11', 'sesi ACARA yang terbuka: reset dikunci + penjelasan', (await q('#reset-confirm', 'disabled')) === true && (await evaluate(`document.querySelector('#reset-confirm').closest('.admin-card').querySelector('.wm-hint').textContent`)) === 'Sesi acara sedang terbuka. Tutup voting dulu sebelum reset.');
const gr = calls.filter((c) => c.fn === 'admin_get_results').at(-1);
check('M12', 'polling admin_get_results memakai sesi yang dipilih', gr?.body.p_session === LIVE.id);
fake.bungkuk = 150;
const bigOk = await waitFor(`document.querySelector('.admin-data-info')?.textContent === '159 suara · 100 terbaru' && document.querySelectorAll('.admin-data tbody tr').length === 100`, 4000);
const lv = calls.filter((c) => c.fn === 'admin_list_votes').at(-1);
check('M21', 'suara banyak: tabel 100 terbaru + keterangan, untuk sesi yang dipilih', bigOk && lv?.body.p_session === LIVE.id && lv?.body.p_limit === 100, JSON.stringify((await table()).info));
await shot('04b-tabel-banyak');
await viewport(390, 844, true);
await shot('04-acara-hp');
await viewport(1280, 900);

// Passphrase dicabut di tengah jalan → kembali ke login
unauthorized = true;
check('M13', 'passphrase tidak berlaku lagi (403) → kembali ke login + pesan', await waitFor(`document.querySelector('.wm-error')?.textContent === 'Passphrase tidak berlaku lagi. Masuk lagi.'`, 4000) && !!(await q('#admin-pass', 'id')));
const n0 = calls.length; await sleep(2500);
check('M14', 'setelah keluar tidak ada polling lagi', calls.length === n0, `${calls.length - n0} panggilan`);
check('M15', 'tidak ada RPC admin palsu yang lolos ke Supabase', leaked === 0);

console.log(`\nE2E ADMIN: ${pass} PASS, ${fail} FAIL (screenshot: ${OUT})`);
ws.close();
edge.kill();
process.exit(fail ? 1 : 0);
