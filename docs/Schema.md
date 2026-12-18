# Schema — WM Posture Vote (state akhir database)

> Sumber kebenaran eksekusi = `supabase/migrations/*.sql` (lihat Migration.md). Dokumen ini = peta state akhir. **Jika migration berubah, dokumen ini wajib diupdate di commit yang sama** dan dicatat di Audit-log.md. Versi desain: AL-0002.

Schema: `public`. Ekstensi: `pgcrypto` (di schema `extensions`).

## Enum
| Nama | Nilai |
|---|---|
| `session_status` | `draft`, `open`, `closed` |

## Tabel

### `vote_sessions`
| Kolom | Tipe | Null | Default | Catatan |
|---|---|---|---|---|
| id | uuid | no | gen_random_uuid() | PK |
| slug | text | no | | UNIQUE, regex `^[a-z0-9-]{3,40}$` |
| title | text | no | | |
| question | text | no | | teks pertanyaan voting |
| status | session_status | no | `draft` | |
| is_test | boolean | no | false | true = boleh simulasi vote |
| total_votes | int | no | 0 | CHECK ≥ 0; dikelola trigger; satu-satunya angka live yang publik |
| reset_count | int | no | 0 | CHECK ≥ 0; +1 setiap `admin_reset_session`; dipakai HP untuk membatalkan cache "sudah memilih" (0006, BUG-002). Publik, bukan data per opsi |
| created_at | timestamptz | no | now() | |
| updated_at | timestamptz | no | now() | diubah saat status berubah |

### `vote_options`
| Kolom | Tipe | Null | Default | Catatan |
|---|---|---|---|---|
| id | uuid | no | gen_random_uuid() | PK |
| session_id | uuid | no | | FK → vote_sessions ON DELETE CASCADE |
| key | text | no | | regex `^[a-z0-9_-]{2,30}$`; UNIQUE (session_id, key) |
| label | text | no | | teks tampil |
| description | text | yes | | |
| sort_order | int | no | 0 | |
| | | | | UNIQUE (id, session_id) — target FK komposit votes |

### `votes`
| Kolom | Tipe | Null | Default | Catatan |
|---|---|---|---|---|
| id | uuid | no | gen_random_uuid() | PK |
| session_id | uuid | no | | |
| option_id | uuid | no | | FK komposit (option_id, session_id) → vote_options(id, session_id) ON DELETE CASCADE |
| voter_token | uuid | no | | kode perangkat acak dari localStorage; uuid acak untuk simulasi |
| is_simulated | boolean | no | false | true = dibuat lewat admin_simulate_votes |
| created_at | timestamptz | no | now() | |
| | | | | **UNIQUE (session_id, voter_token)** |

Index: `votes_session_option_idx (session_id, option_id)`.

### `admin_config` (singleton)
| Kolom | Tipe | Catatan |
|---|---|---|
| id | int | PK, CHECK id = 1 |
| passphrase_hash | text | hasil `crypt(pass, gen_salt('bf'))`; diisi manual sekali, **jangan di repo** |

### `admin_actions`
| Kolom | Tipe | Catatan |
|---|---|---|
| id | bigint identity | PK |
| action | text | `reset` / `simulate` / `set_status` |
| session_id | uuid | |
| payload | jsonb | detail |
| created_at | timestamptz | now() |

## Fungsi & Trigger
| Nama | Tipe | Security | Dipanggil oleh | Fungsi |
|---|---|---|---|---|
| `fn_votes_total_ins()` | trigger fn (statement, transition table) | definer | AFTER INSERT votes | `total_votes += jumlah baris baru` per sesi |
| `fn_votes_total_del()` | trigger fn (statement, transition table) | definer | AFTER DELETE votes | `total_votes -= jumlah baris terhapus` (min 0) |
| `cast_vote(p_slug, p_option_key, p_token)` | RPC → jsonb | definer | publik | catat vote; balas `recorded` / `already_voted` / `not_open` / `not_found` / `invalid_option` |
| `get_results(p_slug)` | RPC → table | definer | **tidak dipakai** | hitungan per opsi bila sesi `closed`. Sejak 0007 **tidak di-grant ke publik** (hasil hanya untuk admin, AL-0019); dipertahankan agar rollback mudah |
| `fn_admin_check(text)` | internal | definer | fungsi admin | validasi passphrase; delay 1 dtk jika salah; **tidak di-grant ke publik** |
| `admin_login_check(p_pass)` | RPC | definer | admin | true bila passphrase benar |
| `admin_set_status(p_pass, p_session, p_status)` | RPC | definer | admin | ubah status sesi |
| `admin_reset_session(p_pass, p_session)` | RPC | definer | admin | hapus semua vote sesi + `reset_count += 1` (ditolak untuk sesi live yang `open`) |
| `admin_simulate_votes(p_pass, p_session, p_option_key, p_count)` | RPC | definer | admin | tambah vote simulasi (hanya `is_test`, 1-500) |
| `admin_get_results(p_pass, p_session)` | RPC → table | definer | admin | hitungan per opsi kapan saja |
| `admin_list_votes(p_pass, p_session, p_limit=1000, p_offset=0)` | RPC → table | definer | admin | tabel data (0008): `vote_no` (urutan masuk), `created_at`, `option_key`, `label`, `sort_order`, `is_simulated`; terbaru dulu; limit 1..5000. **Tanpa `voter_token`** |
| `admin_list_actions(p_pass, p_session, p_limit=50)` | RPC → table | definer | admin | riwayat admin (0008): `created_at`, `action`, `payload`; terbaru dulu; limit 1..200 |

Trigger dibuat per-statement agar simulasi/reset ratusan baris hanya menghasilkan 1 UPDATE `vote_sessions` (1 event Realtime).

## Realtime
Publication `supabase_realtime` memuat: `vote_sessions` saja. **Bukan** `votes`.

## Seed
- Sesi `wm-posture-test` (is_test=true, status `open`) dan `wm-posture-live` (status `draft`), masing-masing opsi `bungkuk` & `belakang`.
- Teks pertanyaan masih placeholder `{{PERTANYAAN_VOTING}}` sampai materi diterima.
