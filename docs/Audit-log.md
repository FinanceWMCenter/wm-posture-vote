# Audit Log — WM Posture Vote

Tujuan: **memori proyek**. Dibaca di awal sesi dan ditulis setelah setiap perubahan, supaya fitur baru tidak merusak fitur lama dan bug yang sama tidak terulang.

## Cara pakai (wajib)
1. **Sebelum kerja**: baca §2 Bug Registry (semua) + §3 entri terbaru (20) + §1 Regression Checklist.
2. **Selama kerja**: bila menemukan bug, buat entri di Bug Registry dulu.
3. **Sesudah kerja**: tambahkan entri di §3 (paling atas = terbaru). Semua jenis perubahan dicatat.
4. Jangan menghapus atau menulis ulang entri lama. Koreksi = entri baru yang merujuk ID lama.

---

## §1 Regression Checklist (jalankan sesuai area yang disentuh)
> Versi 2 (AL-0002). Ditulis ulang sebelum ada tes yang dijalankan; ID lama v1 tidak dipakai lagi.

**Vote**
- [ ] R-01 Scan QR kiri → tampil "bungkuk" + Kirim → tercatat, `total_votes` +1.
- [ ] R-02 Scan QR kanan → tampil "belakang" + Kirim → tercatat.
- [ ] R-03 Scan/reload kedua, atau Kirim ditekan 2× cepat → "Kamu sudah memilih: X", total tidak bertambah.
- [ ] R-04 Sesi `draft` dan `closed` → pesan benar, tidak ada insert.
- [ ] R-05 Offline/error → pesan + coba lagi; retry tidak membuat vote ganda.
- [ ] R-06 "Bukan ini? Pilih [opsi lain]" mengganti pilihan sebelum kirim; param `o` kosong/salah → tampil dua tombol.
**Live**
- [ ] R-07 Vote baru → total di layar naik < 2 dtk.
- [ ] R-08 Channel Realtime putus → polling mengambil alih.
- [ ] R-09 Selama `open`: tidak ada angka per opsi di layar maupun di network; `get_results` = 0 baris.
- [ ] R-10 `closed` → reveal tampil, persen total 100%, seri tampil "Seri"; dibuka lagi → hasil tersembunyi lagi.
- [ ] R-11 Simulasi 200 vote → layar mulus (≥ 45 fps), total layar == DB.
- [ ] R-12 QR berlogo terbaca (kedua sisi) dari jarak uji; QR tidak berubah sepanjang sesi.
**Ilustrasi 2D**
- [ ] R-13 Pose netral/bungkuk/belakang benar; loop mulus; reduced-motion → statis.
- [ ] R-14 Tidak ada leak timer/listener (10 menit).
**Keamanan & data**
- [ ] R-15 Tes keamanan (RLS-Policies §5) + `scripts/rls-smoke.mjs` lulus.
- [ ] R-16 Tidak ada secret di diff/build (`git grep -i service_role`, cek `.env` tidak ter-commit).
- [ ] R-17 anon tidak bisa baca/tulis `votes`; publication Realtime hanya `vote_sessions`.
**Admin**
- [ ] R-18 Passphrase salah ditolak (delay); reset sesi live open ditolak; simulasi hanya sesi test; angka admin == reveal.
**Build**
- [ ] R-19 `typecheck` dan `build` lulus; vote.html JS ≤ 150 KB gzip; base path Pages benar.

---

## §2 Bug Registry
Format per bug:
```
### BUG-XXX — judul singkat
- Status: open | fixed | wontfix
- Ditemukan: YYYY-MM-DD (oleh/di fase)
- Gejala:
- Akar masalah:
- Perbaikan: (ID entri audit)
- Pencegahan: (aturan/tes yang mencegah terulang)
- Tes regresi: (R-xx atau tes baru)
```
_(belum ada bug)_

