# Implementation Plan — WM Posture Vote

Kerjakan **berurutan**. Tiap fase punya *gate*: jangan lanjut sebelum lulus. Setelah tiap fase: update Audit-log.md. Versi rencana: AL-0002 (2D, cast_vote), konsep diubah AL-0019 (satu QR, tanpa reveal publik, hasil hanya admin).

> **AL-0019 (perubahan konsep oleh user):** P4 tidak lagi punya QR & reveal di layar; P3 menjadi 2 kartu pilihan berfigur + jumlah pemilih; QR tunggal diunduh dari admin (P6). Gate lama yang menyebut QR di layar/reveal tidak berlaku.

| Fase | Fokus | Perkiraan |
|---|---|---|
| P0 | Fondasi repo & Design Kit | 0,5 hari |
| P1 | Database (migration, grant, seed) | 0,5 hari |
| P2 | Lib inti + skrip tes keamanan | 0,5 hari |
| P3 | Halaman vote | 0,5 hari |
| P4 | Layar live + QR + reveal | 1 hari |
| P5 | Ilustrasi postur 2D + animasi | 0,5 hari |
| P6 | Admin + mode test + simulasi | 0,5 hari |
| P7 | Hardening, uji beban, deploy | 0,5-1 hari |

---

## P0 — Fondasi
**Tugas**
1. Init Vite + TS multi-page (`index`, `vote`, `live`, `admin`), tambah `qr-code-styling`, `@supabase/supabase-js`, `vitest`. (Tanpa `three`.)
2. Pastikan `CLAUDE.md` (`@AGENTS.md`) ada; `git init`.
3. Cari Design Kit (folder asset / tax officer). Ekstrak: logo WM, warna, font → `public/assets/`, `src/styles/tokens.css`, `docs/design-notes.md`.
4. `.env.example`, `.gitignore` (termasuk `.env`), workflow `deploy.yml` (build → Pages).
**Gate**: `npm run build` lulus; halaman kosong ber-tema Design Kit tampil; tidak ada secret di git.

## P1 — Database
**Tugas**: buat 4 file migration dari `Migration.md`; jalankan; set passphrase admin (oleh user di SQL editor).
**Gate**: verifikasi di Migration.md lulus; tes keamanan (RLS-Policies §5) lulus; hasil dicatat.

## P2 — Lib inti
**Status: SELESAI (AL-0007).** Vote/admin memakai `lib/rest.ts` (fetch); supabase-js hanya untuk live.
**Tugas**: `lib/supabase.ts` (klien anon, tanpa auth/persist session), `lib/device.ts` (kode perangkat + cache vote di localStorage, fallback memori), `lib/session.ts` (sesi + opsi by slug), `lib/vote.ts` (`cast_vote` → `VotePageState`, retry idempoten), `lib/live.ts` (fetch awal + Realtime `vote_sessions` + fallback polling 2 dtk + coalesce per frame), `lib/results.ts` (`get_results`, pct dibulatkan total 100%, lead/seri), `scripts/rls-smoke.mjs`.
**Gate**: unit test turunan angka (pct, lead/seri, pembulatan 100%) dan pemetaan respons `cast_vote`; smoke test dari klien nyata lulus (termasuk `get_results` kosong saat open).

## P3 — Halaman vote
**Status: SELESAI (AL-0008)** — diuji di emulasi HP (Edge headless 390×844); uji HP fisik + scanner bawaan di P7.
**Tugas**: state lengkap (loading, pilih + "Kirim pilihan" + "Bukan ini? Pilih [opsi lain]", mengirim, sukses, sudah vote, belum buka, ditutup, tidak ditemukan, error+retry); param `o` kosong/salah → dua tombol; tema Design Kit; animasi sukses CSS; tanpa Realtime.
**Gate**: 1 HP vote → `total_votes` naik; scan ulang → "sudah memilih"; tombol Kirim ditekan dua kali cepat → tetap 1 suara; sesi draft/closed → pesan benar; JS ≤ 150 KB gzip.

## P4 — Layar live + QR + reveal
**Status: SELESAI untuk yang bisa diuji tanpa perangkat acara (AL-0009).** Tersisa ke P7 (uji nyata): QR terbaca dari ±5 m di proyektor, vote dari HP fisik. Simulasi burst 200 (R-11) diuji di P6 lewat `admin_simulate_votes`.
**Tugas**: layout 3 kolom 16:9 responsif; 2 QR statis via `qr-code-styling` (error correction H, logo WM ≤ 22%, margin logo, kontras tinggi); tengah: status + total (tween + pulse netral); state draft/open/closed; reveal saat closed (bar & persen dari 0, pemenang, seri); sembunyikan lagi bila dibuka ulang; fullscreen; cursor hide; fallback polling; placeholder kotak untuk ilustrasi (diisi P5).
**Gate**: vote dari HP → total di layar naik < 2 dtk; selama open tidak ada angka per opsi di layar/network; tutup → reveal benar; QR terbaca dari ±5 m (uji nyata, kedua QR); simulasi burst tidak patah.

## P5 — Ilustrasi postur 2D
**Status: SELESAI (AL-0014)** — figur berdiri; uji "jelas dari jauh" & fps di laptop acara masuk checklist P7.
**Tugas**: figur SVG berhirarki segmen; `src/figure/posture.config.ts` (netral/bungkuk/belakang, derajat); loop netral→pose→netral dengan easing; highlight sisi pemenang saat reveal; pause saat tab hidden; `prefers-reduced-motion` → statis.
**Gate**: pose jelas dari jauh; animasi mulus (≥ 45 fps) di laptop acara; tidak ada leak timer/listener 10 menit.

## P6 — Admin & mode test
**Status: kode SELESAI (AL-0018); gate menunggu uji user dengan passphrase asli** (salah passphrase sudah diuji di server nyata). Tambahan dari user: angka per opsi di admin diperbarui otomatis selama voting; tabel data suara + unduh CSV + riwayat admin (AL-0025, migration 0008).
**Tugas**: login passphrase (`admin_login_check`, tidak disimpan di storage), pilih sesi, Buka/Tutup, reset (konfirmasi ketik slug), simulasi vote (sesi test saja), lihat angka per opsi (`admin_get_results`).
**Gate**: salah passphrase ditolak + delay; reset sesi live yang open ditolak; simulasi 200 vote → total layar live == DB; tutup → reveal == angka admin.

## P7 — Hardening & rilis
**Tugas**: uji ≥ 6 HP (iOS/Android, scanner bawaan + Google Lens); uji 2 QR berdampingan (salah tangkap → bisa diganti sebelum kirim); audit secret (`git grep`); halaman 404/redirect; README final; checklist hari-H; deploy ke Pages; catat versi rilis.
**Gate**: semua metrik PRD §11 terpenuhi; regression checklist penuh lulus; Audit-log berisi entri rilis `v1.0.0`.

## Setelah materi diterima
Update teks pertanyaan (migration baru), copy UI, konten pasca-vote/reveal bila ada, sesuaikan sudut pose di `posture.config.ts`. Catat di Audit-log.

## Keputusan terbuka (tanya user saat relevan)
Nama repo/domain (wajib sebelum uji QR) · ilustrasi berdiri/duduk · konten edukasi pasca-vote.
