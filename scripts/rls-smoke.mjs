#!/usr/bin/env node
// Smoke test keamanan & perilaku dari KLIEN NYATA (publishable/anon key), seperti browser peserta.
//   npm run test:smoke            → hanya baca + RPC yang tidak menulis (aman kapan saja, juga saat acara)
//   npm run test:smoke -- --write → + 1 suara uji ke sesi test (bila open) dan ukur latensi Realtime (R-07)
// Butuh .env (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY) atau variabel lingkungan yang sama.
import { readFileSync, existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const TEST_SLUG = 'wm-posture-test';
const LIVE_SLUG = 'wm-posture-live';
const WRITE = process.argv.includes('--write');

function loadEnv() {
  const env = { ...process.env };
  if (existsSync('.env')) {
    for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !env[m[1]]) env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
    }
  }
  return env;
}

const env = loadEnv();
const URL_ = (env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '');
const KEY = env.VITE_SUPABASE_ANON_KEY ?? '';
if (!URL_.startsWith('https://') || KEY.length < 20) {
  console.error('VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY belum diisi (.env).');
  process.exit(2);
}
if (/^sb_secret_/.test(KEY) || /service_role/.test(Buffer.from(KEY.split('.')[1] ?? '', 'base64').toString())) {
  console.error('Key di .env adalah key RAHASIA. Pakai publishable/anon key.');
  process.exit(2);
}

const H = { apikey: KEY, 'Content-Type': 'application/json', Accept: 'application/json' };
async function rest(method, path, body) {
  const t0 = Date.now();
  const res = await fetch(`${URL_}/rest/v1/${path}`, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* bukan JSON */
  }
  return { status: res.status, ok: res.ok, json, ms: Date.now() - t0 };
}
const rpc = (fn, args) => rest('POST', `rpc/${fn}`, args);

