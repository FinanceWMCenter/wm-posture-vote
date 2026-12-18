-- 0006 — penanda reset sesi (AL-0016)
-- Sumber: docs/Migration.md. Append-only: jangan edit setelah dijalankan.
-- Masalah: HP menyimpan cache "sudah memilih" per sesi; setelah reset, HP tetap menolak vote walau
-- suaranya sudah dihapus di server. reset_count naik setiap reset → halaman vote membuang cache lama.
-- Publik boleh membaca (grant select tabel sudah ada); nilainya hanya hitungan, tidak membocorkan suara.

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
  delete from public.votes where session_id = p_session;   -- trigger menurunkan total_votes
  update public.vote_sessions set reset_count = reset_count + 1 where id = p_session;
  insert into public.admin_actions(action, session_id) values ('reset', p_session);
end $$;
