# RLS Policies — WM Posture Vote

Prinsip: **default tolak**. RLS aktif di semua tabel `public`. Grant dicabut lalu diberikan minimal. Anon key publik, jadi semua pengamanan ada di sini. Versi desain: AL-0002.

Catatan peran: aplikasi **tidak memakai login apa pun**; semua klien (HP peserta, layar live, admin) memakai role `anon`. Grant ke `authenticated` disamakan dengan `anon` untuk tabel publik agar perilaku konsisten bila suatu saat ada sesi login; tidak ada hak tambahan.

## 1. Matriks Akses
| Objek | anon / authenticated | Admin |
|---|---|---|
| vote_sessions | SELECT (+Realtime) | via RPC `admin_set_status` |
| vote_options | SELECT | via migration |
| votes | ✗ (tidak ada grant) | via RPC (reset/simulate/get_results) |
| admin_config | ✗ | SQL editor saja |
| admin_actions | ✗ | dashboard saja |
| `cast_vote`, `get_results` | EXECUTE | — |
| `admin_*` (RPC) | EXECUTE (dijaga passphrase) | — |
| `fn_admin_check`, fungsi trigger | ✗ | internal |

## 2. Policy
| Nama | Tabel | Perintah | Role | Ekspresi |
|---|---|---|---|---|
| sessions_read | vote_sessions | SELECT | anon, authenticated | `true` |
| options_read | vote_options | SELECT | anon, authenticated | `true` |

Tidak ada policy di `votes`, `admin_config`, `admin_actions` → semua akses langsung ditolak. Tidak ada policy INSERT/UPDATE/DELETE di tabel mana pun.

## 3. Grant
```
REVOKE ALL pada semua tabel app dari anon, authenticated
GRANT SELECT vote_sessions, vote_options                → anon, authenticated
REVOKE EXECUTE fn_admin_check, fn_votes_total_*         dari public, anon, authenticated
REVOKE EXECUTE cast_vote, get_results, admin_*          dari public
GRANT  EXECUTE cast_vote, get_results, admin_*          → anon, authenticated
```
Catatan Supabase: default privileges memberi EXECUTE fungsi baru ke `anon`/`authenticated`; karena itu fungsi internal **wajib** di-revoke eksplisit dari kedua role.

## 4. Model Ancaman
| Ancaman | Perlindungan | Sisa risiko |
|---|---|---|
| Baca daftar vote | `votes` tanpa grant | — |
| Intip hasil sebelum reveal | angka per opsi hanya via `get_results` (sesi `closed`) / admin; publik hanya `total_votes` | — |
| Ubah/hapus vote atau total | tidak ada grant tulis; `total_votes` hanya trigger definer | — |
| Vote ganda dari HP yang sama | UNIQUE (session_id, voter_token) + cek di `cast_vote` | Hapus storage/incognito → vote lagi (diterima) |
| Spam vote via skrip (token acak) | — | Diterima untuk acara internal; pantau angka admin |
| Vote di sesi draft/closed | cek status di `cast_vote` | — |
| Opsi dari sesi lain | lookup opsi by (session, key) + FK komposit | — |
| Vote simulasi dari klien | `cast_vote` selalu `is_simulated = false`; simulasi hanya via admin + `is_test` | — |
| Tebak passphrase admin | bcrypt + delay 1 dtk per percobaan salah | Brute force lambat masih mungkin → passphrase ≥ 16 karakter, ganti setelah acara |
| SQL injection via RPC | parameter terikat (plpgsql/sql), tanpa dynamic SQL | — |
| Bocor `service_role` | tidak dipakai di repo/frontend; cek `grep` | Disiplin (AGENTS.md) |

## 5. Tes Keamanan (SQL editor, wajib setelah tiap perubahan policy/fungsi)
Jalankan **per blok/statement** (statement yang diharapkan error akan membatalkan statement sesudahnya bila digabung dalam satu transaksi). Awali setiap eksekusi dengan `set role anon;` dan akhiri dengan `reset role;`. Setelah selesai, reset sesi test lewat admin.
```sql
set role anon;

-- 1. anon TIDAK boleh baca/tulis votes langsung
select count(*) from public.votes;                                   -- harapan: permission denied
insert into public.votes(session_id, option_id, voter_token)
  values (gen_random_uuid(), gen_random_uuid(), gen_random_uuid());  -- harapan: permission denied

-- 2. anon TIDAK boleh ubah sesi/total
update public.vote_sessions set total_votes = 9999;                  -- harapan: permission denied

-- 3. cast_vote sah: pertama recorded, kedua already_voted, total hanya +1
select public.cast_vote('wm-posture-test', 'bungkuk', '00000000-0000-0000-0000-000000000001');  -- recorded
select public.cast_vote('wm-posture-test', 'belakang','00000000-0000-0000-0000-000000000001');  -- already_voted, option=bungkuk

-- 4. sesi draft ditolak
select public.cast_vote('wm-posture-live', 'bungkuk', '00000000-0000-0000-0000-000000000002');  -- not_open
-- 5. opsi salah / slug salah
select public.cast_vote('wm-posture-test', 'xxx', '00000000-0000-0000-0000-000000000003');      -- invalid_option
select public.cast_vote('tidak-ada', 'bungkuk', '00000000-0000-0000-0000-000000000003');        -- not_found

-- 6. get_results saat sesi open → 0 baris
select * from public.get_results('wm-posture-test');                 -- harapan: 0 baris

-- 7. fungsi internal tidak bisa dipanggil
select public.fn_admin_check('apa saja');                            -- harapan: permission denied

-- 8. admin RPC passphrase salah → error 28000, tertunda ±1 dtk
select public.admin_login_check('salah');

reset role;
```
Tes juga dari klien nyata (anon key) lewat `scripts/rls-smoke.mjs` (fase P2), termasuk: tutup sesi test → `get_results` mengembalikan baris → buka lagi.

## 6. Aturan Perubahan
1. Ubah policy/grant/fungsi **hanya** lewat migration baru (jangan edit migration yang sudah jalan).
2. Update dokumen ini dan Schema.md di commit yang sama.
3. Jalankan §5 dan catat hasilnya di Audit-log.md.
