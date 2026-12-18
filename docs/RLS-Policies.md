# RLS Policies — WM Posture Vote

Prinsip: **default tolak**. RLS aktif di semua tabel `public`. Grant dicabut lalu diberikan minimal. Anon key publik, jadi semua pengamanan ada di sini. Versi desain: AL-0002.

Catatan peran: aplikasi **tidak memakai login apa pun**; semua klien (HP peserta, layar live, admin) memakai role `anon`. Grant ke `authenticated` disamakan dengan `anon` untuk tabel publik agar perilaku konsisten bila suatu saat ada sesi login; tidak ada hak tambahan.

## 1. Matriks Akses
| Objek | anon / authenticated | Admin |
|---|---|---|
| vote_sessions | SELECT (+Realtime) | via RPC `admin_set_status` |
| vote_options | SELECT | via migration |
| votes | ✗ (tidak ada grant) | via RPC (reset/simulate/admin_get_results/admin_list_votes — tanpa voter_token) |
| admin_config | ✗ | SQL editor saja |
| admin_actions | ✗ | baca via RPC `admin_list_actions` (0008); tulis hanya oleh RPC admin |
| `cast_vote` | EXECUTE | — |
| `get_results` | ✗ (dicabut 0007: hasil hanya untuk admin) | — |
| `admin_*` (RPC) | EXECUTE (dijaga passphrase) | — |
| `fn_admin_check`, fungsi trigger | ✗ | internal |

## 2. Policy
| Nama | Tabel | Perintah | Role | Ekspresi |
|---|---|---|---|---|
| sessions_read | vote_sessions | SELECT | anon, authenticated | `true` |
| options_read | vote_options | SELECT | anon, authenticated | `true` |

Kolom publik `vote_sessions` mencakup `total_votes` dan `reset_count` (0006); keduanya angka per sesi, bukan per opsi, jadi tidak membuka hasil.

Tidak ada policy di `votes`, `admin_config`, `admin_actions` → semua akses langsung ditolak. Tidak ada policy INSERT/UPDATE/DELETE di tabel mana pun.

## 3. Grant
```
REVOKE ALL pada semua tabel app dari anon, authenticated
GRANT USAGE schema public                               → anon, authenticated (pengaman, idempoten)
GRANT SELECT vote_sessions, vote_options                → anon, authenticated
REVOKE EXECUTE fn_admin_check, fn_votes_total_*         dari public, anon, authenticated
REVOKE EXECUTE cast_vote, get_results, admin_*          dari public
GRANT  EXECUTE cast_vote, get_results, admin_*          → anon, authenticated
REVOKE EXECUTE get_results                              dari anon, authenticated   (0007, AL-0019)
```
Catatan Supabase: default privileges memberi EXECUTE fungsi baru ke `anon`/`authenticated`; karena itu fungsi internal **wajib** di-revoke eksplisit dari kedua role.

## 4. Model Ancaman
| Ancaman | Perlindungan | Sisa risiko |
|---|---|---|
| Baca daftar vote | `votes` tanpa grant | — |
| Intip hasil per pilihan | angka per opsi hanya via RPC admin berpassphrase; `get_results` tidak di-grant ke publik (0007); publik hanya `total_votes` | — |
| Ubah/hapus vote atau total | tidak ada grant tulis; `total_votes` hanya trigger definer | — |
| Vote ganda dari HP yang sama | UNIQUE (session_id, voter_token) + cek di `cast_vote` | Hapus storage/incognito → vote lagi (diterima) |
| Spam vote via skrip (token acak) | — | Diterima untuk acara internal; pantau angka admin |
| Vote di sesi draft/closed | cek status di `cast_vote` | — |
| Opsi dari sesi lain | lookup opsi by (session, key) + FK komposit | — |
| Vote simulasi dari klien | `cast_vote` selalu `is_simulated = false`; simulasi hanya via admin + `is_test` | — |
| Tebak passphrase admin | bcrypt + delay 1 dtk per percobaan salah | Brute force lambat masih mungkin → passphrase ≥ 16 karakter, ganti setelah acara |
| SQL injection via RPC | parameter terikat (plpgsql/sql), tanpa dynamic SQL | — |
| Bocor `service_role` | tidak dipakai di repo/frontend; cek `grep` | Disiplin (AGENTS.md) |

## 5. Tes Keamanan (wajib setelah tiap perubahan policy/grant/fungsi)
Skrip resmi: **`supabase/checks/security_tests.sql`**. Tempel seluruh isinya di Supabase SQL Editor lalu Run (atau `psql -f`). Skrip tidak mengubah data dan tidak menyentuh passphrase. Skrip **selalu berakhir dengan satu pesan error berisi ringkasan**. Error itu disengaja: pesan error pasti tampil di SQL Editor (yang tidak menampilkan NOTICE), dan sekaligus membatalkan semua data uji.
- Lulus: `HASIL TES KEAMANAN: 19 PASS, 0 FAIL. (Ditampilkan sebagai error dengan sengaja …)`
- Tidak lulus: `… 17 PASS, 2 FAIL → gagal: 01 06 …`. Detail per tes terlihat sebagai NOTICE/WARNING bila dijalankan dengan `psql`.

| # | Yang diuji |
|---|---|
| 01–05 | anon tidak bisa baca/insert `votes`, update `vote_sessions`, baca `admin_config`/`admin_actions` |
| 06 | `fn_admin_check` tidak bisa dipanggil anon |
| 07–08 | `cast_vote` sah → `recorded`, total +1; token sama → `already_voted` (opsi pertama), total tetap |
| 09–12 | sesi draft → `not_open`; opsi salah, slug salah, token null ditolak |
| 13 | `get_results` ditolak untuk anon (permission denied) saat `open` |
| 14–15 | passphrase salah → 28000 dengan delay ≥ 0,9 dtk; simulasi butuh passphrase |
| 16–18 | setelah `closed`: `get_results` **tetap** ditolak untuk anon (0007); token baru ditolak; pemilih lama tetap "sudah memilih" |
| 19 | publication Realtime hanya `vote_sessions` |
| 20–21 | `admin_list_votes` / `admin_list_actions` (0008) dengan passphrase salah → 28000 |
| 22 | hasil `admin_list_votes` tidak memuat kolom token/kode perangkat |

Skrip ini sudah diuji-mutasi (AL-0004): celah buatan (votes terbaca, fn_admin_check terbuka, get_results bocor saat open, votes di Realtime, anon boleh update sesi) semuanya menghasilkan FAIL.

Fungsi admin dengan passphrase benar (simulasi, reset, admin_get_results, admin_list_votes/actions) diuji di Postgres lokal dengan passphrase uji sementara (AL-0025) dan lewat UI admin di P6 dan saat persiapan H-1; tidak di skrip ini agar passphrase tidak pernah ditulis ke file.

Tes juga dari klien nyata (anon key) lewat `scripts/rls-smoke.mjs` (fase P2).

## 6. Aturan Perubahan
1. Ubah policy/grant/fungsi **hanya** lewat migration baru (jangan edit migration yang sudah jalan).
2. Update dokumen ini dan Schema.md di commit yang sama.
3. Jalankan §5 dan catat hasilnya di Audit-log.md.
