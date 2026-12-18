// E2E halaman vote (R-01..R-06, konsep satu QR AL-0019) lewat Chrome DevTools Protocol + Edge/Chrome headless, layar HP 390x844.
// Pakai: jalankan `npm run dev` dulu, lalu `npm run test:e2e:vote`.
// Variabel opsional: E2E_BASE (default http://localhost:5173), E2E_OUT (folder screenshot, default temp OS),
//                    BROWSER_PATH (default Edge di Windows).
// PERINGATAN: menambah ±3 suara uji ke sesi wm-posture-test (sesi test harus open). Reset lewat admin.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const BASE = process.env.E2E_BASE ?? 'http://localhost:5173';
const OUT = process.env.E2E_OUT ?? join(tmpdir(), 'wmpv-e2e');
const ENVF = '.env';
const EDGE = process.env.BROWSER_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9333;
// Profil unik per run: Edge headless run sebelumnya bisa masih mengunci folder profilnya (Windows EPERM).
const PROFILE = join(OUT, `edge-profile-${process.pid}`);
mkdirSync(OUT, { recursive: true });
for (const d of readdirSync(OUT)) if (d.startsWith('edge-profile')) try { rmSync(join(OUT, d), { recursive: true, force: true }); } catch { /* masih dikunci */ }

const env = Object.fromEntries(
  readFileSync(ENVF, 'utf8').split(/\r?\n/).map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)).filter(Boolean).map((m) => [m[1], m[2]]),
);
const totalOf = async (slug) => {
  const r = await fetch(`${env.VITE_SUPABASE_URL}/rest/v1/vote_sessions?select=total_votes&slug=eq.${slug}`, { headers: { apikey: env.VITE_SUPABASE_ANON_KEY } });
  return (await r.json())[0].total_votes;
};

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
const waitFor = async (expr, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await evaluate(expr)) return true; await sleep(100); } return false; };
const goto = async (path) => { await send('Page.navigate', { url: BASE + path }); await waitFor(`document.readyState === 'complete'`); };
const title = () => evaluate(`document.querySelector('.vote-title')?.textContent ?? ''`);
const shot = async (name) => { const { data } = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(OUT, `${name}.png`), Buffer.from(data, 'base64')); };
const clickText = (txt) => evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.includes(${JSON.stringify(txt)})); if (!b) return false; b.click(); return true; })()`);

await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
await send('Emulation.setFocusEmulationEnabled', { enabled: true });
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });

let pass = 0, fail = 0;
const check = (id, name, ok, detail = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name}${!ok ? ` — ${detail}` : ''}`); };
const T = 'wm-posture-test';
const requests = [];
listeners.push((m) => { if (m.method === 'Network.requestWillBeSent') requests.push(m.params.request.url); });
const pressed = () => evaluate(`[...document.querySelectorAll('button.option')].map(b => b.dataset.key + ':' + b.getAttribute('aria-pressed')).join(' ')`);
const sendDisabled = () => evaluate(`[...document.querySelectorAll('button')].find(x => x.textContent === 'Kirim pilihan')?.disabled ?? null`);
const countText = () => evaluate(`document.querySelector('.vote-count-num')?.textContent ?? ''`);
const figD = () => evaluate(`[...document.querySelectorAll('.option .fig path.fig-body:nth-of-type(3)')].map(p => p.getAttribute('d')).join('|')`);
const summaryLabel = () => evaluate(`document.querySelector('.option.is-summary .option-label')?.textContent ?? ''`);
const fmt = (n) => new Intl.NumberFormat('id-ID').format(n);

// E1 satu QR untuk semua: dua pilihan berfigur, belum ada yang terpilih, jumlah pemilih tampil
const t1 = await totalOf(T);
await goto(`/vote.html?s=${T}`);
await waitFor(`document.querySelector('.vote-title')?.textContent === 'Pilih salah satu'`);
const labels = await evaluate(`[...document.querySelectorAll('button.option .option-label')].map(x => x.textContent).join('|')`);
check('E1', 'link tunggal → "Pilih salah satu", 2 pilihan berfigur, Kirim nonaktif, jumlah = DB',
  labels === 'Saat badan membungkuk|Saat badan condong ke belakang' && (await evaluate(`document.querySelectorAll('button.option svg.fig').length`)) === 2 && (await sendDisabled()) === true && (await countText()) === fmt(t1),
  `${labels} kirim=${await sendDisabled()} count=${await countText()} db=${t1}`);
