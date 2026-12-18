// E2E layar live (R-07..R-10, konsep tanpa QR & tanpa reveal AL-0019) lewat Chrome DevTools Protocol + Edge/Chrome headless.
// Pakai: jalankan `npm run dev` dulu, lalu `npm run test:e2e:live`.
// Variabel opsional: E2E_BASE (default http://localhost:5173), E2E_OUT (folder screenshot, default temp OS),
//                    BROWSER_PATH (default Edge di Windows).
// Bagian A memakai data nyata + Realtime: menambah 1 suara uji ke sesi wm-posture-test (harus open).
// Bagian B tidak mengubah DB: Realtime diblokir (mode polling) dan status sesi di respons REST diganti lewat CDP Fetch
// untuk menguji draft/closed/dibuka ulang/reduced motion secara deterministik.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';

const BASE = process.env.E2E_BASE ?? 'http://localhost:5173';
const OUT = process.env.E2E_OUT ?? join(tmpdir(), 'wmpv-e2e-live');
const EDGE = process.env.BROWSER_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9334;
// Profil unik per run: Edge headless run sebelumnya bisa masih mengunci folder profilnya (Windows EPERM).
const PROFILE = join(OUT, `edge-profile-${process.pid}`);
const T = 'wm-posture-test';
mkdirSync(OUT, { recursive: true });
for (const d of readdirSync(OUT)) if (d.startsWith('edge-profile')) try { rmSync(join(OUT, d), { recursive: true, force: true }); } catch { /* masih dikunci */ }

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

const figD = () => evaluate(`[...document.querySelectorAll('.live-side')].map(s => s.querySelector('.fig path.fig-body:nth-of-type(3)')?.getAttribute('d') ?? '')`);
/** [kiri bergerak?, kanan bergerak?] dalam jendela ms. Disampel tiap 100 ms karena siklus punya jeda diam ±1,8 dtk. */
const figMoving = async (ms = 3000) => { const a = await figD(); const moved = a.map(() => false); const end = Date.now() + ms; while (Date.now() < end && !moved.every(Boolean)) { await sleep(100); const b = await figD(); b.forEach((d, i) => { if (d !== a[i]) moved[i] = true; }); } return moved; };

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
check('L1', 'sesi open → badge "Live", total = DB, label "orang sudah memilih"', (await q('.live-badge span:last-child')) === 'Live' && (await q('.live-total')) === new Intl.NumberFormat('id-ID').format(start.total_votes) && (await q('.live-total-label')) === 'orang sudah memilih', `${await q('.live-total')} vs ${start.total_votes}`);
check('L2', 'tanpa QR di layar; 2 pilihan berlabel', (await evaluate(`document.querySelectorAll('.live-qr, .live-qr-tile').length`)) === 0 && (await evaluate(`[...document.querySelectorAll('.live-side-label')].map(x=>x.textContent).join('|')`)) === 'Saat badan membungkuk|Saat badan condong ke belakang');
check('L3', 'Realtime siap (konfirmasi server postgres_changes)', await waitFor(`document.querySelector('.live-conn')?.dataset.mode === 'realtime'`, 15000), await q('.live-conn'));

// Satu vote nyata dari "HP" lain SEGERA setelah mode realtime (BUG-001) → total naik < 2 dtk, pulse netral.
const before = Number((await q('.live-total')).replace(/\D/g, ''));
const t0 = Date.now();
const vr = await (await fetch(`${API}/rest/v1/rpc/cast_vote`, { method: 'POST', headers: hdr, body: JSON.stringify({ p_slug: T, p_option_key: 'belakang', p_token: randomUUID() }) })).json();
const seen = await waitFor(`Number(document.querySelector('.live-total').textContent.replace(/\\D/g,'')) === ${before + 1}`, 5000);
const latency = Date.now() - t0;
check('L4', `vote → total layar +1 < 2 dtk (${latency} ms, result ${vr.result})`, seen && latency < 2000, `seen=${seen}`);
check('L5', 'pulse netral di total', await evaluate(`document.querySelector('.live-total').classList.contains('is-pulse')`));
check('L21', 'ilustrasi: 2 figur SVG, beranimasi (R-13)', (await evaluate(`document.querySelectorAll('.live-figure > svg.fig').length`)) === 2 && (await figMoving(4000)).every(Boolean));
await sleep(800);
await shot('L-01-open-1920x1080');

