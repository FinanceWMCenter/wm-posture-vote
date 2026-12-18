// E2E layar live (R-07..R-10, R-12) lewat Chrome DevTools Protocol + Edge/Chrome headless.
// Pakai: jalankan `npm run dev` dulu, lalu `npm run test:e2e:live`.
// Variabel opsional: E2E_BASE (default http://localhost:5173), E2E_OUT (folder screenshot, default temp OS),
//                    BROWSER_PATH (default Edge di Windows).
// Bagian A memakai data nyata + Realtime: menambah 1 suara uji ke sesi wm-posture-test (harus open).
// Bagian B tidak mengubah DB: Realtime diblokir (mode polling) dan respons REST diganti lewat CDP Fetch
// untuk menguji reveal (menang/seri/nol/retry/dibuka ulang/reduced motion) secara deterministik.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';

const BASE = process.env.E2E_BASE ?? 'http://localhost:5173';
const OUT = process.env.E2E_OUT ?? join(tmpdir(), 'wmpv-e2e-live');
const EDGE = process.env.BROWSER_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9334;
const PROFILE = join(OUT, 'edge-profile');
const T = 'wm-posture-test';
mkdirSync(OUT, { recursive: true });
rmSync(PROFILE, { recursive: true, force: true });

const env = Object.fromEntries(
  readFileSync('.env', 'utf8').split(/\r?\n/).map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)).filter(Boolean).map((m) => [m[1], m[2]]),
);
const API = env.VITE_SUPABASE_URL;
const KEY = env.VITE_SUPABASE_ANON_KEY;
const hdr = { apikey: KEY, 'Content-Type': 'application/json' };
const dbSession = async () => (await (await fetch(`${API}/rest/v1/vote_sessions?select=status,total_votes&slug=eq.${T}`, { headers: hdr })).json())[0];

const edge = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '--no-first-run', '--disable-gpu',
  // Cegah tab headless dianggap tersembunyi (rAF berhenti → hasil uji acak). Layar live nyata tidak butuh ini.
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
const shot = async (name, clip) => { const { data } = await send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip: { ...clip, scale: 1 } } : {}) }); writeFileSync(join(OUT, `${name}.png`), Buffer.from(data, 'base64')); };
const viewport = (width, height) => send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
const q = (sel, prop = 'textContent') => evaluate(`document.querySelector(${JSON.stringify(sel)})?.${prop} ?? null`);
const dump = () => evaluate(`(async () => JSON.stringify({ status: document.body.dataset.status, revealed: document.body.classList.contains('is-revealed'), winner: document.querySelector('.live-winner')?.textContent, headline: document.querySelector('.live-headline')?.textContent, conn: document.querySelector('.live-conn')?.textContent, vis: document.visibilityState, focus: document.hasFocus(), raf: await Promise.race([new Promise(r => requestAnimationFrame(() => r('ok'))), new Promise(r => setTimeout(() => r('STALL>1s'), 1000))]) }))()`);
const sideTexts = () => evaluate(`[...document.querySelectorAll('.live-side')].map(s => ({ cls: s.className, pct: s.querySelector('.live-result-pct').textContent, count: s.querySelector('.live-result-count').textContent, bar: document.querySelector('.live-bar-seg[data-slot="' + s.dataset.slot + '"]').style.width }))`);

const figD = () => evaluate(`[...document.querySelectorAll('.live-side')].map(s => s.querySelector('.fig path.fig-body:nth-of-type(3)')?.getAttribute('d') ?? '')`);
/** [kiri bergerak?, kanan bergerak?] dalam jeda ms. */
const figMoving = async (ms = 700) => { const a = await figD(); await sleep(ms); const b = await figD(); return a.map((d, i) => d !== b[i]); };