// Siklus animasi punya jeda diam (tegak/pose penuh ±1,8 dtk): tunggu perubahan maks. 4 dtk, jangan sampel sekali.
const d0 = await figD();
const moved = await waitFor(`[...document.querySelectorAll('.option .fig path.fig-body:nth-of-type(3)')].map(p => p.getAttribute('d')).join('|') !== ${JSON.stringify(d0)}`, 4000);
check('E1b', 'figur pilihan beranimasi di HP', moved && d0.includes('|'));
await shot('01-choose');

// E2 ketuk pilihan 1 lalu 2: hanya satu yang terpilih, Kirim aktif
await evaluate(`document.querySelector('button.option[data-key="bungkuk"]').click()`);
const p1 = await pressed();
await evaluate(`document.querySelector('button.option[data-key="belakang"]').click()`);
const p2 = await pressed();
check('E2', 'ketuk 1 → terpilih; ketuk 2 → pindah; Kirim aktif; animasi tidak dibangun ulang', p1 === 'bungkuk:true belakang:false' && p2 === 'bungkuk:false belakang:true' && (await sendDisabled()) === false, `${p1} / ${p2}`);
await shot('02-selected');
await evaluate(`document.querySelector('button.option[data-key="bungkuk"]').click()`);

// E3 Kirim ditekan 2x cepat → 1 suara (R-03), jumlah di HP ikut naik
const before = await totalOf(T);
await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent === 'Kirim pilihan'); b.click(); b.click(); })()`);
await waitFor(`document.querySelector('.vote-title')?.textContent === 'Terima kasih!'`);
await sleep(800);
const after = await totalOf(T);
check('E3', 'Kirim 2x cepat → "Terima kasih!", total +1 saja, pilihanmu = membungkuk', (await title()) === 'Terima kasih!' && after === before + 1 && (await summaryLabel()) === 'Saat badan membungkuk', `total ${before}→${after}`);
check('E3b', 'jumlah di HP langsung ikut suaramu', await waitFor(`document.querySelector('.vote-count-num')?.textContent === ${JSON.stringify(fmt(after))}`, 4000), `${await countText()} vs ${after}`);
await shot('03-recorded');

// E3c jumlah diperbarui otomatis (polling 10 dtk) saat orang lain memilih
await fetch(`${env.VITE_SUPABASE_URL}/rest/v1/rpc/cast_vote`, { method: 'POST', headers: { apikey: env.VITE_SUPABASE_ANON_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_slug: T, p_option_key: 'belakang', p_token: crypto.randomUUID() }) });
check('E3c', 'suara orang lain → jumlah di HP naik ≤ 12 dtk tanpa reload', await waitFor(`document.querySelector('.vote-count-num')?.textContent === ${JSON.stringify(fmt(after + 1))}`, 12500), await countText());

// E4 buka lagi → sudah memilih (cache)
await goto(`/vote.html?s=${T}`);
await waitFor(`!!document.querySelector('.vote-title')`);
check('E4', 'buka lagi → "Kamu sudah memilih" (membungkuk)', (await title()) === 'Kamu sudah memilih' && (await summaryLabel()) === 'Saat badan membungkuk');
await shot('04-already-voted');

// E5 cache dihapus, token tetap → server menolak suara kedua
await evaluate(`localStorage.removeItem('wmpv.votes')`);
await goto(`/vote.html?s=${T}`);
await waitFor(`document.querySelector('.vote-title')?.textContent === 'Pilih salah satu'`);
const b5 = await totalOf(T);
await evaluate(`document.querySelector('button.option[data-key="belakang"]').click()`);
await clickText('Kirim pilihan');
await waitFor(`document.querySelector('.vote-title')?.textContent === 'Kamu sudah memilih'`);
const a5 = await totalOf(T);
check('E5', 'tanpa cache lokal, server tetap menolak suara kedua (pilihan tetap membungkuk)', (await summaryLabel()) === 'Saat badan membungkuk' && a5 === b5, `total ${b5}→${a5}`);

// E6 sesi draft (R-04)
await goto(`/vote.html?s=wm-posture-live`);
await waitFor(`!!document.querySelector('.vote-title')`);
check('E6', 'sesi draft → "Voting belum dibuka"', (await title()) === 'Voting belum dibuka');
await shot('05-draft');

// E7 slug salah
await goto(`/vote.html?s=tidak-ada`);
await waitFor(`!!document.querySelector('.vote-title')`);
check('E7', 'slug salah → "Sesi tidak ditemukan"', (await title()) === 'Sesi tidak ditemukan');
await goto(`/vote.html`);
await waitFor(`!!document.querySelector('.vote-title')`);
check('E7b', 'tanpa parameter → "Sesi tidak ditemukan"', (await title()) === 'Sesi tidak ditemukan');

// E8 HP baru + tautan lama per pilihan (?o=) → pilihan itu sudah tertandai, tetap harus Kirim
await evaluate(`localStorage.clear()`);
await goto(`/vote.html?s=${T}&o=belakang`);
await waitFor(`document.querySelector('.vote-title')?.textContent === 'Pilih salah satu'`);
check('E8', 'tautan lama ?o=belakang → belakang tertandai, Kirim aktif (tidak terkirim otomatis)', (await pressed()) === 'bungkuk:false belakang:true' && (await sendDisabled()) === false);

// E8b BUG-002: cache dari sebelum reset (reset_count beda) diabaikan → bisa memilih lagi; cache yang cocok tetap dipakai
const rcRes = await fetch(`${env.VITE_SUPABASE_URL}/rest/v1/vote_sessions?select=reset_count&slug=eq.${T}`, { headers: { apikey: env.VITE_SUPABASE_ANON_KEY } });
const rc = (await rcRes.json())[0].reset_count;
await evaluate(`localStorage.setItem('wmpv.votes', JSON.stringify({ ${JSON.stringify(T)}: { o: 'bungkuk', r: ${rc + 1} } }))`);
await goto(`/vote.html?s=${T}`);
await waitFor(`!!document.querySelector('.vote-title')`);
check('E8b', 'BUG-002: cache reset_count lama → "Pilih salah satu" (bukan "sudah memilih")', (await title()) === 'Pilih salah satu', `reset_count ${rc}`);
await evaluate(`localStorage.setItem('wmpv.votes', JSON.stringify({ ${JSON.stringify(T)}: { o: 'bungkuk', r: ${rc} } }))`);
await goto(`/vote.html?s=${T}`);
await waitFor(`!!document.querySelector('.vote-title')`);
check('E8c', 'cache reset_count sama → tetap "Kamu sudah memilih"', (await title()) === 'Kamu sudah memilih');
await evaluate(`localStorage.removeItem('wmpv.votes')`);
await goto(`/vote.html?s=${T}`);
await waitFor(`document.querySelector('.vote-title')?.textContent === 'Pilih salah satu'`);

// E9 offline saat kirim → error + Coba lagi → berhasil 1x (R-05)
await evaluate(`document.querySelector('button.option[data-key="belakang"]').click()`);
const b9 = await totalOf(T);
await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
await clickText('Kirim pilihan');
await waitFor(`document.querySelector('.vote-title')?.textContent === 'Belum berhasil'`, 15000);
const offTxt = await evaluate(`document.querySelector('.vote-sub').textContent`);
check('E9', 'offline → "Belum berhasil" + pesan koneksi + tombol Coba lagi', (await title()) === 'Belum berhasil' && offTxt.startsWith('Koneksi bermasalah') && (await evaluate(`!![...document.querySelectorAll('button')].find(x => x.textContent === 'Coba lagi')`)), offTxt);
await shot('07-offline-error');
await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
await clickText('Coba lagi');
await waitFor(`document.querySelector('.vote-title')?.textContent === 'Terima kasih!'`);
await sleep(800);
const a9 = await totalOf(T);
check('E9b', 'Coba lagi setelah online → tercatat sekali (belakang)', (await title()) === 'Terima kasih!' && a9 === b9 + 1 && (await summaryLabel()) === 'Saat badan condong ke belakang', `total ${b9}→${a9}`);

// E10 tema gelap
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
await goto(`/vote.html?s=${T}`);
await waitFor(`!!document.querySelector('.vote-title')`);
await shot('08-dark-already');
check('E10', 'tema gelap tampil (sudah memilih)', (await title()) === 'Kamu sudah memilih');

// E11 halaman vote: tanpa Realtime, tanpa hasil per pilihan, tanpa RPC admin
const bad = requests.filter((u) => /\/realtime\/|get_results|\/rpc\/admin_/.test(u));
check('E11', 'tidak ada Realtime / get_results / RPC admin dari halaman vote', bad.length === 0, bad.join(', '));

console.log(`\nE2E VOTE: ${pass} PASS, ${fail} FAIL (screenshot: ${OUT})`);
ws.close(); edge.kill();
process.exit(fail ? 1 : 0);
