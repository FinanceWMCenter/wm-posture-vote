# Migration — WM Posture Vote

> Versi desain: AL-0002 (vote lewat RPC `cast_vote` + kode perangkat; reveal saat `closed`). Blok di bawah belum pernah dijalankan saat ditulis.

## Aturan
1. File SQL ditaruh di `supabase/migrations/` dengan nama `YYYYMMDDHHMMSS_nama.sql`. Isi blok di bawah ke file masing-masing.
2. **Append-only**: migration yang sudah dijalankan tidak boleh diedit. Perubahan = migration baru.
3. Setiap migration: tulis di Audit-log.md (ID, tujuan, risiko, hasil tes), update Schema.md dan RLS-Policies.md bila relevan.
4. Cara jalan: `supabase link` lalu `supabase db push`, **atau** tempel SQL berurutan di Supabase SQL Editor (catat urutan di Audit-log).
5. Setiap migration punya catatan rollback manual.

## Langkah manual di dashboard (bukan SQL) — dicatat di Audit-log
- [ ] SQL Editor → set passphrase admin (sekali, jangan masuk repo):
  `insert into public.admin_config(id, passphrase_hash) values (1, extensions.crypt('GANTI-PASSPHRASE-PANJANG', extensions.gen_salt('bf'))) on conflict (id) do update set passphrase_hash = excluded.passphrase_hash;`
- [ ] Database → Publications: pastikan `vote_sessions` ada di `supabase_realtime` (migration 0004 melakukannya).
- [ ] Salin **Project URL** dan **publishable key** (`sb_publishable_…`, pengganti anon key) ke `.env` lokal / GitHub Actions variables (`VITE_SUPABASE_ANON_KEY`). **Jangan** salin `service_role` / `sb_secret_…`.
- [ ] Project Settings → API Keys → **Disable legacy API keys** (aplikasi tidak memakai JWT anon/service_role lama; KR-09).

Tidak perlu: Anonymous sign-ins, pengaturan rate limit Auth.

---

## 0001 — core tables
```sql
create extension if not exists pgcrypto with schema extensions;

create type public.session_status as enum ('draft','open','closed');

create table public.vote_sessions (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique check (slug ~ '^[a-z0-9-]{3,40}$'),
  title       text not null,
  question    text not null,
  status      public.session_status not null default 'draft',
  is_test     boolean not null default false,
  total_votes int not null default 0 check (total_votes >= 0),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.vote_options (
  id          uuid primary key default gen_random_uuid(),
  session_id  uuid not null references public.vote_sessions(id) on delete cascade,
  key         text not null check (key ~ '^[a-z0-9_-]{2,30}$'),
  label       text not null,
  description text,
  sort_order  int not null default 0,
  unique (session_id, key),
  unique (id, session_id)
);

create table public.votes (
  id           uuid primary key default gen_random_uuid(),
  session_id   uuid not null,
  option_id    uuid not null,
  voter_token  uuid not null,
  is_simulated boolean not null default false,
  created_at   timestamptz not null default now(),
  constraint votes_option_fk foreign key (option_id, session_id)
    references public.vote_options (id, session_id) on delete cascade,
  constraint votes_one_per_device unique (session_id, voter_token)
);
create index votes_session_option_idx on public.votes (session_id, option_id);

create table public.admin_config (
  id              int primary key check (id = 1),
  passphrase_hash text not null
);

create table public.admin_actions (
  id         bigint generated always as identity primary key,
  action     text not null,
  session_id uuid,
  payload    jsonb,
  created_at timestamptz not null default now()
);
```
Rollback: `drop table` urutan terbalik (admin_actions, admin_config, votes, vote_options, vote_sessions), lalu `drop type public.session_status;`.