let pass = 0, fail = 0;
const check = (id, name, ok, detail = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name}${!ok ? ` — ${detail}` : ''}`); };

await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
await send('Emulation.setFocusEmulationEnabled', { enabled: true });
const requests = [];
listeners.push((m) => { if (m.method === 'Network.requestWillBeSent') requests.push(m.params.request.url); });

// ================= Bagian A: data nyata + Realtime =================
const start = await dbSession();
if (start?.status !== 'open') { console.log(`Sesi ${T} harus open (sekarang: ${start?.status}). Berhenti.`); edge.kill(); process.exit(1); }

await viewport(1920, 1080);
await goto(`/live.html?s=${T}`);
await waitFor(`!!document.querySelector('.live-grid')`);
check('L1', 'sesi open → badge "Live", total = DB', (await q('.live-badge span:last-child')) === 'Live' && (await q('.live-total')) === new Intl.NumberFormat('id-ID').format(start.total_votes), `${await q('.live-total')} vs ${start.total_votes}`);
check('L2', '2 QR ter-render (svg) + label opsi', (await evaluate(`document.querySelectorAll('.live-qr svg').length`)) === 2 && (await evaluate(`[...document.querySelectorAll('.live-side-label')].map(x=>x.textContent).join('|')`)) === 'Saat badan membungkuk|Saat badan condong ke belakang');
check('L3', 'Realtime siap (konfirmasi server postgres_changes)', await waitFor(`document.querySelector('.live-conn')?.dataset.mode === 'realtime'`, 15000), await q('.live-conn'));

// Satu vote nyata dari "HP" lain SEGERA setelah mode realtime (BUG-001) → total naik < 2 dtk, pulse netral.
const before = Number((await q('.live-total')).replace(/\D/g, ''));
const t0 = Date.now();
const vr = await (await fetch(`${API}/rest/v1/rpc/cast_vote`, { method: 'POST', headers: hdr, body: JSON.stringify({ p_slug: T, p_option_key: 'belakang', p_token: randomUUID() }) })).json();
const seen = await waitFor(`Number(document.querySelector('.live-total').textContent.replace(/\\D/g,'')) === ${before + 1}`, 5000);
const latency = Date.now() - t0;
check('L4', `vote → total layar +1 < 2 dtk (${latency} ms, result ${vr.result})`, seen && latency < 2000, `seen=${seen}`);
const pulsed = await evaluate(`document.querySelector('.live-total').classList.contains('is-pulse')`);
const sidesOpen = await sideTexts();
check('L5', 'pulse netral di total; sisi tidak berubah (tanpa winner/angka)', pulsed && sidesOpen.every((s) => !/is-(winner|loser)/.test(s.cls) && s.pct === '0%' && s.count === '0 suara'), JSON.stringify(sidesOpen));
check('L6', 'selama open tidak ada request get_results', !requests.some((u) => u.includes('get_results')));
check('L7', 'hasil tersembunyi (is-revealed tidak ada, opacity hasil 0)', (await evaluate(`!document.body.classList.contains('is-revealed') && getComputedStyle(document.querySelector('.live-result')).opacity === '0'`)));

check('L7b', 'selama open bar & teks pemenang tidak tampil (display none)', await evaluate(`getComputedStyle(document.querySelector('.live-bar')).display === 'none' && getComputedStyle(document.querySelector('.live-winner')).display === 'none'`));
const qrTops = await evaluate(`[...document.querySelectorAll('.live-qr-tile')].map(e => Math.round(e.getBoundingClientRect().top))`);
check('L7c', 'QR kiri & kanan sejajar', Math.abs(qrTops[0] - qrTops[1]) <= 1, JSON.stringify(qrTops));
check('L21', 'ilustrasi: 2 figur SVG, beranimasi selama open (R-13)', (await evaluate(`document.querySelectorAll('.live-figure > svg.fig').length`)) === 2 && (await figMoving(1500)).every(Boolean));
await sleep(800);
await shot('L-01-open-1920x1080');
for (const [i, slot] of [[1, '1'], [2, '2']]) {
  const r = await evaluate(`(() => { const b = document.querySelector('.live-side[data-slot="${slot}"] .live-qr-tile').getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; })()`);
  await shot(`L-qr-${i}`, r);
}

// ================= Bagian B: reveal deterministik (Realtime diblokir, REST disulap) =================
let fakeStatus = null; // null = apa adanya
let fakeRows = [];
let failNextResults = 0;
const b64 = (s) => Buffer.from(s).toString('base64');
listeners.push(async (m) => {
  if (m.method !== 'Fetch.requestPaused') return;
  const { requestId, request, responseStatusCode, responseHeaders = [] } = m.params;
  const headers = responseHeaders.filter((h) => !/^(content-encoding|content-length)$/i.test(h.name));
  try {
    if (responseStatusCode === undefined || request.method === 'OPTIONS') return void (await send('Fetch.continueRequest', { requestId }));
    if (request.url.includes('/rpc/get_results')) {
      if (failNextResults > 0) {
        failNextResults--;
        return void (await send('Fetch.fulfillRequest', { requestId, responseCode: 503, responseHeaders: headers, body: b64('{"message":"uji"}') }));
      }
      const rows = fakeStatus === 'closed' ? fakeRows : [];
      return void (await send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: headers, body: b64(JSON.stringify(rows)) }));
    }
    const { body, base64Encoded } = await send('Fetch.getResponseBody', { requestId });
    const data = JSON.parse(base64Encoded ? Buffer.from(body, 'base64').toString() : body);
    if (fakeStatus && Array.isArray(data)) data.forEach((r) => { if ('status' in r) r.status = fakeStatus; });
    await send('Fetch.fulfillRequest', { requestId, responseCode: responseStatusCode, responseHeaders: headers, body: b64(JSON.stringify(data)) });
  } catch (e) {
    if (!/not enabled/.test(e.message)) console.log('intercept error', e.message);
  }
});
await send('Fetch.enable', { patterns: [
  { urlPattern: '*/rest/v1/vote_sessions*', requestStage: 'Response' },
  { urlPattern: '*/rest/v1/rpc/get_results*', requestStage: 'Response' },
] });
// Realtime diblokir: WebSocket ke /realtime/ dialihkan ke port tertutup (HMR Vite tetap jalan).
await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.WebSocket = new Proxy(window.WebSocket, { construct(T, a) { if (String(a[0]).includes('/realtime/')) a[0] = 'ws://127.0.0.1:9/blocked'; return new T(...a); } });` });

