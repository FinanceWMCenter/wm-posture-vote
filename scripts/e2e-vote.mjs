// E2E halaman vote (R-01..R-06) lewat Chrome DevTools Protocol + Edge/Chrome headless, layar HP 390x844.
// Pakai: jalankan `npm run dev` dulu, lalu `npm run test:e2e:vote`.
// Variabel opsional: E2E_BASE (default http://localhost:5173), E2E_OUT (folder screenshot, default temp OS),
//                    BROWSER_PATH (default Edge di Windows).
// PERINGATAN: menambah ±2 suara uji ke sesi wm-posture-test (sesi test harus open). Reset lewat admin.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const BASE = process.env.E2E_BASE ?? 'http://localhost:5173';
const OUT = process.env.E2E_OUT ?? join(tmpdir(), 'wmpv-e2e');
const ENVF = '.env';
const EDGE = process.env.BROWSER_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PORT = 9333;
const PROFILE = join(OUT, 'edge-profile');
mkdirSync(OUT, { recursive: true });
rmSync(PROFILE, { recursive: true, force: true });

const env = Object.fromEntries(
  readFileSync(ENVF, 'utf8').split(/\r?\n/).map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)).filter(Boolean).map((m) => [m[1], m[2]]),
);
const totalOf = async (slug) => {
  const r = await fetch(`${env.VITE_SUPABASE_URL}/rest/v1/vote_sessions?select=total_votes&slug=eq.${slug}`, { headers: { apikey: env.VITE_SUPABASE_ANON_KEY } });
  return (await r.json())[0].total_votes;
};

const edge = spawn(EDGE, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '--no-first-run', '--disable-gpu', 'about:blank'], { stdio: 'ignore' });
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
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });

let pass = 0, fail = 0;
const check = (id, name, ok, detail = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name}${!ok ? ` — ${detail}` : ''}`); };
const T = 'wm-posture-test';

// E1 pilih dari QR kiri
await goto(`/vote.html?s=${T}&o=bungkuk`);
await waitFor(`!!document.querySelector('.vote-title')`);
check('E1', 'QR kiri → konfirmasi "Saat badan membungkuk"', (await title()) === 'Konfirmasi pilihanmu' && (await evaluate(`document.querySelector('.choice-label').textContent`)) === 'Saat badan membungkuk');
await shot('01-choose-bungkuk');

// E2 ganti pilihan sebelum kirim (R-06)
await clickText('Pilih Saat badan condong');
check('E2', '"Bukan ini?" mengganti ke belakang', (await evaluate(`document.querySelector('.choice').dataset.slot`)) === '2');
await shot('02-choose-belakang');
await clickText('Pilih Saat badan membungkuk');

// E3 Kirim ditekan 2x cepat → 1 suara (R-03)
const before = await totalOf(T);
await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent === 'Kirim pilihan'); b.click(); b.click(); })()`);
await waitFor(`document.querySelector('.vote-title')?.textContent === 'Terima kasih!'`);
await sleep(800);
const after = await totalOf(T);
check('E3', 'Kirim 2x cepat → "Terima kasih!", total +1 saja', (await title()) === 'Terima kasih!' && after === before + 1, `total ${before}→${after}`);
await shot('03-recorded');

// E4 reload → sudah memilih (cache)
await goto(`/vote.html?s=${T}&o=belakang`);
await waitFor(`!!document.querySelector('.vote-title')`);
check('E4', 'scan ulang QR kanan → "Kamu sudah memilih" (bungkuk)', (await title()) === 'Kamu sudah memilih' && (await evaluate(`document.querySelector('.choice-label').textContent`)) === 'Saat badan membungkuk');
await shot('04-already-voted');

// E5 cache pilihan dihapus, token tetap → server menolak (already_voted)
await evaluate(`localStorage.removeItem('wmpv.votes')`);
await goto(`/vote.html?s=${T}&o=belakang`);
await waitFor(`document.querySelector('.vote-title')?.textContent === 'Konfirmasi pilihanmu'`);
await clickText('Kirim pilihan');
await waitFor(`document.querySelector('.vote-title')?.textContent === 'Kamu sudah memilih'`);
const after5 = await totalOf(T);
check('E5', 'tanpa cache lokal, server tetap menolak suara kedua (opsi tetap bungkuk)', (await title()) === 'Kamu sudah memilih' && (await evaluate(`document.querySelector('.choice-label').textContent`)) === 'Saat badan membungkuk' && after5 === after, `total ${after}→${after5}`);

// E6 sesi draft (R-04)
await goto(`/vote.html?s=wm-posture-live&o=bungkuk`);
await waitFor(`!!document.querySelector('.vote-title')`);
check('E6', 'sesi draft → "Voting belum dibuka"', (await title()) === 'Voting belum dibuka');
await shot('05-draft');

// E7 slug salah
await goto(`/vote.html?s=tidak-ada&o=bungkuk`);
await waitFor(`!!document.querySelector('.vote-title')`);
check('E7', 'slug salah → "Sesi tidak ditemukan"', (await title()) === 'Sesi tidak ditemukan');
await goto(`/vote.html`);
await waitFor(`!!document.querySelector('.vote-title')`);
check('E7b', 'tanpa parameter → "Sesi tidak ditemukan"', (await title()) === 'Sesi tidak ditemukan');

// E8 HP baru (storage bersih), tanpa o → dua tombol
await evaluate(`localStorage.clear()`);
await goto(`/vote.html?s=${T}`);
await waitFor(`!!document.querySelector('.vote-title')`);
check('E8', 'param o kosong → "Pilih salah satu" dengan 2 tombol', (await title()) === 'Pilih salah satu' && (await evaluate(`document.querySelectorAll('.choice-button').length`)) === 2);
await shot('06-choose-list');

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
await clickText('Saat badan condong');
await waitFor(`document.querySelector('.vote-title')?.textContent === 'Konfirmasi pilihanmu'`);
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
await clickText('Coba lagi'); // tidak ada tombol; aman
await sleep(800);
const a9 = await totalOf(T);
check('E9b', 'Coba lagi setelah online → tercatat sekali (belakang)', (await title()) === 'Terima kasih!' && a9 === b9 + 1 && (await evaluate(`document.querySelector('.choice-label').textContent`)) === 'Saat badan condong ke belakang', `total ${b9}→${a9}`);

// E10 tema gelap
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
await goto(`/vote.html?s=${T}&o=bungkuk`);
await waitFor(`!!document.querySelector('.vote-title')`);
await shot('08-dark-already');
check('E10', 'tema gelap tampil (sudah memilih)', (await title()) === 'Kamu sudah memilih');

console.log(`\nE2E VOTE: ${pass} PASS, ${fail} FAIL (screenshot: ${OUT})`);
ws.close(); edge.kill();
process.exit(fail ? 1 : 0);