## 0002 — triggers, vote & admin functions
```sql
-- total_votes: trigger per-statement (1 UPDATE per statement, hemat event Realtime)
create or replace function public.fn_votes_total_ins()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.vote_sessions s
     set total_votes = s.total_votes + n.cnt
    from (select session_id, count(*)::int as cnt from new_rows group by session_id) n
   where s.id = n.session_id;
  return null;
end $$;

create trigger trg_votes_total_ins
after insert on public.votes
referencing new table as new_rows
for each statement execute function public.fn_votes_total_ins();

create or replace function public.fn_votes_total_del()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.vote_sessions s
     set total_votes = greatest(s.total_votes - d.cnt, 0)
    from (select session_id, count(*)::int as cnt from old_rows group by session_id) d
   where s.id = d.session_id;
  return null;
end $$;

create trigger trg_votes_total_del
after delete on public.votes
referencing old table as old_rows
for each statement execute function public.fn_votes_total_del();

-- vote publik
create or replace function public.cast_vote(p_slug text, p_option_key text, p_token uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_session_id uuid;
  v_status     public.session_status;
  v_option_id  uuid;
  v_existing   text;
begin
  if p_token is null then
    return jsonb_build_object('result', 'invalid_option');
  end if;

  select id, status into v_session_id, v_status
    from public.vote_sessions where slug = p_slug;
  if not found then
    return jsonb_build_object('result', 'not_found');
  end if;

  -- sudah pernah vote? (dicek sebelum status, agar tetap tampil "sudah memilih")
  select o.key into v_existing
    from public.votes v join public.vote_options o on o.id = v.option_id
   where v.session_id = v_session_id and v.voter_token = p_token;
  if found then
    return jsonb_build_object('result', 'already_voted', 'option', v_existing);
  end if;

  if v_status <> 'open' then
    return jsonb_build_object('result', 'not_open', 'status', v_status);
  end if;

  select id into v_option_id
    from public.vote_options where session_id = v_session_id and key = p_option_key;
  if v_option_id is null then
    return jsonb_build_object('result', 'invalid_option');
  end if;

  insert into public.votes(session_id, option_id, voter_token)
  values (v_session_id, v_option_id, p_token)
  on conflict (session_id, voter_token) do nothing;

  if not found then
    -- dua request bersamaan dari HP yang sama: yang kalah membaca vote pemenang
    select o.key into v_existing
      from public.votes v join public.vote_options o on o.id = v.option_id
     where v.session_id = v_session_id and v.voter_token = p_token;
    return jsonb_build_object('result', 'already_voted', 'option', v_existing);
  end if;

  return jsonb_build_object('result', 'recorded', 'option', p_option_key);
end $$;

-- hasil publik: hanya bila sesi closed
create or replace function public.get_results(p_slug text)
returns table(option_key text, label text, sort_order int, vote_count int)
language sql stable security definer set search_path = public as $$
  select o.key, o.label, o.sort_order, count(v.id)::int
    from public.vote_sessions s
    join public.vote_options o on o.session_id = s.id
    left join public.votes v on v.option_id = o.id
   where s.slug = p_slug and s.status = 'closed'
   group by o.id
   order by o.sort_order;
$$;

-- internal: validasi passphrase
create or replace function public.fn_admin_check(p_pass text)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v_hash text;
begin
  select passphrase_hash into v_hash from public.admin_config where id = 1;
  if v_hash is null or p_pass is null or crypt(p_pass, v_hash) <> v_hash then
    perform pg_sleep(1);
    raise exception 'unauthorized' using errcode = '28000';
  end if;
end $$;

create or replace function public.admin_login_check(p_pass text)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.fn_admin_check(p_pass);
  return true;
end $$;

create or replace function public.admin_set_status(p_pass text, p_session uuid, p_status public.session_status)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.fn_admin_check(p_pass);
  update public.vote_sessions set status = p_status, updated_at = now() where id = p_session;
  if not found then raise exception 'session not found'; end if;
  insert into public.admin_actions(action, session_id, payload)
  values ('set_status', p_session, jsonb_build_object('status', p_status));
end $$;

create or replace function public.admin_reset_session(p_pass text, p_session uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v_status public.session_status; v_test boolean;
begin
  perform public.fn_admin_check(p_pass);
  select status, is_test into v_status, v_test from public.vote_sessions where id = p_session;
  if not found then raise exception 'session not found'; end if;
  if v_test is not true and v_status = 'open' then
    raise exception 'sesi live yang sedang open tidak boleh di-reset; tutup dulu';
  end if;
  delete from public.votes where session_id = p_session;   -- trigger menurunkan total_votes
  insert into public.admin_actions(action, session_id) values ('reset', p_session);
end $$;

create or replace function public.admin_simulate_votes(p_pass text, p_session uuid, p_option_key text, p_count int)
returns int language plpgsql security definer set search_path = public, extensions as $$
declare v_test boolean; v_opt uuid; v_n int;
begin
  perform public.fn_admin_check(p_pass);
  select is_test into v_test from public.vote_sessions where id = p_session;
  if v_test is distinct from true then raise exception 'simulasi hanya untuk sesi test'; end if;
  select id into v_opt from public.vote_options where session_id = p_session and key = p_option_key;
  if v_opt is null then raise exception 'option not found'; end if;
  if p_count is null or p_count < 1 or p_count > 500 then raise exception 'count harus 1..500'; end if;
  insert into public.votes(session_id, option_id, voter_token, is_simulated)
  select p_session, v_opt, gen_random_uuid(), true from generate_series(1, p_count);
  get diagnostics v_n = row_count;
  insert into public.admin_actions(action, session_id, payload)
  values ('simulate', p_session, jsonb_build_object('option', p_option_key, 'count', v_n));
  return v_n;
end $$;

create or replace function public.admin_get_results(p_pass text, p_session uuid)
returns table(option_key text, label text, sort_order int, vote_count int)
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.fn_admin_check(p_pass);
  return query
    select o.key, o.label, o.sort_order, count(v.id)::int
      from public.vote_options o
      left join public.votes v on v.option_id = o.id
     where o.session_id = p_session
     group by o.id
     order by o.sort_order;
end $$;
```
Rollback: drop trigger `trg_votes_total_ins`, `trg_votes_total_del`; drop semua fungsi di atas.