const rows = (a, b) => [
  { option_key: 'bungkuk', label: 'Saat badan membungkuk', sort_order: 1, vote_count: a },
  { option_key: 'belakang', label: 'Saat badan condong ke belakang', sort_order: 2, vote_count: b },
];

await goto(`/live.html?s=${T}`);
await waitFor(`!!document.querySelector('.live-grid')`);
check('L8', 'Realtime gagal → mode cadangan polling', await waitFor(`document.querySelector('.live-conn')?.dataset.mode === 'polling'`, 20000), await q('.live-conn'));

// Tutup: 60/40
fakeRows = rows(120, 80);
fakeStatus = 'closed';
const revealed = await waitFor(`document.body.classList.contains('is-revealed')`, 5000);
await sleep(300);
const mid = await sideTexts();
await sleep(1500);
const fin = await sideTexts();
check('L9', 'closed → reveal 60%/40%, bar 60%/40%, hitungan 120/80', revealed && fin[0].pct === '60%' && fin[1].pct === '40%' && fin[0].bar === '60%' && fin[1].bar === '40%' && fin[0].count === '120 suara' && fin[1].count === '80 suara', JSON.stringify(fin));
check('L10', 'angka tumbuh dari 0 (nilai tengah < akhir)', Number(mid[0].pct.replace('%', '')) < 60, JSON.stringify(mid));
check('L11', 'pemenang di-highlight + teks', fin[0].cls.includes('is-winner') && fin[1].cls.includes('is-loser') && (await q('.live-winner-eyebrow')) === 'Pilihan terbanyak' && (await q('.live-winner span:last-child')) === 'Saat badan membungkuk', await q('.live-winner'));
check('L12', 'badge "Voting ditutup", QR memudar', (await q('.live-badge span:last-child')) === 'Voting ditutup' && (await evaluate(`getComputedStyle(document.querySelector('.live-qr-tile')).opacity`)) === '0');
await sleep(200);
const mv = await figMoving(900);
check('L11b', 'reveal: figur pemenang (kiri) bergerak, yang kalah diam tegak', mv[0] && !mv[1], JSON.stringify(mv));
await shot('L-02-reveal-60-40');

// Dibuka lagi → hasil tersembunyi lagi (R-10)
fakeStatus = 'open';
await waitFor(`document.body.dataset.status === 'open'`, 5000);
await sleep(100);
const reopened = await sideTexts();
check('L13', 'dibuka lagi → hasil disembunyikan, tanpa winner', (await evaluate(`!document.body.classList.contains('is-revealed')`)) && reopened.every((s) => !/is-(winner|loser)/.test(s.cls) && s.pct === '0%' && s.bar === '0px'), JSON.stringify(reopened));

// Seri + get_results gagal sekali (retry)
fakeRows = rows(50, 50);
failNextResults = 1;
fakeStatus = 'closed';
const tieOk = await waitFor(`document.querySelector('.live-winner')?.textContent === 'Seri'`, 10000);
const tie = await sideTexts();
check('L14', 'get_results gagal sekali → retry → seri 50/50, teks "Seri", tanpa highlight', tieOk && tie[0].pct === '50%' && tie[1].pct === '50%' && (await q('.live-winner')) === 'Seri' && tie.every((s) => !/is-(winner|loser)/.test(s.cls)), JSON.stringify(tie) + ' ' + (await dump()));
await shot('L-03-reveal-seri');

