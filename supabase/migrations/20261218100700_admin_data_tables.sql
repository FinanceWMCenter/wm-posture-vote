-- 0008 — tabel data untuk halaman admin (AL-0025)
-- Sumber: docs/Migration.md. Append-only: jangan edit setelah dijalankan.
-- Dua RPC baru, sama-sama dijaga passphrase (fn_admin_check) seperti RPC admin lain:
--   admin_list_votes   : daftar suara satu sesi (no urut, waktu, pilihan, asli/simulasi). TANPA voter_token
--                        (kode perangkat tidak pernah keluar dari DB).
--   admin_list_actions : riwayat aksi admin satu sesi (buka/tutup, reset, simulasi).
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