### Risiko yang sudah diketahui sejak desain (cek saat terkait)
- **KR-01** Rate limit sign-in anonim per IP bisa memblokir peserta satu WiFi → naikkan sebelum acara. _(Tidak berlaku lagi sejak AL-0002: tanpa Anonymous Sign-in.)_
- **KR-02** Scanner in-app/webview bisa memakai storage terpisah → vote ganda atau auth gagal; uji scanner bawaan. _(AL-0002: tinggal risiko vote ganda dari app lain; diterima.)_
- **KR-03** Project Supabase free bisa ter-pause saat tidak aktif → cek H-1.
- **KR-04** Burst Realtime tanpa coalescing membuat render patah-patah → wajib `requestAnimationFrame`.
- **KR-05** Logo QR terlalu besar → QR tak terbaca → batas ≤ 22% + error correction H.
- **KR-06** (AL-0002) Dua QR satu layar → kamera menangkap QR yang salah → wajib konfirmasi "Kirim pilihan" + link ganti opsi; jangan kembalikan auto-submit.
- **KR-07** (AL-0002) Angka per opsi bocor sebelum reveal → jangan pernah grant baca `votes`/tabel hitungan per opsi ke publik atau menambahkannya ke Realtime; cek R-09.
- **KR-08** (AL-0002) Spam `cast_vote` dengan token acak via skrip → diterima untuk acara internal; pantau angka admin.

---

## §3 Entri Perubahan (terbaru di atas)
Format per entri:
```
### AL-XXXX — YYYY-MM-DD HH:MM — [JENIS] judul
- Jenis: FEAT | FIX | CHG | DB | DOC | CONFIG | DECISION | REFACTOR | RELEASE
- Fase/ID rencana: P?
- File disentuh:
- Ringkasan:
- Alasan:
- Dampak ke fitur lain / risiko regresi:
- Tes dijalankan & hasil: (R-xx ...)
- Bug terkait: BUG-XXX / -
- Catatan untuk sesi berikutnya:
```