// Nol suara
fakeStatus = 'open';
await waitFor(`document.body.dataset.status === 'open'`, 5000);
fakeRows = rows(0, 0);
fakeStatus = 'closed';
const zeroOk = await waitFor(`document.querySelector('.live-winner')?.textContent === 'Belum ada suara'`, 8000);
check('L15', 'nol suara → "Belum ada suara", 0%/0%', zeroOk && (await sideTexts()).every((s) => s.pct === '0%'), await dump());

// Draft
fakeStatus = 'draft';
const draftOk = await waitFor(`document.body.dataset.status === 'draft'`, 8000);
await sleep(600); // tunggu transisi QR/hasil selesai sebelum screenshot
check('L16', 'draft → "Voting segera dimulai", total disembunyikan', draftOk && (await q('.live-headline')) === 'Voting segera dimulai' && (await evaluate(`getComputedStyle(document.querySelector('.live-total-wrap')).display === 'none'`)), await dump());
await shot('L-04-draft');

// Reduced motion: reveal langsung angka akhir
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
fakeRows = rows(30, 70);
fakeStatus = 'closed';
await waitFor(`document.body.classList.contains('is-revealed')`, 8000);
// Reduced motion: angka akhir harus tampil ≤ 500 ms setelah reveal (animasi normal 1,2 dtk).
await waitFor(`document.querySelector('.live-side[data-slot="2"] .live-result-pct')?.textContent === '70%'`, 500);
const rm = await sideTexts();
check('L17', 'reduced motion → 30%/70% langsung, pemenang kanan', rm[0].pct === '30%' && rm[1].pct === '70%' && rm[1].cls.includes('is-winner'), JSON.stringify(rm) + ' ' + (await dump()));
const mvr = await figMoving(900);
check('L17b', 'reduced motion → figur diam (tanpa animasi)', !mvr[0] && !mvr[1], JSON.stringify(mvr));
await send('Emulation.setEmulatedMedia', { features: [] });

// Rasio layar: tanpa scroll, QR ≥ 28% tinggi layar (PRD §7)
fakeStatus = 'open';
await waitFor(`document.body.dataset.status === 'open'`, 5000);
for (const [w, hgt, name] of [[1920, 1080, '16x9'], [1024, 768, '4x3'], [2560, 1080, '21x9'], [1366, 768, '16x9-laptop']]) {
  await viewport(w, hgt);
  // Tunggu kartu pemenang sebelumnya selesai mengecil (transisi 400 ms) sebelum mengukur posisi QR.
  await waitFor(`[...document.querySelectorAll('.live-side')].every(e => !/is-(winner|loser)/.test(e.className) && getComputedStyle(e).transform === 'none')`, 5000);
  await sleep(300);
  const m = await evaluate(`(() => { const q = document.querySelector('.live-qr-tile').getBoundingClientRect(); const els = [...document.querySelectorAll('.live-side, .live-center')]; const over = els.some(e => e.scrollHeight > e.clientHeight + 1 || e.getBoundingClientRect().bottom > innerHeight + 1); const tops = [...document.querySelectorAll('.live-qr-tile')].map(e => Math.round(e.getBoundingClientRect().top)); const sides = [...document.querySelectorAll('.live-side')].map(e => e.className + ' ' + getComputedStyle(e).transform + ' top=' + Math.round(e.getBoundingClientRect().top)); return { qr: q.height / innerHeight, over, docH: document.documentElement.scrollHeight, h: innerHeight, tops, sides }; })()`);
  check('L18', `${name} ${w}x${hgt}: tanpa overflow, QR sejajar, ${(m.qr * 100).toFixed(0)}% tinggi`, !m.over && m.docH <= m.h && m.qr >= 0.28 && Math.abs(m.tops[0] - m.tops[1]) <= 1, JSON.stringify(m));
  await shot(`L-05-${name}`);
}

// Kursor hilang setelah 3 dtk diam
await sleep(3300);
check('L19', 'kursor & tombol operator hilang setelah 3 dtk diam', await evaluate(`document.body.classList.contains('is-idle')`));

// Slug salah
await send('Fetch.disable');
await goto(`/live.html?s=tidak-ada`);
check('L20', 'slug salah → pesan "tidak ditemukan"', await waitFor(`document.querySelector('.live-message')?.textContent.includes('tidak ditemukan')`));

console.log(`\nHASIL: ${pass} PASS, ${fail} FAIL. Screenshot: ${OUT}`);
ws.close();
edge.kill();
process.exit(fail ? 1 : 0);