// ================= Bagian B: status disulap (Realtime diblokir, REST vote_sessions diubah) =================
let fakeStatus = null; // null = apa adanya
const b64 = (s) => Buffer.from(s).toString('base64');
listeners.push(async (m) => {
  if (m.method !== 'Fetch.requestPaused') return;
  const { requestId, request, responseStatusCode, responseHeaders = [] } = m.params;
  const headers = responseHeaders.filter((h) => !/^(content-encoding|content-length)$/i.test(h.name));
  try {
    if (responseStatusCode === undefined || request.method === 'OPTIONS') return void (await send('Fetch.continueRequest', { requestId }));
    const { body, base64Encoded } = await send('Fetch.getResponseBody', { requestId });
    const data = JSON.parse(base64Encoded ? Buffer.from(body, 'base64').toString() : body);
    if (fakeStatus && Array.isArray(data)) data.forEach((r) => { if ('status' in r) r.status = fakeStatus; });
    await send('Fetch.fulfillRequest', { requestId, responseCode: responseStatusCode, responseHeaders: headers, body: b64(JSON.stringify(data)) });
  } catch (e) {
    if (!/not enabled/.test(e.message)) console.log('intercept error', e.message);
  }
});
await send('Fetch.enable', { patterns: [{ urlPattern: '*/rest/v1/vote_sessions*', requestStage: 'Response' }] });
// Realtime diblokir: WebSocket ke /realtime/ dialihkan ke port tertutup (HMR Vite tetap jalan).
await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.WebSocket = new Proxy(window.WebSocket, { construct(T, a) { if (String(a[0]).includes('/realtime/')) a[0] = 'ws://127.0.0.1:9/blocked'; return new T(...a); } });` });

await goto(`/live.html?s=${T}`);
await waitFor(`!!document.querySelector('.live-grid')`);
check('L8', 'Realtime gagal → mode cadangan polling', await waitFor(`document.querySelector('.live-conn')?.dataset.mode === 'polling'`, 20000), await q('.live-conn'));

// Ditutup: TIDAK ada hasil per pilihan di layar (AL-0019), figur tetap beranimasi
fakeStatus = 'closed';
const closedOk = await waitFor(`document.body.dataset.status === 'closed'`, 5000);
await sleep(500);
const txt = await evaluate(`document.body.innerText`);
check('L9', 'closed → badge "Voting ditutup", "Terima kasih!", total tetap tampil', closedOk && (await q('.live-badge span:last-child')) === 'Voting ditutup' && (await q('.live-headline')) === 'Terima kasih!' && (await q('.live-hint')) === 'Hasil akan diumumkan oleh panitia' && (await evaluate(`getComputedStyle(document.querySelector('.live-total-wrap')).display !== 'none'`)), await dump());
check('L10', 'closed → tidak ada persen/angka per pilihan / pemenang di layar', !/%|suara\b|Pilihan terbanyak|Seri/.test(txt), txt.replace(/\s+/g, ' ').slice(0, 300));
check('L11', 'closed → kedua figur tetap beranimasi', (await figMoving(4000)).every(Boolean));
await shot('L-02-closed');

fakeStatus = 'open';
await waitFor(`document.body.dataset.status === 'open'`, 5000);
check('L13', 'dibuka lagi → "Live", tanpa headline', (await q('.live-badge span:last-child')) === 'Live' && (await evaluate(`document.querySelector('.live-headline').hidden`)));

fakeStatus = 'draft';
const draftOk = await waitFor(`document.body.dataset.status === 'draft'`, 8000);
check('L16', 'draft → "Voting segera dimulai", total disembunyikan', draftOk && (await q('.live-headline')) === 'Voting segera dimulai' && (await evaluate(`getComputedStyle(document.querySelector('.live-total-wrap')).display === 'none'`)), await dump());
await shot('L-04-draft');

await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
await goto(`/live.html?s=${T}`);
await waitFor(`!!document.querySelector('.live-figure svg')`);
await sleep(300);
const mvr = await figMoving(2500);
check('L17b', 'reduced motion → figur diam (tanpa animasi)', !mvr[0] && !mvr[1], JSON.stringify(mvr));
await send('Emulation.setEmulatedMedia', { features: [] });

// Rasio layar: tanpa scroll, figur sejajar & cukup besar (≥ 35% tinggi layar)
fakeStatus = 'open';
await goto(`/live.html?s=${T}`);
await waitFor(`document.body.dataset.status === 'open'`, 5000);
for (const [w, hgt, name] of [[1920, 1080, '16x9'], [1024, 768, '4x3'], [2560, 1080, '21x9'], [1366, 768, '16x9-laptop']]) {
  await viewport(w, hgt);
  await sleep(400);
  const m = await evaluate(`(() => { const figs = [...document.querySelectorAll('.live-figure')].map(e => e.getBoundingClientRect()); const els = [...document.querySelectorAll('.live-side, .live-center')]; const over = els.some(e => e.scrollHeight > e.clientHeight + 1 || e.getBoundingClientRect().bottom > innerHeight + 1); return { fig: figs[0].height / innerHeight, over, docH: document.documentElement.scrollHeight, h: innerHeight, tops: figs.map(f => Math.round(f.top)) }; })()`);
  check('L18', `${name} ${w}x${hgt}: tanpa overflow, figur sejajar, ${(m.fig * 100).toFixed(0)}% tinggi`, !m.over && m.docH <= m.h && m.fig >= 0.35 && Math.abs(m.tops[0] - m.tops[1]) <= 1, JSON.stringify(m));
  await shot(`L-05-${name}`);
}

// Kursor hilang setelah 3 dtk diam
await sleep(3300);
check('L19', 'kursor & tombol operator hilang setelah 3 dtk diam', await evaluate(`document.body.classList.contains('is-idle')`));

check('L6', 'sepanjang tes: tidak ada request get_results / RPC admin dari layar', !requests.some((u) => /get_results|\/rpc\/admin_/.test(u)), requests.filter((u) => /rpc/.test(u)).join(', '));

// Slug salah
await send('Fetch.disable');
await goto(`/live.html?s=tidak-ada`);
check('L20', 'slug salah → pesan "tidak ditemukan"', await waitFor(`document.querySelector('.live-message')?.textContent.includes('tidak ditemukan')`));

console.log(`\nHASIL: ${pass} PASS, ${fail} FAIL. Screenshot: ${OUT}`);
ws.close();
edge.kill();
process.exit(fail ? 1 : 0);
