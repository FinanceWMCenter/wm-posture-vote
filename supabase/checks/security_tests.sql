-- Tes keamanan & perilaku RPC (RLS-Policies.md §5) — WM Posture Vote.
-- Jalankan SEKALIGUS sebagai satu skrip di Supabase SQL Editor (atau psql). Semua perubahan di-ROLLBACK.
-- Hasil: skrip SELALU berakhir dengan satu pesan error berisi ringkasan, mis.
--   "HASIL TES KEAMANAN: 22 PASS, 0 FAIL"  → lulus
--   "HASIL TES KEAMANAN: 17 PASS, 2 FAIL → gagal: 01 06" → tidak lulus
-- Error itu disengaja agar semua data uji dibatalkan. Detail per tes muncul sebagai NOTICE/WARNING di psql.
-- Tidak menyentuh passphrase admin. Butuh seed 0004 (wm-posture-test & wm-posture-live).

begin;

do $$
declare
  v_fail   int := 0;
  v_failed text := '';
  v_pass   int := 0;
  v        jsonb;
  v_n      int;
  v_before int;
  v_after  int;
  v_t0     timestamptz;
  v_tok1   uuid := gen_random_uuid();
  v_tok2   uuid := gen_random_uuid();
begin
  -- Siapkan kondisi (sebagai pemilik): test = open, live = draft. Di-rollback di akhir.
  update public.vote_sessions set status = 'open'  where slug = 'wm-posture-test';
  update public.vote_sessions set status = 'draft' where slug = 'wm-posture-live';

  set local role anon;

  -- 1. anon tidak bisa baca votes
  begin
    perform count(*) from public.votes;
    raise warning 'FAIL 01: anon bisa membaca votes'; v_fail := v_fail + 1; v_failed := v_failed || ' 01';
  exception when insufficient_privilege then
    raise notice 'PASS 01: anon tidak bisa membaca votes'; v_pass := v_pass + 1;
  end;

  -- 2. anon tidak bisa insert votes langsung
  begin
    insert into public.votes(session_id, option_id, voter_token)
    select s.id, o.id, gen_random_uuid()
      from public.vote_sessions s join public.vote_options o on o.session_id = s.id
     where s.slug = 'wm-posture-test' limit 1;
    raise warning 'FAIL 02: anon bisa insert votes langsung'; v_fail := v_fail + 1; v_failed := v_failed || ' 02';
  exception when insufficient_privilege then
    raise notice 'PASS 02: anon tidak bisa insert votes langsung'; v_pass := v_pass + 1;
  end;

  -- 3. anon tidak bisa ubah sesi / total
  begin
    update public.vote_sessions set total_votes = 9999;
    raise warning 'FAIL 03: anon bisa update vote_sessions'; v_fail := v_fail + 1; v_failed := v_failed || ' 03';
  exception when insufficient_privilege then
    raise notice 'PASS 03: anon tidak bisa update vote_sessions'; v_pass := v_pass + 1;
  end;

  -- 4. anon tidak bisa baca admin_config / admin_actions
  begin
    perform 1 from public.admin_config;
    raise warning 'FAIL 04: anon bisa membaca admin_config'; v_fail := v_fail + 1; v_failed := v_failed || ' 04';
  exception when insufficient_privilege then
    raise notice 'PASS 04: anon tidak bisa membaca admin_config'; v_pass := v_pass + 1;
  end;
  begin
    perform 1 from public.admin_actions;
    raise warning 'FAIL 05: anon bisa membaca admin_actions'; v_fail := v_fail + 1; v_failed := v_failed || ' 05';
  exception when insufficient_privilege then
    raise notice 'PASS 05: anon tidak bisa membaca admin_actions'; v_pass := v_pass + 1;
  end;

  -- 6. fungsi internal tidak bisa dipanggil
  begin
    perform public.fn_admin_check('apa saja');
    raise warning 'FAIL 06: anon bisa memanggil fn_admin_check'; v_fail := v_fail + 1; v_failed := v_failed || ' 06';
  exception
    when insufficient_privilege then
      raise notice 'PASS 06: fn_admin_check tertutup untuk anon'; v_pass := v_pass + 1;
    when sqlstate '28000' then  -- fungsi sempat berjalan = bisa dipanggil anon
      raise warning 'FAIL 06: anon bisa memanggil fn_admin_check'; v_fail := v_fail + 1; v_failed := v_failed || ' 06';
  end;

  -- 7. cast_vote sah → recorded, total +1
  select total_votes into v_before from public.vote_sessions where slug = 'wm-posture-test';
  v := public.cast_vote('wm-posture-test', 'bungkuk', v_tok1);
  select total_votes into v_after from public.vote_sessions where slug = 'wm-posture-test';
  if v->>'result' = 'recorded' and v->>'option' = 'bungkuk' and v_after = v_before + 1 then
    raise notice 'PASS 07: cast_vote recorded, total +1'; v_pass := v_pass + 1;
  else
    raise warning 'FAIL 07: % (total % -> %)', v, v_before, v_after; v_fail := v_fail + 1; v_failed := v_failed || ' 07';
  end if;

  -- 8. token sama, opsi lain → already_voted (opsi pertama), total tetap
  v := public.cast_vote('wm-posture-test', 'belakang', v_tok1);
  select total_votes into v_n from public.vote_sessions where slug = 'wm-posture-test';
  if v->>'result' = 'already_voted' and v->>'option' = 'bungkuk' and v_n = v_after then
    raise notice 'PASS 08: vote kedua ditolak (already_voted: bungkuk), total tetap'; v_pass := v_pass + 1;
  else
    raise warning 'FAIL 08: % (total %)', v, v_n; v_fail := v_fail + 1; v_failed := v_failed || ' 08';
  end if;

  -- 9. sesi draft → not_open
  v := public.cast_vote('wm-posture-live', 'bungkuk', v_tok2);
  if v->>'result' = 'not_open' and v->>'status' = 'draft' then
    raise notice 'PASS 09: sesi draft menolak vote'; v_pass := v_pass + 1;
  else
    raise warning 'FAIL 09: %', v; v_fail := v_fail + 1; v_failed := v_failed || ' 09';
  end if;

  -- 10. opsi salah / slug salah / token null
  v := public.cast_vote('wm-posture-test', 'xxx', v_tok2);
  if v->>'result' = 'invalid_option' then
    raise notice 'PASS 10: opsi salah → invalid_option'; v_pass := v_pass + 1;
  else
    raise warning 'FAIL 10: %', v; v_fail := v_fail + 1; v_failed := v_failed || ' 10';
  end if;
  v := public.cast_vote('tidak-ada', 'bungkuk', v_tok2);
  if v->>'result' = 'not_found' then
    raise notice 'PASS 11: slug salah → not_found'; v_pass := v_pass + 1;
  else
    raise warning 'FAIL 11: %', v; v_fail := v_fail + 1; v_failed := v_failed || ' 11';
  end if;
  v := public.cast_vote('wm-posture-test', 'bungkuk', null);
  if v->>'result' = 'invalid_option' then
    raise notice 'PASS 12: token null ditolak'; v_pass := v_pass + 1;
  else
    raise warning 'FAIL 12: %', v; v_fail := v_fail + 1; v_failed := v_failed || ' 12';
  end if;

  -- 13. get_results tidak bisa dipanggil anon (0007: hasil hanya untuk admin)
  begin
    select count(*) into v_n from public.get_results('wm-posture-test');
    raise warning 'FAIL 13: anon bisa memanggil get_results (% baris)', v_n; v_fail := v_fail + 1; v_failed := v_failed || ' 13';
  exception when insufficient_privilege then
    raise notice 'PASS 13: get_results ditolak untuk anon (open)'; v_pass := v_pass + 1;
  end;

  -- 14. admin RPC dengan passphrase salah → 28000 + tertunda ±1 dtk
  v_t0 := clock_timestamp();
  begin
    perform public.admin_login_check('passphrase-salah');
    raise warning 'FAIL 14: passphrase salah diterima'; v_fail := v_fail + 1; v_failed := v_failed || ' 14';
  exception when sqlstate '28000' then
    if clock_timestamp() - v_t0 >= interval '900 milliseconds' then
      raise notice 'PASS 14: passphrase salah ditolak dengan delay'; v_pass := v_pass + 1;
    else
      raise warning 'FAIL 14: ditolak tanpa delay'; v_fail := v_fail + 1; v_failed := v_failed || ' 14';
    end if;
  end;
  begin
    perform public.admin_simulate_votes('passphrase-salah',
      (select id from public.vote_sessions where slug = 'wm-posture-test'), 'bungkuk', 5);
    raise warning 'FAIL 15: simulasi tanpa passphrase benar'; v_fail := v_fail + 1; v_failed := v_failed || ' 15';
  exception when sqlstate '28000' then
    raise notice 'PASS 15: simulasi butuh passphrase'; v_pass := v_pass + 1;
  end;
  -- 20–21. tabel data admin (0008) butuh passphrase
  begin
    perform public.admin_list_votes('passphrase-salah',
      (select id from public.vote_sessions where slug = 'wm-posture-test'), 100, 0);
    raise warning 'FAIL 20: daftar suara tanpa passphrase benar'; v_fail := v_fail + 1; v_failed := v_failed || ' 20';
  exception when sqlstate '28000' then
    raise notice 'PASS 20: admin_list_votes butuh passphrase'; v_pass := v_pass + 1;
  end;
  begin
    perform public.admin_list_actions('passphrase-salah',
      (select id from public.vote_sessions where slug = 'wm-posture-test'), 50);
    raise warning 'FAIL 21: riwayat admin tanpa passphrase benar'; v_fail := v_fail + 1; v_failed := v_failed || ' 21';
  exception when sqlstate '28000' then
    raise notice 'PASS 21: admin_list_actions butuh passphrase'; v_pass := v_pass + 1;
  end;

  reset role;

  -- 16. tutup sesi test (sebagai pemilik) → anon TETAP tidak bisa lihat hasil per opsi (0007)
  update public.vote_sessions set status = 'closed' where slug = 'wm-posture-test';
  set local role anon;
  v_before := -1;
  begin
    select count(*) into v_before from public.get_results('wm-posture-test');
  exception when insufficient_privilege then
    v_before := 0;
  end;
  if v_before = 0 then
    raise notice 'PASS 16: get_results tetap ditolak untuk anon saat closed'; v_pass := v_pass + 1;
  else
    raise warning 'FAIL 16: anon bisa memanggil get_results saat closed (% baris)', v_before; v_fail := v_fail + 1; v_failed := v_failed || ' 16';
  end if;

  -- 17. setelah closed: token baru → not_open; token lama → already_voted
  v := public.cast_vote('wm-posture-test', 'bungkuk', v_tok2);
  if v->>'result' = 'not_open' and v->>'status' = 'closed' then
    raise notice 'PASS 17: sesi closed menolak vote baru'; v_pass := v_pass + 1;
  else
    raise warning 'FAIL 17: %', v; v_fail := v_fail + 1; v_failed := v_failed || ' 17';
  end if;
  v := public.cast_vote('wm-posture-test', 'belakang', v_tok1);
  if v->>'result' = 'already_voted' and v->>'option' = 'bungkuk' then
    raise notice 'PASS 18: pemilih lama tetap melihat "sudah memilih" setelah closed'; v_pass := v_pass + 1;
  else
    raise warning 'FAIL 18: %', v; v_fail := v_fail + 1; v_failed := v_failed || ' 18';
  end if;
  reset role;

  -- 19. publication Realtime hanya vote_sessions
  select count(*) into v_n from pg_publication_tables
   where pubname = 'supabase_realtime' and schemaname = 'public'
     and tablename in ('votes', 'admin_config', 'admin_actions', 'vote_options');
  if v_n = 0 and exists (select 1 from pg_publication_tables
                          where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'vote_sessions') then
    raise notice 'PASS 19: Realtime hanya vote_sessions'; v_pass := v_pass + 1;
  else
    raise warning 'FAIL 19: publication Realtime tidak sesuai'; v_fail := v_fail + 1; v_failed := v_failed || ' 19';
  end if;

  -- 22. daftar suara admin tidak pernah mengeluarkan kode perangkat (voter_token)
  if pg_get_function_result('public.admin_list_votes(text,uuid,int,int)'::regprocedure) not ilike '%voter_token%'
     and pg_get_function_result('public.admin_list_votes(text,uuid,int,int)'::regprocedure) not ilike '%token%' then
    raise notice 'PASS 22: admin_list_votes tanpa voter_token'; v_pass := v_pass + 1;
  else
    raise warning 'FAIL 22: admin_list_votes mengeluarkan token'; v_fail := v_fail + 1; v_failed := v_failed || ' 22';
  end if;

  -- Ringkasan SELALU berupa error: (1) pasti tampil di SQL Editor Supabase yang tidak menampilkan NOTICE,
  -- (2) membatalkan semua data uji. Lulus = pesan "22 PASS, 0 FAIL".
  raise exception 'HASIL TES KEAMANAN: % PASS, % FAIL%. (Ditampilkan sebagai error dengan sengaja agar semua data uji dibatalkan.)',
    v_pass, v_fail, case when v_fail > 0 then ' → gagal:' || v_failed else '' end;
end $$;

rollback;