## 0003 — RLS, policy, grant
```sql
alter table public.vote_sessions enable row level security;
alter table public.vote_options  enable row level security;
alter table public.votes         enable row level security;
alter table public.admin_config  enable row level security;
alter table public.admin_actions enable row level security;

revoke all on public.vote_sessions, public.vote_options, public.votes,
              public.admin_config, public.admin_actions
  from anon, authenticated;

-- pengaman bila "Grant API access to new tables automatically" dimatikan (idempoten)
grant usage on schema public to anon, authenticated;
grant select on public.vote_sessions, public.vote_options to anon, authenticated;

create policy sessions_read on public.vote_sessions for select to anon, authenticated using (true);
create policy options_read  on public.vote_options  for select to anon, authenticated using (true);
-- votes, admin_config, admin_actions: tanpa grant & tanpa policy → tertutup.

-- fungsi internal: tutup total (Supabase memberi EXECUTE default ke anon/authenticated)
revoke execute on function public.fn_admin_check(text)  from public, anon, authenticated;
revoke execute on function public.fn_votes_total_ins()  from public, anon, authenticated;
revoke execute on function public.fn_votes_total_del()  from public, anon, authenticated;

-- RPC publik & admin: hanya role aplikasi
revoke execute on function public.cast_vote(text, text, uuid)                       from public;
revoke execute on function public.get_results(text)                                 from public;
revoke execute on function public.admin_login_check(text)                           from public;
revoke execute on function public.admin_set_status(text, uuid, public.session_status) from public;
revoke execute on function public.admin_reset_session(text, uuid)                   from public;
revoke execute on function public.admin_simulate_votes(text, uuid, text, int)       from public;
revoke execute on function public.admin_get_results(text, uuid)                     from public;

grant execute on function public.cast_vote(text, text, uuid)                        to anon, authenticated;
grant execute on function public.get_results(text)                                  to anon, authenticated;
grant execute on function public.admin_login_check(text)                            to anon, authenticated;
grant execute on function public.admin_set_status(text, uuid, public.session_status) to anon, authenticated;
grant execute on function public.admin_reset_session(text, uuid)                    to anon, authenticated;
grant execute on function public.admin_simulate_votes(text, uuid, text, int)        to anon, authenticated;
grant execute on function public.admin_get_results(text, uuid)                      to anon, authenticated;
```
Rollback: `drop policy ...`; grant ulang sesuai kebutuhan (jangan menonaktifkan RLS di produksi tanpa alasan).
Setelah migration ini: jalankan tes keamanan (RLS-Policies.md §5).

