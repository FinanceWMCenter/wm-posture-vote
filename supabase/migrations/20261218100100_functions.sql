-- 0002 — triggers, vote & admin functions
-- Sumber: docs/Migration.md (AL-0002). Append-only: jangan edit setelah dijalankan.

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
