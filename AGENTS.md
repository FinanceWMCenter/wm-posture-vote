# AGENTS.md — Aturan kerja untuk Claude/agent di repo ini

> Butuh? **Ya**, karena banyak fase dan banyak sesi. File ini memastikan setiap sesi baru berperilaku sama dan tidak merusak fitur lama. Claude Code membaca `CLAUDE.md`; buat file `CLAUDE.md` berisi satu baris `@AGENTS.md` agar aturan ini otomatis terbaca.

## Proyek
WM Posture Vote: website voting via **satu QR** → HP memilih 1 atau 2 (ilustrasi postur 2D SVG beranimasi) + layar besar opsional (jumlah pemilih realtime, tanpa QR, tanpa reveal). **Hasil per pilihan hanya di halaman admin** (AL-0019). Static di GitHub Pages, database Supabase. UI berbahasa Indonesia. Detail: `docs/PRD.md`.

## Urutan baca WAJIB di awal setiap sesi
1. `docs/Audit-log.md` — baca **seluruh Bug Registry** dan **20 entri terakhir**.
2. `docs/implementation_plan.md` — cari fase aktif.
3. Dokumen yang relevan dengan tugas: `PRD.md`, `Schema.md`, `Data-model.md`, `RLS-Policies.md`, `Migration.md`.

## Aturan emas
1. **Sebelum mengubah apa pun**: cek Audit-log apakah area itu pernah bug/regresi. Jangan ulangi bug yang sama; ikuti kolom "Pencegahan".
2. **Setelah mengubah apa pun**: tambahkan entri baru di `docs/Audit-log.md` (format di file itu) — fitur, perbaikan, refactor, perubahan konfigurasi, perubahan dokumen, semuanya.
3. **Bug**: daftarkan di Bug Registry (gejala, akar masalah, perbaikan, pencegahan, tes regresi) sebelum/saat memperbaiki. Bug tidak dianggap selesai tanpa tes regresi.
4. **Satu perubahan = satu tujuan**. Jangan refactor "sekalian" di commit fitur.
5. **Jalankan checklist regresi** (Audit-log.md §Regression Checklist) sebelum menandai fase selesai. Tulis hasilnya.
6. Jangan lanjut ke fase berikutnya bila gerbang (gate) fase sekarang belum lulus.

## Database & keamanan
- Perubahan DB **hanya** lewat migration baru di `supabase/migrations/`. Jangan edit migration yang sudah jalan.
- Setiap perubahan DB wajib update `Schema.md`, `RLS-Policies.md` (bila policy berubah), dan `Migration.md` di commit yang sama.
- **Dilarang** menaruh `service_role` key, passphrase admin, atau hash-nya di repo, log, atau frontend. Hanya `VITE_SUPABASE_URL` dan `VITE_SUPABASE_ANON_KEY` yang boleh ada di build.
- Tabel `votes` **tertutup total** untuk publik (tanpa grant). Vote hanya lewat RPC `cast_vote`. Jangan menambah `votes` ke Realtime.
- Angka per opsi **tidak boleh** bisa diakses publik **di status apa pun** (AL-0019): hanya lewat RPC admin berpassphrase (`admin_get_results`). `get_results` tidak di-grant ke publik (0007) — jangan dikembalikan. Yang publik/Realtime hanya `vote_sessions.total_votes` (+ `reset_count`).
- Jangan menyimpan IP, user-agent, atau data pribadi peserta. Kode perangkat (uuid acak di localStorage) tidak boleh ditautkan ke identitas apa pun.
- Tidak ada `dangerouslySetInnerHTML`/`innerHTML` dengan data dari DB; gunakan `textContent`.

## Design Kit
- Lokasi: folder `Design-Kit` di dalam folder **asset** atau **tax officer** di komputer ini. Cari dengan Glob; bila ada lebih dari satu kandidat atau tidak ketemu, **tanya user**, jangan menebak.
- Ambil: logo WM, palet warna, font, aturan komponen. Salin hanya yang dipakai ke `public/assets/` dan ringkas token ke `src/styles/tokens.css` + catat di `docs/design-notes.md`. Jangan mengarang warna/font baru.

## Stack & konvensi
- Vite (multi-page: `index`, `vote`, `live`, `admin`) + TypeScript, `qr-code-styling`, `@supabase/supabase-js`. Tanpa `three` (ilustrasi 2D SVG, AL-0002).
- `base` Vite mengikuti nama repo GitHub Pages. Semua path aset relatif terhadap `import.meta.env.BASE_URL`.
- Halaman `vote` **tidak boleh** subscribe Realtime atau memuat library animasi berat (ringan untuk 200 HP). Jumlah pemilih di HP lewat polling ringan (≥ 10 dtk, berhenti saat tab tersembunyi); figur SVG buatan sendiri (`src/figure/`) boleh.
- Tanpa login/Anonymous Sign-in; klien Supabase memakai anon key saja.
- Realtime update digabung per `requestAnimationFrame`.
- Teks UI Indonesia; kode, nama variabel, dan komentar boleh Inggris.
- Aksesibilitas dasar: kontras cukup, `prefers-reduced-motion` dihormati.

## Perintah (isi/ubah di README bila berubah)
```
npm install
npm run dev
npm run build
npm run typecheck
npm run test          # unit test (vitest)
npm run test:smoke    # smoke keamanan dari klien nyata (butuh .env); --write = +1 vote uji ke sesi test
```

## Definition of Done (per tugas)
- [ ] Berfungsi sesuai PRD dan acceptance fase.
- [ ] `typecheck` dan `build` lulus.
- [ ] Regression checklist relevan dijalankan, hasil dicatat.
- [ ] Dokumen terkait terupdate.
- [ ] Entri Audit-log ditambahkan (dan Bug Registry bila ada bug).
- [ ] Tidak ada secret di diff (`git diff` dicek).

## Kapan harus bertanya ke user
Materi/teks voting belum ada, lokasi Design Kit ambigu, nama repo/domain belum jelas, butuh aksi dashboard Supabase (jalankan migration, set passphrase), atau ada konflik antara dokumen dan kenyataan di kode.
