# WM Posture Vote

Voting sederhana: peserta scan **satu QR**, memilih 1 atau 2 di HP (ilustrasi postur 2D beranimasi). HP dan layar besar hanya menampilkan jumlah orang yang sudah memilih; **hasil per pilihan hanya di halaman admin**. Tanpa login. GitHub Pages + Supabase.

## Halaman
| Halaman | URL | Dipakai oleh |
|---|---|---|
| Vote | `/vote.html?s=<slug>` | Peserta (dari satu QR; unduh QR di admin) |
| Live | `/live.html?s=<slug>` | Layar proyektor (opsional, tanpa QR) |
| Admin | `/admin.html` (jangan dibagikan) | Panitia |

## Setup
1. **Supabase**: buat project → jalankan migration `0001`–`0008` (lihat `docs/Migration.md`) → set passphrase admin di SQL editor. (Tidak perlu Anonymous sign-in / rate limit.)
2. **Env lokal**: salin `.env.example` ke `.env`
   ```
   VITE_SUPABASE_URL=...
   VITE_SUPABASE_ANON_KEY=...
   ```
   (anon key memang publik; `service_role` **jangan** dipakai di sini.)
3. `npm install` lalu `npm run dev` (buka `http://localhost:5173/vote.html`, `/live.html`, `/admin.html`).
4. **Deploy** (sudah disiapkan, AL-0012): repo **[FinanceWMCenter/wm-posture-vote](https://github.com/FinanceWMCenter/wm-posture-vote)** → website **https://financewmcenter.github.io/wm-posture-vote/** (layar live: `live.html?s=wm-posture-live`). Setiap push ke `main` otomatis build + deploy. Cara menyiapkan ulang dari nol: buat repo GitHub `wm-posture-vote` (nama ini dipakai di `vite.config.ts` → `REPO_NAME`; ganti di sana bila berbeda) → push ke `main` → Settings → Pages → Source: GitHub Actions. Isi `VITE_SUPABASE_URL` dan `VITE_SUPABASE_ANON_KEY` di *Settings → Secrets and variables → Actions → tab **Variables*** (workflow membaca `vars.*`).

## Perintah
```
npm install
npm run dev         # dev server (base "/")
npm run build       # typecheck + build ke dist/ (base "/wm-posture-vote/")
npm run typecheck
npm run test        # unit test (vitest)
npm run test:smoke  # smoke keamanan dari klien nyata (butuh .env); aman saat acara (tidak menulis)
npm run test:smoke -- --write   # + 1 suara uji ke sesi test & ukur latensi Realtime
npm run test:e2e:vote           # E2E halaman vote di Edge headless (npm run dev harus jalan; +3 suara uji)
npm run test:e2e:live           # E2E layar besar: realtime, status tiruan (tanpa hasil per pilihan), rasio layar (npm run dev; +1 suara uji)
npm run test:e2e:admin          # E2E admin: passphrase salah (server nyata) + alur admin dengan RPC tiruan (npm run dev; DB tidak berubah)
```
Catatan: di folder ini (`C:\sistem Voter`), `vite preview` mengembalikan index.html untuk semua path (dugaan: spasi di nama folder; belum dipastikan), padahal isi `dist/` benar. Untuk cek tampilan lokal, pakai `npm run dev`.

## Layar live (operator)
- Buka `live.html?s=wm-posture-live` (tanpa `?s=` → `wm-posture-live`). Tombol **Layar penuh** atau tombol **F**. Kursor dan tombol operator hilang setelah 3 dtk diam; gerakkan mouse untuk memunculkan lagi.
- Pojok kanan bawah: **Tersambung (realtime)** = normal; **Mode cadangan: cek tiap 2 dtk** = Realtime gagal, angka tetap jalan lewat polling.
- Layar besar **tidak** menampilkan QR (AL-0019). QR peserta diunduh dari halaman admin; isinya alamat dari tempat admin dibuka (origin + base). Jadi unduh QR dari admin di alamat GitHub Pages. Dari `localhost`, QR menunjuk ke localhost (tidak bisa dibuka HP).
- Layar mencegah laptop tidur (Wake Lock) bila browser mendukung; tetap matikan sleep/screensaver di laptop acara.
- Sesi uji menampilkan penanda **SESI TEST** di pojok kiri bawah.
- Ilustrasi postur: sudut pose disetel di `src/figure/posture.config.ts` (komentar di file menjelaskan konvensi sudut).

## Struktur repo
```
├─ AGENTS.md  CLAUDE.md  README.md
├─ docs/  PRD ERD Schema Data-model RLS-Policies Migration implementation_plan Audit-log design-notes
├─ supabase/migrations/
├─ scripts/            # rls-smoke, e2e-vote, e2e-live
├─ public/assets/      # logo WM + aset dari Design Kit
├─ src/
│  ├─ pages/ (vote, live, admin)
│  ├─ lib/ (rest, supabase, device, session, vote, live, results, qr, tween, dom)
│  ├─ figure/ (ilustrasi SVG, posture.config.ts)
│  └─ styles/tokens.css
└─ .github/workflows/deploy.yml
```

## Halaman admin
Buka `/admin.html`, masukkan passphrase (hanya disimpan selama tab terbuka; muat ulang = masuk lagi).
- **Tab sesi**: Sesi TEST (uji coba) dan Sesi ACARA. Pilihan tab tersimpan di URL (`?s=…`).
- **Hasil sementara**: jumlah per pilihan, persen, dan total, diperbarui otomatis tiap 2 detik. Hanya di admin; HP peserta dan layar besar hanya menampilkan jumlah orang yang sudah memilih, juga setelah ditutup.
- **Voting**: Buka / Tutup / Buka lagi (selalu konfirmasi dua langkah). Tautan "Buka layar besar".
- **Data suara**: tabel 100 suara terbaru (no urut, jam, pilihan, asli/simulasi), ikut ter-update otomatis. **Unduh CSV (Excel)** berisi semua suara sesi itu (pemisah `;`, langsung terbagi kolom di Excel). Tanpa data pribadi/kode perangkat.
- **Riwayat admin**: 30 aksi terakhir (buka/tutup, reset, simulasi).
- **QR untuk peserta**: satu QR per sesi; **Unduh QR (PNG)** untuk dicetak, atau **Salin link**.
- **Simulasi** (sesi test saja): tambah 1–500 suara palsu ke satu pilihan.
- **Reset suara**: ketik slug sesi untuk konfirmasi. Sesi acara yang sedang terbuka tidak bisa di-reset (tutup dulu). Setelah reset, HP peserta bisa memilih lagi.

## Checklist hari-H
- [ ] H-1: buka dashboard Supabase (cegah project ter-pause), cek `wm-posture-live` ada dan status `draft`.
- [ ] Unduh QR sesi ACARA dari admin (di alamat GitHub Pages), cetak, uji scan dari HP (kamera bawaan + Google Lens).
- [ ] Uji di perangkat & proyektor acara (bila layar besar dipakai): animasi mulus.
- [ ] Uji 6+ HP (iOS + Android), termasuk scanner bawaan kamera.
- [ ] Sesi test: simulasi 200 vote → total layar == admin → tutup → reset.
- [ ] Layar live dibuka di `live.html?s=wm-posture-live` (status draft: "Voting segera dimulai").
- [ ] Admin: **Buka voting** tepat saat mulai. Umumkan: "scan sekali saja, lalu tekan Kirim".
- [ ] Admin: **Tutup voting** → umumkan hasil dari kartu "Hasil sementara" di admin (screenshot untuk arsip).
- [ ] Setelah acara: ganti passphrase admin.

## Troubleshooting singkat
| Gejala | Cek |
|---|---|
| Peserta gagal vote | Status sesi `open`? Koneksi internet HP? Project Supabase aktif? |
| Total di layar tidak bergerak | Status channel Realtime; fallback polling aktif? publication berisi `vote_sessions`? |
| "Sudah memilih" padahal belum | HP/browser sama dipakai orang lain sebelumnya; minta pakai HP sendiri |
| Layar patah-patah | Tutup tab lain, cek GPU/driver, aktifkan reduced motion |

Aturan kerja agent: `AGENTS.md`. Riwayat perubahan dan bug: `docs/Audit-log.md`.