let pass = 0;
let fail = 0;
let skip = 0;
function check(id, name, ok, detail = '') {
  if (ok) pass++;
  else fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name}${!ok && detail ? ` — ${detail}` : ''}`);
}
function skipped(id, name, why) {
  skip++;
  console.log(`SKIP ${id} ${name} — ${why}`);
}
const denied = (r) => !r.ok && r.json?.code === '42501';

// S01 baca sesi
const sessions = await rest('GET', 'vote_sessions?select=id,slug,status,is_test,total_votes&order=slug');
const bySlug = Object.fromEntries((sessions.json ?? []).map((s) => [s.slug, s]));
check('S01', 'anon bisa membaca vote_sessions (test & live ada)', sessions.ok && bySlug[TEST_SLUG] && bySlug[LIVE_SLUG], JSON.stringify(sessions.json));
const test = bySlug[TEST_SLUG];
const live = bySlug[LIVE_SLUG];

// S02 baca opsi
const opts = await rest('GET', `vote_options?select=key&session_id=eq.${test?.id}&order=sort_order`);
check('S02', 'anon bisa membaca vote_options', opts.ok && opts.json?.map((o) => o.key).join() === 'bungkuk,belakang', JSON.stringify(opts.json));

// S03–S07 akses yang harus ditolak
check('S03', 'baca votes ditolak', denied(await rest('GET', 'votes?select=id&limit=1')));
check('S04', 'insert votes langsung ditolak', denied(await rest('POST', 'votes', { session_id: test?.id, option_id: test?.id, voter_token: randomUUID() })));
check('S05', 'ubah total_votes ditolak', denied(await rest('PATCH', `vote_sessions?slug=eq.${TEST_SLUG}`, { total_votes: 999 })));
check('S06', 'baca admin_config ditolak', denied(await rest('GET', 'admin_config?select=id')));
check('S07', 'fn_admin_check tidak bisa dipanggil', denied(await rpc('fn_admin_check', { p_pass: 'x' })));

// S08 hasil per opsi hanya untuk admin (0007): get_results ditolak untuk publik di status apa pun
for (const s of [test, live].filter(Boolean)) {
  const r = await rpc('get_results', { p_slug: s.slug });
  check('S08', `get_results ${s.slug} (${s.status}) ditolak untuk publik`, denied(r), JSON.stringify(r.json));
}

// S09–S11 cast_vote yang tidak menulis
const nf = await rpc('cast_vote', { p_slug: 'tidak-ada-sesi', p_option_key: 'bungkuk', p_token: randomUUID() });
check('S09', 'cast_vote slug tak dikenal → not_found', nf.json?.result === 'not_found', JSON.stringify(nf.json));
const notOpen = [test, live].find((s) => s && s.status !== 'open');
if (notOpen) {
  const r = await rpc('cast_vote', { p_slug: notOpen.slug, p_option_key: 'bungkuk', p_token: randomUUID() });
  check('S10', `cast_vote ke sesi ${notOpen.status} → not_open`, r.json?.result === 'not_open' && r.json?.status === notOpen.status, JSON.stringify(r.json));
} else skipped('S10', 'cast_vote ke sesi tidak open', 'semua sesi sedang open');
if (test?.status === 'open') {
  const r = await rpc('cast_vote', { p_slug: TEST_SLUG, p_option_key: 'xxx', p_token: randomUUID() });
  check('S11', 'cast_vote opsi salah → invalid_option', r.json?.result === 'invalid_option', JSON.stringify(r.json));
} else skipped('S11', 'cast_vote opsi salah', 'sesi test tidak open');

// S12 passphrase salah
const bad = await rpc('admin_login_check', { p_pass: 'passphrase-salah-smoke' });
check('S12', 'passphrase admin salah ditolak dengan delay ≥ 0,9 dtk', !bad.ok && bad.json?.code === '28000' && bad.ms >= 900, `status=${bad.status} code=${bad.json?.code} ms=${bad.ms}`);

// S16 tabel data admin (0008) butuh passphrase; kolom kode perangkat tidak pernah ada
for (const [fn, args] of [['admin_list_votes', { p_limit: 10, p_offset: 0 }], ['admin_list_actions', { p_limit: 10 }]]) {
  const r = await rpc(fn, { p_pass: `salah-${randomUUID()}`, p_session: test?.id, ...args });
  check('S16', `${fn} dengan passphrase salah ditolak (28000)`, !r.ok && r.json?.code === '28000', `status=${r.status} code=${r.json?.code}`);
}

// S13 Realtime tersambung (+ S14/S15 bila --write)
const client = createClient(URL_, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const events = [];
const channel = client
  .channel(`smoke-${Date.now()}`)
  .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'vote_sessions', filter: `id=eq.${test?.id}` }, (p) =>
    events.push({ at: Date.now(), row: p.new }),
  );
const subStatus = await new Promise((resolve) => {
  const t = setTimeout(() => resolve('TIMEOUT'), 10_000);
  channel.subscribe((st) => {
    if (st === 'SUBSCRIBED' || st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') {
      clearTimeout(t);
      resolve(st);
    }
  });
});
check('S13', 'Realtime vote_sessions tersambung (SUBSCRIBED)', subStatus === 'SUBSCRIBED', subStatus);

if (WRITE && test?.status === 'open' && subStatus === 'SUBSCRIBED') {
  await new Promise((r) => setTimeout(r, 1000)); // beri waktu replikasi siap
  const token = randomUUID();
  const before = (await rest('GET', `vote_sessions?select=total_votes&slug=eq.${TEST_SLUG}`)).json?.[0]?.total_votes;
  const t0 = Date.now();
  const first = await rpc('cast_vote', { p_slug: TEST_SLUG, p_option_key: 'bungkuk', p_token: token });
  const ev = await new Promise((resolve) => {
    const deadline = Date.now() + 5000;
    const tick = () => {
      const e = events.find((x) => x.row?.total_votes === before + 1);
      if (e) return resolve(e);
      if (Date.now() > deadline) return resolve(null);
      setTimeout(tick, 25);
    };
    tick();
  });
  const latency = ev ? ev.at - t0 : null;
  check('S14', `cast_vote recorded + event Realtime total ${before}→${before + 1} < 2 dtk (${latency ?? '-'} ms)`, first.json?.result === 'recorded' && latency !== null && latency < 2000, JSON.stringify(first.json));
  const second = await rpc('cast_vote', { p_slug: TEST_SLUG, p_option_key: 'belakang', p_token: token });
  const after = (await rest('GET', `vote_sessions?select=total_votes&slug=eq.${TEST_SLUG}`)).json?.[0]?.total_votes;
  check('S15', 'token sama → already_voted (bungkuk), total tidak bertambah', second.json?.result === 'already_voted' && second.json?.option === 'bungkuk' && after === before + 1, `${JSON.stringify(second.json)} total=${after}`);
  console.log(`CATATAN: 1 suara uji ditambahkan ke ${TEST_SLUG}. Reset lewat admin bila perlu.`);
} else if (WRITE) {
  skipped('S14-15', 'vote uji + latensi Realtime', test?.status !== 'open' ? 'sesi test tidak open' : 'Realtime tidak tersambung');
}

await client.removeChannel(channel);
console.log(`\nSMOKE: ${pass} PASS, ${fail} FAIL, ${skip} SKIP${WRITE ? ' (mode --write)' : ''}`);
process.exit(fail > 0 ? 1 : 0);