## 0004 — realtime & seed
```sql
alter publication supabase_realtime add table public.vote_sessions;

with s as (
  insert into public.vote_sessions(slug, title, question, status, is_test)
  values
    ('wm-posture-test', 'WM Posture Vote (TEST)', '{{PERTANYAAN_VOTING}}', 'open',  true),
    ('wm-posture-live', 'WM Posture Vote',        '{{PERTANYAAN_VOTING}}', 'draft', false)
  returning id
)
insert into public.vote_options(session_id, key, label, sort_order)
select s.id, o.key, o.label, o.ord
from s
cross join (values
  ('bungkuk',  'Saat badan membungkuk',          1),
  ('belakang', 'Saat badan condong ke belakang', 2)
) as o(key, label, ord);
```
Rollback: `delete from public.vote_sessions where slug in ('wm-posture-test','wm-posture-live');` dan `alter publication supabase_realtime drop table public.vote_sessions;`.
Setelah materi diterima: update teks `question` lewat migration baru (lihat 0005).

## 0005 — teks pertanyaan voting (AL-0013)
```sql
update public.vote_sessions
set question = 'Kapan punggungmu paling sering terasa pegal?'
where slug in ('wm-posture-test', 'wm-posture-live')
  and question = '{{PERTANYAAN_VOTING}}';
```
Hanya data (tanpa perubahan skema/policy). Memicu satu event Realtime UPDATE per sesi (status & total tidak berubah; layar live mengabaikan).
Rollback: `update public.vote_sessions set question = '{{PERTANYAAN_VOTING}}' where slug in ('wm-posture-test','wm-posture-live');`

## 0006 — reset_count: HP bisa vote lagi setelah reset (AL-0016, BUG-002)
```sql
alter table public.vote_sessions
  add column reset_count integer not null default 0 check (reset_count >= 0);

create or replace function public.admin_reset_session(p_pass text, p_session uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v_status public.session_status; v_test boolean;
begin
  perform public.fn_admin_check(p_pass);
  select status, is_test into v_status, v_test from public.vote_sessions where id = p_session;
  if not found then raise exception 'session not found'; end if;
  if v_test is not true and v_status = 'open' then
    raise exception 'sesi live yang sedang open tidak boleh di-reset; tutup dulu';
  end if;
  delete from public.votes where session_id = p_session;
  update public.vote_sessions set reset_count = reset_count + 1 where id = p_session;
  insert into public.admin_actions(action, session_id) values ('reset', p_session);
end $$;
```
Kolom baru ikut grant SELECT tabel `vote_sessions` yang sudah ada (anon boleh baca, tidak boleh ubah); `create or replace` mempertahankan ACL fungsi (EXECUTE anon/authenticated, tanpa public). Tidak ada policy baru. Reset via SQL manual juga wajib `update … set reset_count = reset_count + 1`.
Rollback: jalankan ulang definisi `admin_reset_session` dari 0002 (tanpa baris `update … reset_count`), lalu `alter table public.vote_sessions drop column reset_count;`. Frontend lama tetap jalan tanpa kolom ini hanya bila `SESSION_COLS` dikembalikan.

## 0007 — hasil per opsi hanya untuk admin (AL-0020, keputusan AL-0019)
```sql
revoke execute on function public.get_results(text) from anon, authenticated;
```
Konsep baru: tidak ada reveal publik; HP & layar besar hanya menampilkan `total_votes`. Hasil per opsi hanya lewat `admin_get_results` (passphrase). Fungsi `get_results` dipertahankan (tanpa grant publik). Tidak ada perubahan tabel/policy.
Rollback: `grant execute on function public.get_results(text) to anon, authenticated;` (hanya bila reveal publik dikembalikan; frontend sekarang tidak memanggilnya).