### AL-0003 — 2026-12-18 — [FEAT] P0 Fondasi: Vite multi-page, Design Kit, konfigurasi deploy
- Jenis: FEAT / CONFIG / DOC / DECISION
- Fase/ID rencana: P0
- File disentuh: package.json, package-lock.json, tsconfig.json, vite.config.ts, index.html, vote.html, live.html, admin.html, src/pages/{common,index,vote,live,admin}.ts, src/styles/{tokens,components,page}.css, public/assets/* (5 PNG), .env.example, .gitignore, .github/workflows/deploy.yml, docs/design-notes.md, README.md, Audit-log
- Ringkasan: Vite 8 + TypeScript 7 multi-page (4 halaman placeholder bertema Design Kit). Dependensi: `@supabase/supabase-js`, `qr-code-styling`; dev: `vite`, `typescript`, `vitest`, `@types/node`. Design Kit dari `C:\Aset WM Center\design-kit` (satu-satunya kandidat; folder Tax Officer tidak berisi Design Kit): token disalin apa adanya (hash sama), komponen disalin sebagian, 5 logo/ikon disalin. Workflow Pages: `npm ci` → cek `service_role` → build (env dari `vars.*`) → test → deploy. `git init -b main` (belum ada commit).
- Keputusan: (a) nama repo sementara `wm-posture-vote` → `REPO_NAME` di vite.config.ts; base `/wm-posture-vote/` saat build, `/` saat dev. (b) Logo QR = `icon-512.png` (persegi, berbingkai putih); logo lebar hanya untuk header. (c) Opsi 1 = `--viz-1` biru, opsi 2 = `--viz-2` oranye. (d) Live dipaksa tema gelap; vote/admin ikut perangkat. (e) Instrument Sans tidak dimuat. Detail di design-notes.md.
- Alasan: gate P0.
- Dampak ke fitur lain / risiko regresi: belum ada logika. Ganti nama repo nanti = ubah `REPO_NAME` (memengaruhi URL QR).
- Tes dijalankan & hasil: **Gate P0 LULUS.** `npm run typecheck` lulus; `npm run build` lulus (4 HTML, CSS 2,0 KB gzip, JS 0,4 KB gzip); path aset di dist memakai `/wm-posture-vote/` (R-19 sebagian); `npm test` lulus (belum ada file test). Screenshot Edge headless dari dev server: vote (terang, logo navy) dan live (gelap, logo putih) tampil dengan token Design Kit. Pemindaian secret: tidak ada `service_role`/JWT selain teks peringatan; `.env` tidak ada dan di-ignore (R-16).
- Bug terkait: - . Catatan tooling (bukan bug aplikasi): `vite preview` di folder ini mengembalikan index.html untuk semua path; isi `dist/` benar. Dicatat di README; pakai `npm run dev`.
- Catatan untuk sesi berikutnya: mulai P1 — butuh project Supabase dari user (URL + anon key ke `.env`, jalankan migration 0001–0004 di SQL editor, set passphrase). Belum ada commit git; tanya user sebelum commit/push. Screenshot headless di 390px terpotong karena lebar minimum Edge; uji layout HP nyata di P3.

### AL-0002 — 2026-12-18 — [DECISION] Flow dikunci bersama user: konfirmasi, kode perangkat, reveal, 2D
- Jenis: DECISION / DOC
- Fase/ID rencana: pra-P0
- File disentuh: PRD, Data-model, Schema, RLS-Policies, Migration, ERD, implementation_plan, README, AGENTS, PROMPT-claude-code (catatan historis), Audit-log (§1 checklist v2, KR, entri ini)
- Ringkasan (keputusan user, menggantikan sebagian AL-0001):
  1. **Konfirmasi 1 ketukan** ("Kirim pilihan" + "Bukan ini? Pilih [opsi lain]"), bukan auto-submit. Tidak ada ganti pilihan setelah terkirim.
  2. **1 HP = 1 suara tanpa login**: kode perangkat acak di localStorage + RPC `cast_vote` (SECURITY DEFINER) + UNIQUE (session_id, voter_token). Anonymous Sign-in & rate limit Auth dihapus. `votes` tertutup total.
  3. **Reveal**: selama `open` hanya total suara yang publik (`vote_sessions.total_votes`, Realtime). Angka per opsi via `get_results` hanya saat `closed`. Tabel `vote_tally` dihapus dari desain.
  4. **Ilustrasi 2D SVG**, bukan 3D Three.js. Dependensi `three` dihapus.
  5. Dipangkas: `opens_at/closes_at`, export CSV, `?q=low`/fallback WebGL.
  6. QR **statis** sepanjang sesi; buka/tutup manual oleh admin.
- Alasan: user minta sistem sederhana, ringan, aman; tanpa login/token yang terlihat. Konfirmasi mencegah salah tangkap QR (2 QR satu layar). Reveal menghindari efek ikut-ikutan.
- Dampak ke fitur lain / risiko regresi: belum ada kode/migration yang jalan → blueprint diubah langsung (aman). Checklist regresi ditulis ulang (v2, R-01..R-19). Trigger total dibuat per-statement agar simulasi/reset = 1 event Realtime.
- Tes dijalankan & hasil: - (hanya dokumen)
- Bug terkait: -
- Catatan untuk sesi berikutnya: mulai P0. Masih terbuka: nama repo GitHub (wajib sebelum uji QR), teks pertanyaan, ilustrasi berdiri/duduk, konten pasca-vote. Jangan kembalikan auto-submit (KR-06) atau membuka angka per opsi sebelum closed (KR-07).

### AL-0001 — 2026-12-18 — [DECISION] Blueprint awal dibuat
- Jenis: DECISION / DOC
- Fase/ID rencana: pra-P0
- File disentuh: PRD, ERD, Schema, Data-model, RLS-Policies, Migration, implementation_plan, AGENTS, README, Audit-log
- Ringkasan: Blueprint dibuat dari diskusi dengan user. Keputusan: GitHub Pages + Supabase; tanpa login; 1 suara via Supabase Anonymous Sign-in + UNIQUE (session_id, voter_id); live via Realtime pada tabel `vote_tally` (bukan `votes`); admin via RPC + passphrase; 3D procedural Three.js; QR berlogo WM via qr-code-styling; Design Kit dari folder asset / tax officer.
- Alasan: aman tanpa login, ringan untuk 100-200 HP, tampilan live menarik.
- Dampak/risiko: belum ada kode.
- Tes: -
- Bug terkait: -
- Catatan untuk sesi berikutnya: mulai dari P0. Materi voting menyusul (pertanyaan, pose, konten pasca-vote) — jangan mengarang teks final.
