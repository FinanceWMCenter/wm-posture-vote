# Data Model — WM Posture Vote

Dokumen konseptual: entitas, state, tipe TypeScript, dan turunan angka. Struktur fisik ada di Schema.md. Versi flow: AL-0002.

## 1. Entitas
| Entitas | Arti | Siapa yang menulis | Siapa yang membaca |
|---|---|---|---|
| Session | Satu event voting (test atau live), termasuk `total_votes` | Admin (RPC/migration); `total_votes` oleh trigger | Semua (+ Realtime) |
| Option | Pilihan dalam sesi | Migration/seed | Semua |
| Vote | Satu suara satu perangkat | RPC `cast_vote` / admin (simulasi) | Tidak ada akses langsung |
| Results | Hitungan per opsi (dihitung dari `votes`) | — | `get_results` bila sesi `closed`; admin kapan saja |
| AdminAction | Jejak aksi admin | Fungsi admin | Dashboard saja |

## 2. State Machine Sesi
```
draft ──Buka──▶ open ──Tutup──▶ closed
                 ▲                 │
                 └──── Buka lagi ──┘   (admin_set_status; draft ↔ open juga boleh)
```
| Status | Vote diterima | Layar live (QR selalu tampil, statis) | Halaman vote |
|---|---|---|---|
| draft | Tidak | "Voting segera dimulai" | "Voting belum dibuka" |
| open | Ya | LIVE + total suara | Konfirmasi "Kirim pilihan" |
| closed | Tidak | Reveal hasil + pemenang | "Voting sudah ditutup" (atau "sudah memilih: X" bila pernah) |

## 3. Tipe TypeScript (acuan `src/lib/types.ts`)
```ts
export type SessionStatus = 'draft' | 'open' | 'closed';
export type OptionKey = 'bungkuk' | 'belakang'; // data-driven: string di DB

export interface VoteSession {
  id: string; slug: string; title: string; question: string;
  status: SessionStatus; is_test: boolean; total_votes: number;
}
export interface VoteOption {
  id: string; session_id: string; key: string; label: string;
  description: string | null; sort_order: number;
}
export interface ResultRow { option_key: string; label: string; sort_order: number; vote_count: number; }

// Balasan RPC cast_vote (jsonb)
export type CastVoteResponse =
  | { result: 'recorded'; option: string }
  | { result: 'already_voted'; option: string }
  | { result: 'not_open'; status: SessionStatus }
  | { result: 'not_found' }
  | { result: 'invalid_option' };

// State UI halaman vote
export type VotePageState =
  | { kind: 'loading' }
  | { kind: 'choose'; optionKey: string | null }      // null = param o kosong/salah → tampil 2 tombol
  | { kind: 'submitting'; optionKey: string }
  | { kind: 'recorded'; optionKey: string }
  | { kind: 'already_voted'; optionKey: string }
  | { kind: 'not_open'; status: SessionStatus }
  | { kind: 'not_found' }
  | { kind: 'error'; message: string; retryable: boolean };
```

## 4. Penyimpanan di perangkat peserta (localStorage)
| Key | Isi | Catatan |
|---|---|---|
| `wmpv.token` | uuid acak (`crypto.randomUUID()`), dibuat sekali | Bukan data pribadi; tidak ditautkan ke identitas apa pun |
| `wmpv.votes` | `{ [slug]: { o: optionKey, r: reset_count } }` | Cache agar "sudah memilih" tampil instan. Hanya berlaku bila `r` = `vote_sessions.reset_count` saat ini; setelah admin reset, cache diabaikan dan HP bisa vote lagi (BUG-002). Entri lama berbentuk string dibaca sebagai `r = 0` |

Bila localStorage tidak tersedia (mode privat lama/webview aneh): token dibuat di memori; tetap bisa vote, tapi proteksi 1 suara hanya berlaku selama halaman terbuka (diterima).

## 5. Turunan Angka (dihitung di frontend)
```
total      = vote_sessions.total_votes                 // selama open, hanya ini yang tampil
pct(opt)   = Σ=0 ? 0 : vote_count / Σ vote_count       // hanya saat reveal; tampil bulat, selisih pembulatan ke opsi terbesar agar total = 100%
lead       = opsi dengan vote_count terbesar (seri → null, tampil "Seri")
```
Tween total 600 ms; update dari Realtime digabung per `requestAnimationFrame`.

## 6. Kontrak Query (frontend → Supabase)
Transport (AL-0007): halaman **vote & admin** memakai `fetch` langsung ke REST (`src/lib/rest.ts`, tanpa supabase-js, agar ringan). Hanya **layar live** memakai `@supabase/supabase-js` (`src/lib/supabase.ts`) untuk Realtime.

| Kebutuhan | Cara | Catatan |
|---|---|---|
| Ambil sesi + opsi | satu request: `vote_sessions?select=…,vote_options(…)&slug=eq.<slug>` (`lib/session.ts`) | publik (anon) |
| Vote | `rpc('cast_vote', { p_slug, p_option_key, p_token })` | idempoten: retry dengan token sama → `already_voted` |
| Live total | Realtime `postgres_changes` UPDATE `vote_sessions` filter `id=eq.<id>` | Polling 2 dtk jalan sejak awal dan **baru berhenti setelah pesan `system` "postgres_changes ok"** dari server, bukan saat `SUBSCRIBED` (BUG-001). Tanpa konfirmasi 10 dtk, atau channel `CLOSED/ERROR/TIMED_OUT` → polling 2 dtk. Saat realtime aktif tetap ada poll pengaman tiap 15 dtk. |
| Reveal | `rpc('get_results', { p_slug })` saat status `closed` | 0 baris bila belum closed. Layar live baru memanggilnya setelah menerima status `closed`; gagal/kosong → ulang (1, 2, 4, 8 dtk). |
| Admin | `rpc('admin_*')` dengan passphrase | passphrase hanya di memori halaman, tidak disimpan |

## 7. Strategi Identitas "1 Suara"
Kode perangkat acak di localStorage → dikirim ke `cast_vote` → UNIQUE (session_id, voter_token) di DB. Tanpa login, tanpa Anonymous Sign-in, tanpa rate limit Auth (keputusan AL-0002, menggantikan desain anonymous sign-in di AL-0001).

Batasan yang diterima: hapus data browser / incognito / browser atau HP lain = bisa vote lagi; skrip bisa membuat banyak kode acak.

## 8. Aturan Data
- Tidak menyimpan IP, user-agent, nama, atau data pribadi apa pun.
- Data simulasi selalu `is_simulated = true` dan hanya di sesi `is_test`.
- Sesi live yang sedang `open` tidak boleh di-reset (dikunci di RPC); UI admin wajib konfirmasi ketik slug.
- `votes` hanya dihapus lewat `admin_reset_session` atau cascade penghapusan sesi; `total_votes` disesuaikan oleh trigger.