## 0008 — tabel data admin: daftar suara + riwayat (AL-0025)
```sql
-- Tabel votes & admin_actions tetap tertutup total untuk publik (tanpa grant), tidak masuk Realtime.

create or replace function public.admin_list_votes(p_pass text, p_session uuid, p_limit int default 1000, p_offset int default 0)
returns table(vote_no bigint, created_at timestamptz, option_key text, label text, sort_order int, is_simulated boolean)
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.fn_admin_check(p_pass);
  if p_limit is null or p_limit < 1 or p_limit > 5000 then raise exception 'limit harus 1..5000'; end if;
  if p_offset is null or p_offset < 0 then raise exception 'offset harus >= 0'; end if;
  -- vote_no = urutan masuk (1 = paling awal); hasil diurutkan terbaru dulu.
  return query
    select x.n, x.t, x.k, x.l, x.so, x.sim
      from (
        select row_number() over (order by v.created_at, v.id) as n,
               v.created_at as t, o.key as k, o.label as l, o.sort_order as so, v.is_simulated as sim
          from public.votes v
          join public.vote_options o on o.id = v.option_id
         where v.session_id = p_session
      ) x
     order by x.n desc
     limit p_limit offset p_offset;
end $$;

create or replace function public.admin_list_actions(p_pass text, p_session uuid, p_limit int default 50)
returns table(created_at timestamptz, action text, payload jsonb)
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform public.fn_admin_check(p_pass);
  if p_limit is null or p_limit < 1 or p_limit > 200 then raise exception 'limit harus 1..200'; end if;
  return query
    select a.created_at, a.action, a.payload
      from public.admin_actions a
     where a.session_id = p_session
     order by a.id desc
     limit p_limit;
end $$;

revoke execute on function public.admin_list_votes(text, uuid, int, int) from public;
revoke execute on function public.admin_list_actions(text, uuid, int)    from public;
grant  execute on function public.admin_list_votes(text, uuid, int, int) to anon, authenticated;
grant  execute on function public.admin_list_actions(text, uuid, int)    to anon, authenticated;
```
Dua RPC baru berpassphrase (pola sama dengan RPC admin lain). `admin_list_votes` sengaja **tidak** mengembalikan `voter_token` (kode perangkat tidak pernah keluar dari DB). Tidak ada perubahan tabel/policy/Realtime. Urutan `vote_no`: `created_at` lalu `id` (suara simulasi satu batch punya waktu sama → urutannya stabil tapi acak di dalam batch).
Rollback: `drop function public.admin_list_votes(text, uuid, int, int); drop function public.admin_list_actions(text, uuid, int);` (kartu tabel di admin lalu menampilkan "Gagal memuat tabel").

## File migration
| Blok | File |
|---|---|
| 0001 | `supabase/migrations/20261218100000_core_tables.sql` |
| 0002 | `supabase/migrations/20261218100100_functions.sql` |
| 0003 | `supabase/migrations/20261218100200_rls_grants.sql` |
| 0004 | `supabase/migrations/20261218100300_realtime_seed.sql` |
| 0005 | `supabase/migrations/20261218100400_question_text.sql` |
| 0006 | `supabase/migrations/20261218100500_reset_count.sql` |
| 0007 | `supabase/migrations/20261218100600_results_admin_only.sql` |
| 0008 | `supabase/migrations/20261218100700_admin_data_tables.sql` |

File dibuat otomatis dari blok SQL di dokumen ini (isi identik) dan sudah diuji di Postgres 18 lokal dengan shim role/default privileges ala Supabase (AL-0004).

## Urutan eksekusi & verifikasi cepat
1. SQL Editor: jalankan 0001 → 0002 → 0003 → 0004 → 0005 → 0006 → 0007 → 0008 (satu file per Run), lalu langkah manual dashboard (passphrase).
2. Verifikasi: `select slug, status, total_votes from public.vote_sessions;` → 2 baris, total 0; `select count(*) from public.vote_options;` = 4.
3. Jalankan `supabase/checks/security_tests.sql` → muncul pesan (berbentuk error, disengaja) `HASIL TES KEAMANAN: 22 PASS, 0 FAIL`.
4. Fungsi admin dengan passphrase benar diverifikasi lewat UI admin (P6).
