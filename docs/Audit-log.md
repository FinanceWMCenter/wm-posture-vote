# Audit Log — WM Posture Vote

Tujuan: **memori proyek**. Dibaca di awal sesi dan ditulis setelah setiap perubahan, supaya fitur baru tidak merusak fitur lama dan bug yang sama tidak terulang.

## Cara pakai (wajib)
1. **Sebelum kerja**: baca §2 Bug Registry (semua) + §3 entri terbaru (20) + §1 Regression Checklist.
2. **Selama kerja**: bila menemukan bug, buat entri di Bug Registry dulu.
3. **Sesudah kerja**: tambahkan entri di §3 (paling atas = terbaru). Semua jenis perubahan dicatat.
4. Jangan menghapus atau menulis ulang entri lama. Koreksi = entri baru yang merujuk ID lama.

---

## §1 Regression Checklist (jalankan sesuai area yang disentuh)
> Versi 3 (AL-0019): R-01, R-02, R-06, R-09, R-10, R-12, R-18 disesuaikan dengan konsep satu QR & hasil hanya di admin. ID tetap.

**Vote**
- [ ] R-01 Scan QR tunggal → 2 kartu pilihan berfigur + jumlah pemilih; pilih 1 + Kirim → tercatat, `total_votes` +1.
- [ ] R-02 Pilih 2 + Kirim → tercatat; jumlah pemilih di HP ikut naik (≤ 10 dtk untuk suara orang lain).
- [ ] R-03 Scan/reload kedua, atau Kirim ditekan 2× cepat → "Kamu sudah memilih: X", total tidak bertambah.
- [ ] R-04 Sesi `draft` dan `closed` → pesan benar, tidak ada insert.
- [ ] R-05 Offline/error → pesan + coba lagi; retry tidak membuat vote ganda.
- [ ] R-06 Kirim nonaktif sebelum memilih; ketuk pilihan lain mengganti tanda ✓ sebelum kirim; tautan lama `&o=` hanya menandai (tidak auto-kirim).
**Live**
- [ ] R-07 Vote baru → total di layar naik < 2 dtk.
- [ ] R-08 Channel Realtime putus → polling mengambil alih.
- [ ] R-09 Di status apa pun: tidak ada angka per opsi di HP/layar besar maupun di network publik; `get_results` ditolak untuk anon (0007).
- [ ] R-10 `closed` → layar besar "Voting ditutup" + "Terima kasih!" + jumlah akhir (tanpa hasil); HP "Voting sudah ditutup"; dibuka lagi → kembali normal.
- [ ] R-11 Simulasi 200 vote → layar mulus (≥ 45 fps), total layar == DB.
- [ ] R-12 QR tunggal dari admin (PNG, zona sepi) terbaca kamera bawaan & Google Lens; link tanpa `&o=`.
**Ilustrasi 2D**
- [ ] R-13 Pose netral/bungkuk/belakang benar; loop mulus; reduced-motion → statis.
- [ ] R-14 Tidak ada leak timer/listener (10 menit).
**Keamanan & data**
- [ ] R-15 Tes keamanan (RLS-Policies §5) + `scripts/rls-smoke.mjs` lulus.
- [ ] R-16 Tidak ada secret di diff/build (`git grep -i service_role`, cek `.env` tidak ter-commit).
- [ ] R-17 anon tidak bisa baca/tulis `votes`; publication Realtime hanya `vote_sessions`.
**Admin**
- [ ] R-18 Passphrase salah ditolak (delay); reset sesi live open ditolak; simulasi hanya sesi test; total angka admin == jumlah di layar besar == DB.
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
### BUG-001 — Layar live melewatkan vote yang masuk tepat setelah Realtime "tersambung"
- Status: fixed
- Ditemukan: 2026-12-18 (P4, E2E layar live `L4`: vote masuk, DB total +1, layar tetap angka lama > 5 dtk)
- Gejala: indikator "Tersambung (realtime)" sudah tampil, tetapi vote dalam beberapa detik pertama tidak menaikkan total di layar. Angka baru benar lagi pada vote berikutnya (event membawa total absolut).
- Akar masalah: `subscribeLive` menganggap status channel `SUBSCRIBED` = siap, lalu menghentikan polling. Padahal `SUBSCRIBED` hanya berarti channel diterima; server Realtime baru mengirim perubahan DB setelah pesan `system` "Subscribed to PostgreSQL" (extension `postgres_changes`, status `ok`), yang datang beberapa detik kemudian. Di celah itu tidak ada polling dan tidak ada event. Tes smoke S14 lolos karena kebetulan menunggu 1 dtk setelah `SUBSCRIBED`.
- Perbaikan: AL-0009. Mode `realtime` (dan berhentinya polling 2 dtk) baru setelah pesan `system` ok untuk `postgres_changes`. Bila pesan itu tidak datang dalam 10 dtk, mode `polling`. Selama mode realtime tetap ada poll pengaman tiap 15 dtk agar layar memulihkan diri bila ada event yang hilang.
- Pencegahan: jangan pakai `SUBSCRIBED` sebagai tanda siap untuk `postgres_changes`; polling harus tetap jalan sampai konfirmasi server. Tes yang mengukur Realtime harus mengirim vote **segera** setelah tanda siap, bukan setelah jeda.
- Tes regresi: unit `live.test.ts` ("SUBSCRIBED saja tidak menghentikan polling", "system ok → realtime", "tanpa system ok 10 dtk → polling", "poll pengaman 15 dtk"); E2E `L4` (vote dikirim segera setelah mode realtime).

### BUG-002 — Setelah reset, HP peserta tetap "Kamu sudah memilih" dan tidak bisa vote lagi
- Status: fixed
- Ditemukan: 2026-12-18 (user, uji HP nyata setelah reset AL-0015)
- Gejala: data sesi test sudah di-reset ke 0, tetapi HP yang pernah vote langsung menampilkan layar "Kamu sudah memilih" saat scan QR; tidak ada tombol untuk memilih lagi.
- Akar masalah: halaman vote menyimpan cache `wmpv.votes[slug] = optionKey` di localStorage dan memakainya **tanpa** memeriksa server (agar instan). Reset hanya menghapus baris `votes` di DB; tidak ada sinyal apa pun yang membuat cache di HP kedaluwarsa. Server sendiri sudah benar (token boleh vote lagi karena barisnya terhapus).
- Perbaikan: AL-0016. Kolom publik `vote_sessions.reset_count` (migration 0006) dinaikkan oleh `admin_reset_session`; cache kini `{o: optionKey, r: reset_count}` dan hanya berlaku bila `r` sama dengan `reset_count` sesi saat ini. Entri cache lama (string) dibaca sebagai `r = 0`, jadi reset berikutnya otomatis membatalkannya.
- Pencegahan: setiap cache di perangkat yang mencerminkan state server wajib punya penanda versi dari server; operasi admin yang mengubah state itu wajib menaikkan penanda tersebut. Reset lewat SQL manual (tanpa RPC) **wajib** juga menaikkan `reset_count`.
- Tes regresi: unit `device.test.ts` ("BUG-002: reset_count berbeda → cache diabaikan", "BUG-002: entri lama berbentuk string dianggap reset_count 0"); diverifikasi dengan mutasi (perilaku lama → tes gagal). E2E `E8b` (cache dengan reset_count beda → "Pilih salah satu") + `E8c` (cache cocok → tetap "sudah memilih").

### BUG-003 — Tes E2E figur kadang gagal + run E2E berurutan gagal start (bug di skrip tes, bukan aplikasi)
- Status: fixed
- Ditemukan: 2026-12-18 (E2E vote terhadap GitHub Pages setelah AL-0021: `E1b figur pilihan beranimasi di HP` FAIL; run kedua langsung crash `EPERM … edge-profile`)
- Gejala: (1) E1b gagal acak, padahal probe menunjukkan figur bergerak di produksi. (2) Menjalankan skrip E2E dua kali berurutan → crash saat menghapus folder profil Edge. (3) M2b admin gagal bila `E2E_BASE` memakai path repo.
- Akar masalah: (1) siklus animasi punya jeda diam (tegak ±0,7 dtk, pose penuh ±1,8 dtk); tes mengambil dua sampel berjarak 700–1500 ms sehingga bisa jatuh di dalam jeda. (2) `edge.kill()` hanya mematikan proses peluncur; proses anak Edge headless masih mengunci folder profil yang sama. (3) `new URL('/vote.html', BASE)` membuang path repo.
- Perbaikan: AL-0022. Cek gerak figur = sampel tiap 100 ms sampai ada perubahan (maks. 4 dtk; untuk reduced motion 2,5 dtk tanpa perubahan). Profil Edge unik per run (`edge-profile-<pid>`), sisa profil lama dihapus bila bisa. Link admin dibandingkan dengan `BASE` + `/vote.html…`.
- Pencegahan: tes animasi jangan pernah memakai satu pasang sampel berjarak tetap; jendela tes ≥ jeda terpanjang di `TIMING` (posture.config.ts). Skrip yang meluncurkan browser memakai profil unik per run. Jalankan E2E juga terhadap URL Pages (`E2E_BASE`), bukan hanya localhost.
- Tes regresi: E2E vote 2× berturut-turut terhadap Pages (18/18, 18/18), layar 20/20, admin 20/20 terhadap Pages.

### Risiko yang sudah diketahui sejak desain (cek saat terkait)
- **KR-01** Rate limit sign-in anonim per IP bisa memblokir peserta satu WiFi → naikkan sebelum acara. _(Tidak berlaku lagi sejak AL-0002: tanpa Anonymous Sign-in.)_
- **KR-02** Scanner in-app/webview bisa memakai storage terpisah → vote ganda atau auth gagal; uji scanner bawaan. _(AL-0002: tinggal risiko vote ganda dari app lain; diterima.)_
- **KR-03** Project Supabase free bisa ter-pause saat tidak aktif → cek H-1.
- **KR-04** Burst Realtime tanpa coalescing membuat render patah-patah → wajib `requestAnimationFrame`.
- **KR-05** Logo QR terlalu besar → QR tak terbaca → batas ≤ 22% + error correction H.
- **KR-06** (AL-0002) Dua QR satu layar → kamera menangkap QR yang salah → wajib konfirmasi "Kirim pilihan" + link ganti opsi; jangan kembalikan auto-submit. _(AL-0019: tinggal satu QR; tetap wajib "Kirim pilihan" setelah memilih agar salah ketuk tidak langsung tercatat.)_
- **KR-07** (AL-0002) Angka per opsi bocor → jangan pernah grant baca `votes`/tabel hitungan per opsi ke publik atau menambahkannya ke Realtime; cek R-09. _(AL-0019: berlaku di status apa pun, termasuk `closed`; jangan grant lagi `get_results` ke publik.)_
- **KR-08** (AL-0002) Spam `cast_vote` dengan token acak via skrip → diterima untuk acara internal; pantau angka admin.
- **KR-09** (AL-0006) Tool daftar API key Supabase (Composio `SUPABASE_GET_PROJECT_API_KEYS`) mengembalikan legacy `service_role` utuh walau tanpa `reveal` → **jangan dipanggil**. Ambil publishable key dari dashboard atau by id. Legacy API keys **sudah dinonaktifkan** oleh user (AL-0010); bila suatu saat di-enable lagi, anggap `service_role` lama bocor → rotasi JWT secret dulu.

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

### AL-0027 — 2026-12-18 — [DOCS] Panduan admin (artifact) dari persiapan sampai kelola data
- Jenis: DOCS
- Fase/ID rencana: persiapan P7 (checklist hari-H); permintaan user "artifact flow untuk si admin dari mulai sampai selesai serta kelola datanya"
- File disentuh: docs/panduan-admin.html (baru, sumber artifact), Audit-log
- Ringkasan: halaman panduan untuk panitia/admin: diagram status (Belum dibuka → Buka voting → Terbuka → Tutup voting → Ditutup, + Buka lagi & Reset) dengan apa yang terlihat di HP/layar besar/admin; checklist bercentang per tahap (H-1 latihan di Sesi TEST, hari-H, selama voting, tutup & umumkan hasil, setelah acara); kartu kelola data (hasil, tabel data, CSV, riwayat, reset, simulasi) + isi kolom CSV + apa yang disimpan; tabel penanganan masalah; perintah ganti passphrase (placeholder, tanpa passphrase asli). Teks tombol & pesan dicocokkan dengan kode (admin.ts, lib/admin.ts, vote.ts, live.ts). Dibuat sebagai artifact claude.ai (privat milik user): https://claude.ai/artifact/QF2FzVNbzv4PUVBQHnrvzY
- Alasan: permintaan user; SOP admin untuk hari-H.
- Dampak ke fitur lain / risiko regresi: tidak ada (dokumen; tidak ikut build Vite). **Bila teks tombol/alur admin berubah, perbarui panduan ini dan publish ulang artifact-nya.**
- Tes dijalankan & hasil: tampilan dicek di 1280 px dan emulasi HP 390 px (tanpa scroll ke samping; chip tombol diperbaiki agar tidak terpotong). Tidak ada secret di file.
- Bug terkait: tidak ada.

### AL-0026 — 2026-12-18 — [CONFIG] QR peserta sesi ACARA dihosting di Pages
- Jenis: CONFIG (aset statis)
- Fase/ID rencana: persiapan P7; permintaan user (QR untuk PPT, ditampilkan di chat)
- File disentuh: public/assets/qr-vote-acara.png (baru), docs/design-notes.md (§QR), Audit-log
- Ringkasan: PNG QR sesi ACARA (1200×1200, zona sepi 120 px, logo WM, koreksi H) dibuat dengan `renderQr` yang sama dengan tombol "Unduh QR" admin, disimpan di `public/assets/qr-vote-acara.png` → https://financewmcenter.github.io/wm-posture-vote/assets/qr-vote-acara.png. Didekode ulang (jsQR) = `https://financewmcenter.github.io/wm-posture-vote/vote.html?s=wm-posture-live`. Salinan lokal untuk PPT: folder Unduhan "QR WM Posture Vote" (juga versi TEST).
- Alasan: user butuh gambar QR siap tempel; tautan permanen memudahkan unduh ulang.
- Dampak ke fitur lain / risiko regresi: tidak ada (aset statis, tidak dimuat halaman mana pun). Bila domain/base/slug berubah, file ini **wajib dibuat ulang** (unduh dari admin) — QR di admin selalu mengikuti alamat yang dibuka.
- Tes dijalankan & hasil: dekode PNG lokal = link benar; setelah deploy, file di Pages diunduh & didekode ulang (lihat laporan di chat).
- Bug terkait: tidak ada.

### AL-0025 — 2026-12-18 — [FEAT][DB] Admin: tabel data suara + unduh CSV + riwayat admin (migration 0008)
- Jenis: FEAT + DB (migration baru)
- Fase/ID rencana: P6 (tambahan dari user: "ada opsi data table nya"). Keputusan: non-tujuan PRD "tidak ada export CSV" dibatalkan atas permintaan user.
- File disentuh: supabase/migrations/20261218100700_admin_data_tables.sql (baru), supabase/checks/security_tests.sql (tes 20–22), scripts/rls-smoke.mjs (S16), src/lib/admin.ts (+test: VoteRow/ActionRow, adminListVotes/Actions, adminAllVotes, votesToCsv, csvCell, localStamp, shortTime, csvFileName, actionText), src/pages/admin.ts, src/styles/admin.css, scripts/e2e-admin.mjs (mock + M16–M21, M11 tidak lagi bergantung urutan kartu), docs (Schema, RLS-Policies, Migration, PRD F-08b, design-notes, implementation_plan, README), Audit-log
- Ringkasan:
  - DB (0008): `admin_list_votes(p_pass, p_session, p_limit, p_offset)` → no urut, waktu, pilihan, label, asli/simulasi (terbaru dulu, limit 1..5000), **tanpa voter_token**; `admin_list_actions(p_pass, p_session, p_limit)` → riwayat buka/tutup/reset/simulasi. Keduanya dijaga passphrase (`fn_admin_check`, delay 1 dtk), EXECUTE anon/authenticated, tanpa public. Tabel `votes`/`admin_actions` tetap tanpa grant & tidak di Realtime.
  - Admin: kartu **Data suara** (100 terbaru, dimuat ulang otomatis saat jumlah suara berubah, titik warna + "Pilihan 1/2", label disembunyikan di layar < 34rem), tombol **Unduh CSV (Excel)** (semua suara, per halaman 5000, `sep=;` + pemisah `;`, waktu lokal `YYYY-MM-DD HH:MM:SS`, sel aman dari rumus Excel), **Muat ulang tabel**; kartu **Riwayat admin** (30 terakhir).
  - Fungsi yang sudah ada sebelumnya (dikonfirmasi ke user): Buka/Tutup/Buka lagi voting, hasil live, QR, simulasi, reset.
- Alasan: permintaan user.
- Dampak ke fitur lain / risiko regresi: admin saja (+ ±3 KB gzip). Polling hasil tetap 2 dtk; tabel hanya dimuat ulang saat total berubah (1 RPC kecil). Halaman vote/live tidak berubah. Supabase: fungsi dibuat lewat Composio, isi diverifikasi identik dengan file (md5 `prosrc` sama dengan DB lokal; sempat beda 1 baris komentar → dijalankan ulang persis file), ACL `{postgres, anon, authenticated}` tanpa public.
- Tes dijalankan & hasil: Postgres 18 lokal (0001→0008 + `security_tests.sql`): **22 PASS, 0 FAIL**. Uji fungsional lokal dengan passphrase uji sementara (bukan passphrase asli, tidak di repo): **9/9** (urutan 6..1, paging, isi per pilihan/jenis, sesi tidak tercampur, batas limit/offset, riwayat, kosong setelah reset). Smoke klien nyata **16/16** (S16: kedua RPC menolak passphrase salah, 28000). Unit **90/90**. `typecheck` + `build` lulus. E2E admin lokal **28/28** (M16 tabel + tanpa kolom kode perangkat, M17 auto-update, M18 CSV 11 suara terurut, M19/M19b/M20 riwayat, M21 100 terbaru dari 159, M15 tidak ada RPC admin lolos). Screenshot laptop & HP dicek. E2E vote/live tidak dijalankan ulang (halaman tidak berubah; menghindari suara uji) — R-01..R-10 tidak tersentuh.
- Bug terkait: tidak ada.

### AL-0024 — 2026-12-18 — [DATA] Reset sesi test ke 0 setelah uji E2E AL-0022/AL-0023
- Jenis: DATA (tanpa perubahan kode/skema)
- Fase/ID rencana: persiapan uji P6/P7
- File disentuh: Audit-log (entri ini)
- Ringkasan: `wm-posture-test` (is_test) berisi 22 suara uji dari E2E. Lewat SQL (Composio, satu pernyataan): hapus suara sesi test, `total_votes = 0`, `reset_count` 1 → **2** (wajib, BUG-002: HP yang pernah memilih bisa memilih lagi), catat di `admin_actions` (`reset`, by sql-agent, deleted 22). Sesi `wm-posture-live` tidak disentuh (draft, 0 suara, reset_count 0).
- Alasan: sesi test bersih sebelum uji oleh user / HP fisik.
- Dampak ke fitur lain / risiko regresi: tidak ada. Status sesi test tetap `open`.
- Tes dijalankan & hasil: DB: test total 0 / 0 baris votes / reset_count 2; live 0 / draft. REST publik (anon) membaca `total_votes: 0, reset_count: 2`. Deploy AL-0023 terverifikasi: bundle Pages `vote-B6jC0e4A.js` = build lokal.
- Bug terkait: BUG-002 (pencegahan diikuti: reset_count dinaikkan).

### AL-0023 — 2026-12-18 — [FEAT] Figur siluet orang + tulang belakang "x-ray"
- Jenis: FEAT (visual)
- Fase/ID rencana: P5 (penyempurnaan ilustrasi), permintaan user "gambar orangnya ga proper" → pilihan "Siluet + tulang belakang"
- File disentuh: src/figure/figure.ts (renderer baru), src/figure/kinematics.ts (`spineAt`, `torsoOutline`, `vertebraeLine`, `closedSmoothPath`, bahu digeser ke depan), src/figure/posture.config.ts (`TORSO`, `WAIST_AT`, `shoulderForward`), src/figure/kinematics.test.ts (+13 tes), src/styles/figure.css, scripts/e2e-vote.mjs & scripts/e2e-live.mjs (selektor figur `.fig .fig-torso`), docs/design-notes.md, Audit-log
- Ringkasan: figur garis diganti siluet manusia tampak samping: badan bervolume mengikuti profil TORSO sepanjang tulang belakang, celana, sepatu, baju + lengan baju, kulit (leher, lengan bawah, tangan, kepala), rambut, telinga, hidung, mata. Tulang belakang tampil "x-ray": jalur di dalam badan dekat punggung + ruas putus-putus warna pilihan. Pose, siklus animasi, loop rAF bersama, reduced motion, dan cermin tidak berubah. Warna hanya `color-mix` token; mode gelap punya campuran sendiri.
- Alasan: permintaan user; figur lama terlihat seperti stick figure.
- Dampak ke fitur lain / risiko regresi: elemen SVG figur 17 (dulu 9) per figur, tetap satu loop rAF dan update atribut hanya bila progres berubah; bundle vote naik < 1 KB. Selektor E2E lama (`path.fig-body:nth-of-type(3)`) tidak berlaku lagi → kini kelas stabil `.fig-torso` (pencegahan: jangan memakai urutan elemen sebagai selektor tes).
- Tes dijalankan & hasil: `typecheck` + `build` lulus. Unit **83/83** (baru: `spineAt` ujung-ujung, ruas di dalam badan & tidak keluar garis punggung, bahu di depan tulang belakang, outline tertutup tanpa NaN, untuk 3 pose). E2E lokal: vote **18/18**, layar **20/20** (L18 figur 69–77% tinggi, tanpa overflow di 4 rasio), admin **20/20**. Screenshot pratinjau 6 pose terang/gelap + HP (02-selected) + layar 1920×1080 dicek: siluet utuh, ruas tidak keluar badan, lengan tidak menutupi ruas. R-03, R-05, R-07, R-10, R-12 (tampilan).
- Bug terkait: tidak ada.

### AL-0022 — 2026-12-18 — [FIX] BUG-003: skrip E2E (gerak figur, profil Edge, link admin)
- Jenis: FIX (skrip tes saja; aplikasi tidak berubah)
- Fase/ID rencana: tindak lanjut AL-0021
- File disentuh: scripts/e2e-vote.mjs (E1b menunggu perubahan ≤ 4 dtk), scripts/e2e-live.mjs (`figMoving` sampel 100 ms, jendela 4 dtk / 2,5 dtk reduced motion), scripts/e2e-admin.mjs (M2b memakai BASE + path), ketiganya: profil Edge unik per run; Audit-log (BUG-003 + entri ini)
- Ringkasan: lihat BUG-003. Uji produksi pertama setelah deploy AL-0021 menemukan E1b gagal acak; probe ke Pages memastikan figur bergerak (jeda diam di siklus), jadi yang salah tesnya.
- Alasan: tes tidak boleh gagal acak (menutupi regresi nyata) dan harus bisa dijalankan berulang.
- Dampak ke fitur lain / risiko regresi: tidak ada (hanya skrip tes). Sisa proses Edge headless dari run sebelumnya dihentikan manual (hanya proses ber-profil `wmpv-e2e`).
- Tes dijalankan & hasil: terhadap https://financewmcenter.github.io/wm-posture-vote — E2E vote **18/18** dua kali berturut-turut, layar **20/20**, admin **20/20** (termasuk unduh QR PNG). R-01..R-06, R-07, R-09, R-10, R-12 (sebagian; uji cetak & HP fisik di P7), R-13.
- Bug terkait: BUG-003 (fixed).

### AL-0021 — 2026-12-18 — [FEAT] Konsep satu QR: HP pilih 1/2 berfigur + jumlah pemilih; layar besar tanpa QR & reveal; QR di admin
- Jenis: FEAT (perubahan besar sesuai AL-0019)
- Fase/ID rencana: P3/P4/P6 (revisi konsep)
- File disentuh: src/pages/vote.ts, src/styles/vote.css, src/pages/live.ts, src/styles/live.css, src/styles/figure.css (baru, dipindah dari live.css), src/pages/admin.ts, src/styles/admin.css, src/lib/admin.ts, src/lib/qr.ts (+test), src/lib/results.ts (hapus `fetchResults`), src/lib/vote.ts (teks), scripts/e2e-vote.mjs, scripts/e2e-live.mjs, scripts/e2e-admin.mjs, scripts/rls-smoke.mjs (S08), supabase/checks/security_tests.sql (13, 16), docs (PRD v0.3, AGENTS.md, Data-model, Schema, RLS, Migration, design-notes, implementation_plan, README), Audit-log
- Ringkasan:
  - **HP** (`vote.html?s=<slug>`): pertanyaan + pil "N orang sudah memilih" + 2 kartu pilihan berfigur beranimasi (Pilihan 1/2). Ketuk → ✓ (bisa diganti, tanpa membangun ulang halaman) → "Kirim pilihan" (nonaktif sebelum memilih). Terima kasih/sudah memilih menampilkan kartu "Pilihanmu" + "Hasil akan diumumkan oleh panitia". Jumlah dipoll tiap 10 dtk (berhenti saat tab tersembunyi) dan juga mendeteksi sesi dibuka/ditutup (draft → terbuka otomatis). Tautan lama `&o=` hanya menandai pilihan.
  - **Layar besar**: tanpa QR, tanpa reveal/bar/pemenang. Tengah: logo, judul, pertanyaan, badge, "N orang sudah memilih" (realtime + pulse netral), petunjuk. Closed → "Terima kasih!" + "Hasil akan diumumkan oleh panitia". Kedua figur selalu beranimasi; figur kini mengisi ±70% tinggi layar.
  - **Admin**: kartu "QR untuk peserta" (QR tunggal, link, **Unduh QR (PNG)** 1200 px + zona sepi 120 px, **Salin link**); teks status "Tutup voting" (tanpa "tampilkan hasil"); catatan bahwa HP & layar hanya melihat jumlah.
  - Gaya figur dipindah ke `figure.css` (dipakai HP & layar besar). `voteUrl` kini tanpa `o` secara default; `renderQr` mengembalikan objek QR (untuk unduh) + parameter zona sepi.
- Alasan: permintaan user (AL-0019).
- Dampak ke fitur lain / risiko regresi: halaman vote kini memuat figur (± 2 KB gzip) dan polling 1 req/10 dtk per HP terbuka (200 HP ≈ 20 req/dtk, ringan untuk PostgREST); tetap tanpa Realtime/supabase-js. `qr-code-styling` pindah dari bundle live ke admin. BUG-001 (Realtime) & BUG-002 (reset_count) tidak tersentuh dan tesnya tetap lulus.
- Tes dijalankan & hasil: `typecheck` + `build` lulus (vote ±7 KB gzip total, live 59 KB, admin 19 KB; R-19). Unit **70/70**. Smoke **14/14** (S08 baru: `get_results` ditolak untuk publik; R-15). Migration 0001–0007 + `security_tests.sql` di Postgres 18 lokal: **19 PASS, 0 FAIL**. E2E vote **18/18** (R-01..R-06 versi baru, E1b figur bergerak, E3b/E3c jumlah naik termasuk suara orang lain ≤ 12 dtk, E8 tautan lama, E8b/E8c BUG-002, E11 tanpa Realtime/get_results/admin). E2E layar **20/20** (tanpa QR, L4 realtime 510 ms, L9–L11 closed tanpa angka per pilihan & figur tetap bergerak, L18 4 rasio tanpa overflow, figur ≥ 69% tinggi, L6 tanpa get_results/admin). E2E admin **20/20** (M2b QR tanpa `o`, M2d PNG valid terunduh). Screenshot HP terang/gelap, layar open/closed, admin, PNG QR dicek.
- Bug terkait: BUG-001, BUG-002 (regresi dicek, lulus).
- Catatan untuk sesi berikutnya: QR dari admin memakai origin tempat admin dibuka → unduh QR acara dari alamat GitHub Pages. Uji cetak QR + HP fisik masuk P7. Figur siluet (permintaan user sebelumnya) dikerjakan terpisah.

### AL-0020 — 2026-12-18 — [DB] Migration 0007: `get_results` tidak lagi publik (hasil hanya untuk admin)
- Jenis: DB
- Fase/ID rencana: AL-0019
- File disentuh: supabase/migrations/20261218100600_results_admin_only.sql (**sudah dijalankan** di Supabase via Composio), docs/Migration.md (blok 0007, tabel file, urutan), docs/Schema.md, docs/RLS-Policies.md (matriks, grant, ancaman, tes 13/16), supabase/checks/security_tests.sql, scripts/rls-smoke.mjs
- Ringkasan: `revoke execute on function public.get_results(text) from anon, authenticated`. Fungsi tetap ada (rollback = grant kembali). Tidak ada perubahan tabel/policy.
- Alasan: hasil per pilihan hanya boleh dilihat admin, juga setelah ditutup (AL-0019).
- Dampak ke fitur lain / risiko regresi: layar besar versi lama (sebelum AL-0021) akan menunggu reveal tanpa hasil; versi baru tidak memanggil `get_results`. Admin memakai `admin_get_results` (tidak berubah).
- Tes dijalankan & hasil: Supabase: ACL `get_results` = `{postgres=X/postgres}`; `has_function_privilege` anon/authenticated = false; `cast_vote` & `admin_get_results` tetap bisa dipanggil anon. Smoke S08 (REST nyata): 42501 untuk sesi open & draft. Lokal: 19/19.
- Bug terkait: -

### AL-0019 — 2026-12-18 — [DECISION] Ganti konsep: satu QR, pilih di HP, hasil hanya di admin
- Jenis: DECISION (oleh user, menggantikan bagian AL-0002 yang bertentangan)
- Fase/ID rencana: revisi P3/P4/P6
- File disentuh: docs/PRD.md (v0.3), AGENTS.md, Audit-log (checklist v3, KR-06/KR-07)
- Ringkasan keputusan (kata user: "user akan scan di kotak itu, lalu langsung pilih aja 1 atau 2 … tetap ada pilihan dan animasinya … tetap ada fitur berapa orang yg udah milih di sisi user, tapi hasil dari vote cuma di admin aja"):
  1. Satu QR per sesi (dicetak/ditaruh di "kotak"); tidak ada QR per pilihan dan tidak ada QR di layar besar.
  2. HP: pilih 1 atau 2 (kartu dengan animasi postur) → kirim. HP menampilkan jumlah orang yang sudah memilih.
  3. Hasil per pilihan **hanya** di admin, di status apa pun (tidak ada reveal publik).
  4. Layar besar tetap ada (opsional): pilihan + animasi + jumlah pemilih.
- Tafsiran agent (user sedang tidak di tempat, memberi izin penuh "sampai jadi"; mudah diubah bila keliru): (a) tetap ada tombol "Kirim pilihan" setelah memilih (ketukan tak sengaja tidak langsung tercatat, suara tidak bisa diubah); (b) QR diunduh dari admin sebagai PNG siap cetak; (c) layar besar dipertahankan tanpa QR; (d) `get_results` dicabut dari publik di DB, bukan hanya disembunyikan di UI.
- Alasan: permintaan user; alur lebih sederhana untuk peserta.
- Dampak: PRD §1/§5/§6/§7, AGENTS (aturan hasil & halaman vote), checklist R-01/02/06/09/10/12/18, KR-06/KR-07 diperbarui.
- Bug terkait: -

### AL-0018 — 2026-12-18 — [FEAT] P6 Halaman admin: login, angka per opsi live, buka/tutup, simulasi, reset
- Jenis: FEAT
- Fase/ID rencana: P6
- File disentuh: admin.html, src/pages/admin.ts, src/styles/admin.css (baru), src/lib/admin.ts (+ admin.test.ts, baru), src/lib/session.ts (`fetchAllSessions`, tambahan saja), scripts/e2e-admin.mjs (baru), package.json (`test:e2e:admin`), README (bagian Halaman admin, migration 0001–0006), docs/design-notes.md, docs/implementation_plan.md, Audit-log
- Ringkasan: `/admin.html` (link terpisah, tidak dibagikan). Login passphrase (`admin_login_check`); passphrase hanya di variabel memori. Tab Sesi TEST / Sesi ACARA (pilihan di `?s=`). **Hasil sementara per opsi** (jumlah, persen, unggul, total) lewat `admin_get_results` dipoll tiap 2 dtk (berhenti saat tab tersembunyi; satu timer, generasi poll mencegah balasan basi). Status Buka / Tutup & tampilkan hasil / Buka lagi dengan konfirmasi dua langkah; status yang diubah dari admin lain ikut terbarui. Simulasi 1–500 (sesi test saja). Reset dengan mengetik slug; dikunci untuk sesi acara yang open (sama dengan aturan server). 403/28000 di tengah jalan → kembali ke login. Tidak ada migration (RPC sudah ada sejak 0002/0006).
- Alasan: P6 + permintaan user: admin harus bisa melihat update jumlah pemilih per opsi, di link berbeda dari layar besar.
- Dampak ke fitur lain / risiko regresi: angka per opsi tetap hanya lewat RPC admin berpassphrase (KR-07; layar live & vote tidak berubah). Polling admin = 2 request/2 dtk per tab admin (bcrypt cost default, ringan). `session.ts` hanya ditambah fungsi baru. Halaman admin tidak memakai supabase-js/Realtime.
- Tes dijalankan & hasil: `typecheck` + `build` lulus (admin JS 3,91 KB gzip; vote 2,49 KB; R-19). Unit **69/69** (10 baru `admin.test.ts`: pemetaan error, passphrase di body bukan URL, aturan reset/simulasi/status). Smoke read-only **14/14** (R-15, termasuk passphrase salah ditolak + delay). E2E admin **17/17**: A1–A2 server nyata (kosong ditolak di klien; salah → "Passphrase salah." ditahan ≥ 0,9 dtk, R-18 sebagian); M1–M15 dengan RPC admin tiruan lewat CDP Fetch (tidak satu pun sampai ke Supabase, M15): angka + unggul, passphrase tidak ada di storage/URL/cookie/input, update otomatis ≤ 3 dtk, konfirmasi Tutup/Batal, set_status ke sesi yang benar, status dari admin lain, simulasi (0 ditolak klien, 25 terkirim), reset hanya bila slug persis, sesi acara open → reset dikunci & tanpa simulasi, polling memakai sesi terpilih, 403 → login, tidak ada polling setelah keluar. Screenshot laptop 1280 + HP 390 dicek.
- Bug terkait: -
- Catatan untuk sesi berikutnya: **gate P6 belum lulus penuh**: butuh user dengan passphrase asli: login, simulasi 200 di sesi test → total layar live == DB (R-11), tutup → reveal == angka admin, reset sesi acara saat open ditolak server (R-18). Agent tidak memegang passphrase. Tes dengan passphrase asli bila dilakukan via SQL wajib boolean-only.

### AL-0017 — 2026-12-18 — [DB-DATA] Reset semua data (atas permintaan user, setelah deploy BUG-002)
- Jenis: CHG (data, bukan skema)
- Fase/ID rencana: antara P5 dan P6
- File disentuh: Audit-log
- Ringkasan: setelah deploy AL-0016 aktif di Pages, satu SQL (Composio) untuk `wm-posture-test` dan `wm-posture-live`: hapus semua `votes` (test: **2** suara E2E; live: 0), `reset_count + 1` untuk sesi test (live tidak disentuh karena belum pernah ada suara), dicatat di `admin_actions` (`reset`, payload `via: sql-agent`, jumlah terhapus). Suara HP user tidak ada karena sebelumnya terblokir cache (BUG-002); barisnya sudah terhapus di AL-0015.
- Alasan: permintaan user ("reset semua datanya").
- Dampak: HP yang menyimpan cache lama (string → dianggap `r = 0`) kini tidak cocok dengan `reset_count = 1` → bisa memilih lagi.
- Tes dijalankan & hasil: REST publik → `wm-posture-test` open/0/reset_count 1, `wm-posture-live` draft/0/reset_count 0.
- Bug terkait: BUG-002.

### AL-0016 — 2026-12-18 — [FIX] BUG-002: HP bisa vote lagi setelah reset (migration 0006 `reset_count`)
- Jenis: FIX + DB
- Fase/ID rencana: antara P5 dan P6 (dibutuhkan tombol reset P6)
- File disentuh: supabase/migrations/20261218100500_reset_count.sql (0006, **sudah dijalankan** di Supabase via Composio), src/lib/types.ts, src/lib/session.ts (`SESSION_COLS` + `reset_count`), src/lib/device.ts (format cache `{o, r}`), src/lib/device.test.ts, src/pages/vote.ts, scripts/e2e-vote.mjs (E8b/E8c), docs/Schema.md, docs/Migration.md (blok 0006), docs/RLS-Policies.md (catatan kolom publik), docs/Data-model.md §4, Audit-log (BUG-002 + entri ini; juga membersihkan blok header ganda yang tak sengaja tersisip di commit AL-0011 karena pola `` $` `` pada replace JS, teks asli `` `$2?$` `` dipulihkan)
- Ringkasan: kolom `vote_sessions.reset_count` (default 0) dinaikkan `admin_reset_session`. Halaman vote membaca `reset_count` bersama data sesi dan hanya memakai cache "sudah memilih" bila nilainya sama. Server tidak berubah perilakunya: token yang barisnya sudah dihapus memang boleh vote lagi.
- Alasan: laporan user: setelah reset, HP tetap "Kamu sudah memilih" (BUG-002).
- Dampak ke fitur lain / risiko regresi: kolom baru publik (angka per sesi, bukan per opsi; KR-07 aman). `create or replace` mempertahankan ACL fungsi. Layar live tidak memakai kolom ini (Realtime UPDATE dari `reset_count` membawa total yang sama → diabaikan). Halaman vote tetap tanpa Realtime.
- Tes dijalankan & hasil: verifikasi Supabase: kolom ada, fungsi memuat `reset_count`, ACL fungsi tetap `{postgres, anon, authenticated}`, anon bisa baca kolom & tidak bisa ubah. Unit **59/59** (2 tes BUG-002, dimutasi). `typecheck` + `build` lulus (vote JS 2,49 KB gzip; R-19). E2E vote **14/14** (R-01..R-06 + E8b/E8c).
- Bug terkait: BUG-002 (fixed).
- Catatan untuk sesi berikutnya: reset manual via SQL **wajib** `reset_count = reset_count + 1` (lihat BUG-002 Pencegahan). Admin P6 cukup memanggil `admin_reset_session`.

### AL-0015 — 2026-12-18 — [DB-DATA] Reset sesi test ke 0 (atas permintaan user, sebelum P6)
- Jenis: CHG (data, bukan skema)
- Fase/ID rencana: antara P5 dan P6
- File disentuh: Audit-log
- Ringkasan: user meminta data di-reset dari 0. Halaman admin belum ada, passphrase tidak dipegang agent → dijalankan langsung via SQL (Composio), dibatasi `slug = 'wm-posture-test' and is_test = true`: hapus semua `votes` sesi test (**48 suara uji**: smoke, E2E, reveal nyata, uji HP user) dan catat di `admin_actions` (`action = 'reset'`, payload `via: sql-agent`, jumlah terhapus) agar jejaknya sama dengan `admin_reset_session`.
- Alasan: permintaan user.
- Dampak: sesi test total 0 (status tetap open); sesi acara `wm-posture-live` tidak disentuh (0, draft). HP yang pernah vote di sesi test masih menyimpan cache "sudah memilih" sampai fitur P6 (izinkan vote lagi setelah reset) selesai atau data browser dihapus.
- Tes dijalankan & hasil: REST publik → `wm-posture-test` open/0, `wm-posture-live` draft/0 (trigger menurunkan `total_votes` dengan benar).
- Bug terkait: -

### AL-0014 — 2026-12-18 — [FEAT] P5 Ilustrasi postur 2D (figur berdiri); gate P5 LULUS (uji jarak jauh di P7)
- Jenis: FEAT / DOC
- Fase/ID rencana: P5
- File disentuh: src/figure/posture.config.ts, src/figure/kinematics.ts (+test), src/figure/figure.ts (+test), src/pages/live.ts (pasang figur + mode saat reveal), src/styles/live.css (gaya figur, placeholder dihapus), scripts/e2e-live.mjs (L21, L11b, L17b; L17 menunggu ≤ 500 ms), README.md, docs/design-notes.md, docs/implementation_plan.md, Audit-log
- Ringkasan:
  - Figur SVG tampak samping, berdiri: kaki (IK dua tulang, telapak tetap), tulang belakang pelvis → lumbar → thoracic → leher → kepala (sudut relatif), lengan mengikuti gravitasi. Kiri `bungkuk`, kanan `belakang` (dicerminkan, menghadap ke tengah).
  - Tulang belakang = titik warna slot di tepi punggung; area pegal = lingkaran blur di punggung bawah, opasitas mengikuti kedalaman pose.
  - Satu loop rAF untuk kedua figur: tegak 0,7 dtk → pose 1,3 dtk → tahan 1,8 dtk → tegak 1,3 dtk. DOM hanya disentuh bila progres berubah. Berhenti saat tab tersembunyi dan saat tidak ada figur yang perlu bergerak.
  - Reveal: pemenang tetap beranimasi, yang kalah tegak & redup; seri/nol → keduanya beranimasi; dibuka lagi → semua kembali beranimasi.
  - Reduced motion: tanpa animasi, figur diam di pose penuh (makna tetap terlihat).
  - Pose disetel: `bungkuk` dada 46°; `belakang` dada −32° (target awal PRD −20° kurang terbaca), panggul maju 12. Lihat design-notes.
- Alasan: gate P5; keputusan user figur berdiri (AL-0010).
- Dampak ke fitur lain / risiko regresi: hanya layar live (JS 281 KB / 77,0 KB gzip, +2,2 KB gzip). Halaman vote tidak berubah (2,43 KB gzip).
- Tes dijalankan & hasil:
  - `typecheck`/`build` lulus (R-19). Unit **57/57** (baru: kinematics 9 — panjang tulang terjaga, telapak tetap, dalam viewBox, sudut bungkuk/belakang sesuai rentang, siklus mulus tanpa lompatan > 0,05/frame; figure loop 5 — reduced motion tanpa rAF, berhenti saat hidden, pemenang/yang kalah, stop melepas listener).
  - E2E layar live **28/28** (×5): L21 2 figur beranimasi selama open; L11b reveal → pemenang bergerak, yang kalah diam; L17b reduced motion → figur diam. Satu kegagalan acak L17 (jendela tetap 150 ms terlalu sempit) → kini menunggu angka akhir ≤ 500 ms (tetap jauh di bawah animasi 1,2 dtk).
  - **R-13**: 60 fps normal dan 60 fps dengan CPU diperlambat 4× (Edge headless 1920×1080, Realtime tersambung).
  - **R-14** soak 10 menit: heap 1,6 → 2,5 MB di menit pertama (inisialisasi Realtime), lalu datar 2,59 MB selama 9 menit; nodes 1919→1920 tetap; listener 23→41 di menit pertama lalu tetap. Tidak ada leak.
  - Pengukuran fps terakhir soak pertama = 1 fps → diselidiki dengan soak kedua 12 menit tanpa pemaksaan GC/throttling: **60 fps setiap menit**, figur bergerak, tab terlihat, Realtime tersambung, kursor tersembunyi. Disimpulkan artefak alat ukur (HeapProfiler.collectGarbage + throttling CDP berulang), bukan perilaku halaman.
  - Screenshot pose (statis & animasi, zoom) diperiksa: bungkuk & condong jelas; tulang belakang tidak tertutup lengan.
  - Belum: "jelas dari jauh" dan fps di laptop/proyektor acara (P7).
- Bug terkait: -
- Catatan untuk sesi berikutnya: P6 admin (buka/tutup, reset + HP boleh vote lagi setelah reset sesi test, simulasi, angka). Sesi test ±40 suara uji.

### AL-0013 — 2026-12-18 — [DB] Migration 0005: teks pertanyaan voting
- Jenis: DB / DOC
- Fase/ID rencana: P5 (bagian 1) / Materi
- File disentuh: supabase/migrations/20261218100400_question_text.sql, docs/Migration.md (blok 0005, tabel file, urutan), Audit-log
- Ringkasan: `question` kedua sesi diganti dari placeholder `{{PERTANYAAN_VOTING}}` menjadi **"Kapan punggungmu paling sering terasa pegal?"** (keputusan user, AL-0010). Hanya baris yang masih placeholder yang diubah.
- Alasan: materi diterima.
- Dampak ke fitur lain / risiko regresi: hanya data; Schema.md & RLS-Policies.md tidak berubah. Layar live yang sedang terbuka baru menampilkan pertanyaan setelah dimuat ulang (pertanyaan dibaca saat layout dibuat).
- Tes dijalankan & hasil:
  - Dijalankan di Supabase via SQL (Composio), dengan `returning` untuk verifikasi: 2 baris terupdate (test: open, 39 suara uji; live: draft, 0).
  - Website Pages: pertanyaan tampil di layar live (1920×1080 dan 1024×768, kolom tengah tanpa overflow) dan di halaman vote 390×844.
  - Smoke read-only 14/14.
  - **Uji HP nyata pertama (oleh user)**: scan QR di layar live sesi test dari website Pages → vote tercatat dan total bertambah. Uji lengkap multi-HP/scanner bawaan tetap di P7.
- Bug terkait: -
- Catatan untuk sesi berikutnya: lanjut P5 bagian 2 (figur berdiri).

### AL-0012 — 2026-12-18 — [RELEASE] Repo GitHub + deploy pertama ke GitHub Pages
- Jenis: RELEASE / CONFIG / DOC
- Fase/ID rencana: persiapan P7 (dimajukan agar QR berisi alamat final dan HP nyata bisa menguji lebih awal)
- File disentuh: README.md (alamat repo & website), scripts/e2e-live.mjs (L18 menunggu transisi + diagnostik), Audit-log
- Ringkasan:
  - User membuat repo publik **FinanceWMCenter/wm-posture-vote** (SHA-1), Pages Source = GitHub Actions, Actions Variables `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` (publishable key).
  - Remote `origin` ditambahkan; `git push -u origin main` atas persetujuan user (login GitHub oleh user).
  - Website: **https://financewmcenter.github.io/wm-posture-vote/**. Nama repo = `REPO_NAME` → tidak ada perubahan kode.
- Alasan: nama repo final menentukan URL di QR.
- Pemeriksaan sebelum push (repo publik): `.env` tidak pernah di-commit; 0 kunci (sb_secret_/JWT) di seluruh riwayat; passphrase tidak ada di repo. **Diterima user untuk publik**: email commit `finance@wmcenter.id` dan path folder lokal di design-notes. Catatan KR-09 di Audit-log ikut publik (key sudah dinonaktifkan, AL-0010).
- Dampak ke fitur lain / risiko regresi: setiap push ke `main` men-deploy ulang (workflow: cek service_role di source → build → unit test → deploy).
- Tes dijalankan & hasil:
  - Workflow run pertama **success** (actions/runs/50273978440).
  - `/`, `vote.html`, `live.html`, `admin.html` → 200; aset memakai base `/wm-posture-vote/`.
  - E2E layar live terhadap website Pages: 24/25 lalu **25/25 ×2** (vote → layar 729 ms). Gagal sekali di L18 (QR beda 6 px) = pengukuran saat kartu pemenang tes sebelumnya masih transisi mengecil (skala 1,02 → 1, 400 ms); bukan bug tampilan. Skrip kini menunggu transisi selesai; lokal 25/25 ×5.
  - QR dari website Pages di-decode: `https://financewmcenter.github.io/wm-posture-vote/vote.html?s=wm-posture-test&o=bungkuk|belakang`; masih terbaca sampai 100 px (URL lebih panjang tidak mengurangi keterbacaan di uji ini).
  - R-16: tidak ada secret di riwayat yang di-push.
- Bug terkait: -
- Catatan untuk sesi berikutnya: sesi test kini 37 suara uji (reset di P6). HP nyata sudah bisa diuji lewat QR di `live.html?s=wm-posture-test` dari alamat Pages.

### AL-0011 — 2026-12-18 — [CONFIG] Passphrase admin di-set oleh user
- Jenis: CONFIG
- Fase/ID rencana: prasyarat P6
- File disentuh: Audit-log
- Ringkasan: user menjalankan SQL `insert … admin_config … extensions.crypt(…, gen_salt('bf'))` di SQL Editor dashboard (passphrase tidak pernah dikirim ke agent/chat/repo), lalu menghapus query tersimpan.
- Alasan: login halaman admin (P6).
- Dampak ke fitur lain / risiko regresi: RPC `admin_*` kini bisa dipakai dengan passphrase benar.
- Tes dijalankan & hasil: verifikasi via SQL read-only yang hanya mengembalikan boolean (hash tidak dibaca): `admin_config` 1 baris, `passphrase_hash` terisi, format bcrypt (`$2?$`, 60 karakter). Login benar diuji di P6 oleh user (agent tidak memegang passphrase).
- Bug terkait: -
- Catatan untuk sesi berikutnya: ganti passphrase setelah acara (checklist hari-H). Lupa passphrase → jalankan SQL yang sama dengan passphrase baru.

### AL-0010 — 2026-12-18 — [CONFIG] Legacy API keys (anon/service_role JWT) dinonaktifkan
- Jenis: CONFIG
- Fase/ID rencana: tindak lanjut KR-09
- File disentuh: Audit-log (KR-09 + entri ini)
- Ringkasan: user menonaktifkan legacy JWT-based API keys di dashboard project wm-posture-vote (Settings → API Keys → Disable JWT-based API keys; notifikasi "Your anon and service_role keys have been disabled"). Key `service_role` lama yang sempat terekspos lewat tool (KR-09) kini tidak berlaku.
- Alasan: menutup risiko KR-09.
- Dampak ke fitur lain / risiko regresi: aplikasi hanya memakai publishable key (`sb_publishable_…`) → tidak terdampak. Akses Composio memakai Management API (OAuth), bukan API key.
- Tes dijalankan & hasil: `npm run test:smoke` read-only **14/14 PASS** setelah penonaktifan (baca sesi/opsi, penolakan votes/admin_config/fn_admin_check, cast_vote, get_results kosong saat open, Realtime SUBSCRIBED) (R-15).
- Bug terkait: -
- Catatan untuk sesi berikutnya: tombol "Re-enable JWT-based API keys" ada di halaman yang sama — jangan dipakai.
- Keputusan materi dari user (untuk P5): figur **berdiri**; pertanyaan **"Kapan punggungmu paling sering terasa pegal?"** (dimasukkan lewat migration di P5); konten setelah vote/reveal: **belum ada**.

### AL-0009 — 2026-12-18 — [FEAT] P4 Layar live + QR + reveal; perbaikan BUG-001; gate P4 LULUS (tanpa uji perangkat acara)
- Jenis: FEAT / FIX / DOC
- Fase/ID rencana: P4
- File disentuh: live.html, src/pages/live.ts, src/styles/live.css, src/lib/qr.ts (+test), src/lib/tween.ts (+test), src/lib/live.ts (+test, BUG-001), scripts/e2e-live.mjs, package.json (`test:e2e:live`), README.md, docs/Data-model.md §6, docs/design-notes.md, docs/implementation_plan.md, Audit-log
- Ringkasan:
  - Layar live `live.html?s=<slug>` (default `wm-posture-live`), tema gelap. Grid 3 kolom dengan subgrid: sisi kiri/kanan = "Pilihan 1/2", label, QR statis berlogo (EC H, logo 22%, kotak putih), ruang ilustrasi untuk P5 (`.live-figure[data-figure=<key>]`, hook `body[data-winner]`).
  - Tengah per status: draft "Voting segera dimulai" (total disembunyikan); open badge LIVE + total (tween 600 ms) + pulse netral "+N" yang sama untuk sisi mana pun; closed → `get_results` (retry 1/2/4/8 dtk) → QR memudar, persen & jumlah per opsi naik dari 0 dalam 1,2 dtk, bar tarik-tambang, lalu pemenang ("Pilihan terbanyak" + label) / "Seri" / "Belum ada suara". Dibuka lagi → hasil disembunyikan.
  - Operator: tombol "Layar penuh" + tombol F, kursor & tombol hilang 3 dtk diam, indikator koneksi (realtime / mode cadangan), Wake Lock layar, penanda SESI TEST.
  - Pesan penuh layar: config kosong, sesi tidak ditemukan, opsi ≠ 2, gagal muat (coba lagi tiap 5 dtk).
  - Semua teks DB lewat `textContent` (`h()`), angka per opsi hanya diminta setelah status `closed`.
- Alasan: gate P4.
- Dampak ke fitur lain / risiko regresi:
  - `subscribeLive` berubah (BUG-001): polling 2 dtk tetap jalan sampai server mengonfirmasi `postgres_changes`; poll pengaman 15 dtk saat realtime (±4 request/menit per layar). Hanya dipakai layar live.
  - Halaman vote tidak tersentuh (JS tetap 2,43 KB gzip, tanpa supabase-js).
  - Data: sesi test berisi ±29 suara uji (smoke, E2E berulang, reveal nyata) → reset di P6.
  - **Aksi DB di luar admin**: status `wm-posture-test` diubah `open → closed → open` lewat SQL (Composio) untuk uji reveal nyata, karena halaman admin belum ada. Hanya sesi test (`is_test = true` di WHERE); tidak tercatat di `admin_actions`. Status akhir: `open`.
- Tes dijalankan & hasil:
  - `typecheck`/`build` lulus. JS live 276 KB (74,8 KB gzip: supabase-js + qr-code-styling); vote 2,43 KB gzip (R-19).
  - Unit **42/42** (baru: `qr.test.ts` voteUrl/logo ≤ 22%; `tween.test.ts`; `live.test.ts` 7 tes peralihan mode BUG-001). Tes BUG-001 diverifikasi dengan mutasi (perilaku lama → 2 tes gagal).
  - E2E `npm run test:e2e:live` **25/25 PASS, 5× berturut-turut**:
    - Bagian A, Supabase nyata: L1 total = DB; L2 2 QR; L3 realtime siap; L4 vote → layar +1 dalam 264–850 ms (R-07); L5 pulse netral tanpa perubahan sisi; L6 tidak ada request `get_results` selama open; L7/L7b hasil, bar & pemenang tidak tampil; L7c QR sejajar (R-09).
    - Bagian B, respons tiruan via CDP, tanpa mengubah DB: L8 Realtime gagal → polling (R-08); L9–L12 reveal 60/40, angka dari 0, pemenang, QR memudar; L13 dibuka lagi → tersembunyi; L14 `get_results` gagal sekali → retry → Seri; L15 nol suara; L16 draft; L17 reduced motion langsung angka akhir; L18 16:9, 4:3, 21:9, 1366×768 tanpa overflow, QR sejajar, QR 34% tinggi; L19 kursor hilang; L20 slug salah (R-10).
  - Reveal nyata (skrip scratchpad, sesi test ditutup lewat SQL): layar 4/25 = 14%/86% sama dengan `get_results`; total = jumlah; persen = 100%; dibuka lagi → hasil tersembunyi; `get_results` publik kembali `[]` (R-09, R-10).
  - QR (R-12 sebagian): screenshot kedua QR di-decode jsQR → URL `vote.html?s=…&o=bungkuk|belakang` benar; masih terbaca saat diperkecil sampai 100 px, gagal di 80 px. QR dirender sekali per pemuatan (statis).
  - Smoke read-only 14/14 (R-15). Secret: repo bersih, `.env` diabaikan git; build hanya berisi publishable key (string `sb_secret_` di bundle adalah kode deteksi awalan di supabase-js, bukan kunci) (R-16).
  - Screenshot diperiksa (open, reveal, seri, draft, 4:3, 21:9): sesuai Design Kit. Ditemukan & diperbaiki saat review: bar kosong tampil saat open (`hidden` kalah oleh `display:flex` → aturan `[hidden]`), QR tidak sejajar bila label beda baris (→ subgrid), teks pemenang terpotong canggung.
  - **Gate P4 LULUS** untuk bagian yang bisa diuji tanpa perangkat acara. Belum: QR dari ±5 m di proyektor & vote dari HP fisik (P7), simulasi burst 200 / R-11 (P6, `admin_simulate_votes`).
- Bug terkait: BUG-001 (fixed).
- Catatan untuk sesi berikutnya:
  - E2E layar live di Edge headless sempat acak: tab dianggap `hidden` sehingga rAF berhenti. Skrip kini memakai flag `--disable-backgrounding-occluded-windows` dll. + emulasi fokus; jangan dihapus.
  - Panjang URL QR akan bertambah dengan origin GitHub Pages (QR lebih padat) → uji ulang decode & jarak setelah nama repo final.
  - P5 mengisi `.live-figure[data-figure]` dan bereaksi pada `body[data-winner]`/`body[data-status]`.

### AL-0008 — 2026-12-18 — [FEAT] P3 Halaman vote; gate P3 LULUS (emulasi HP)
- Jenis: FEAT / DOC
- Fase/ID rencana: P3
- File disentuh: vote.html, src/pages/vote.ts, src/styles/vote.css, src/lib/dom.ts, scripts/e2e-vote.mjs, package.json (`test:e2e:vote`), README.md, docs/implementation_plan.md, Audit-log
- Ringkasan: Halaman vote sesuai flow AL-0002: muat sesi → (cache "sudah memilih" | belum dibuka | ditutup | tidak ditemukan) → konfirmasi pilihan dari QR + "Kirim pilihan" + "Bukan ini? Pilih …" → terima kasih. Param `o` kosong/salah → dua tombol pilihan. Ketukan ganda dicegah (state `submitting`). Error jaringan/server → "Coba lagi" mengirim ulang pilihan yang sama (token sama → idempoten). Placeholder `{{…}}` pertanyaan tidak ditampilkan. Semua teks lewat `textContent` (`dom.ts`). Fokus ke judul tiap ganti state (aria-live). Tema terang/gelap ikut perangkat; opsi 1 `--viz-1`, opsi 2 `--viz-2`; reduced-motion dihormati.
- Alasan: gate P3.
- Dampak ke fitur lain / risiko regresi: tidak memakai Realtime/supabase-js (AGENTS.md). Data: sesi test kini berisi suara uji (smoke + 2× E2E) → reset di P6.
- Tes dijalankan & hasil:
  - `typecheck`/`build` lulus; **JS vote 7,7 KB (3,3 KB gzip)** + common 0,4 KB gzip (R-19 ≤ 150 KB).
  - E2E Edge headless 390×844 ke Supabase nyata, **12/12 PASS** (dijalankan 2×: skrip scratchpad & versi repo): R-01 QR kiri → konfirmasi bungkuk; R-06 ganti pilihan; R-03 Kirim 2× cepat → total +1 saja; scan ulang → "Kamu sudah memilih"; cache lokal dihapus (token tetap) → server menolak, opsi tetap; R-04 sesi draft → "Voting belum dibuka"; slug salah / tanpa parameter → "Sesi tidak ditemukan"; `o` kosong → 2 tombol; R-05 offline → "Belum berhasil" + Coba lagi → online → tercatat sekali; tema gelap.
  - Screenshot diperiksa (terang, gelap, error, sukses): sesuai Design Kit.
  - Belum diuji: tampilan "Voting sudah ditutup" di UI (pemetaan sudah diuji unit; diuji saat admin menutup sesi di P6); HP fisik & scanner bawaan (P7).
  - **Gate P3 LULUS** (emulasi).
- Bug terkait: -
- Catatan untuk sesi berikutnya: P4 layar live. `npm run test:e2e:vote` butuh `npm run dev` dan sesi test open.

### AL-0007 — 2026-12-18 — [FEAT] P2 Lib inti + unit test + smoke test klien nyata; gate P2 LULUS
- Jenis: FEAT / DECISION / DOC
- Fase/ID rencana: P2
- File disentuh: src/vite-env.d.ts, src/lib/{types,config,rest,device,session,vote,results,supabase,live}.ts, src/lib/{results,vote,device,live}.test.ts, scripts/rls-smoke.mjs, package.json (`test`, `test:smoke`), docs/Data-model.md §6, docs/implementation_plan.md (P2), AGENTS.md & README.md (perintah), Audit-log
- Ringkasan:
  - `rest.ts`: fetch ke PostgREST + `ApiError` (status, SQLSTATE, retryable; timeout 10 dtk).
  - `device.ts`: kode perangkat uuid v4 (fallback `getRandomValues` untuk konteks non-HTTPS) + cache pilihan per slug; fallback memori bila localStorage diblokir.
  - `session.ts`: sesi + opsi dalam 1 request (embed); `fetchLiveState` untuk polling.
  - `vote.ts`: `cast_vote` → `VotePageState`, pesan galat Indonesia.
  - `results.ts`: `computeShares` (persen bulat, total 100%, selisih ke opsi terbesar), `leader` (seri → null), `fetchResults`.
  - `live.ts`: Realtime UPDATE `vote_sessions` + polling 2 dtk saat belum/tidak tersambung + `createFrameCoalescer` (rAF); sinkron ulang saat tab kembali terlihat.
  - `supabase.ts`: klien supabase-js hanya untuk live (tanpa persist/refresh auth).
- Keputusan: halaman vote & admin **tidak** memakai supabase-js (fetch langsung) agar bundle HP ringan; supabase-js hanya di live. `npm test` = unit saja (dipakai CI); smoke dipisah ke `npm run test:smoke` karena butuh .env dan jaringan.
- Tes dijalankan & hasil:
  - `typecheck` lulus; `build` lulus; **unit 27/27 PASS** (pct/pembulatan/seri termasuk 3.720 kombinasi acak 2 opsi, pemetaan cast_vote, error jaringan/5xx, kode perangkat, coalescer burst 200 → 1 render).
  - `npm run test:smoke` (baca saja) ke Supabase: **14 PASS, 0 FAIL** — sesi/opsi terbaca; votes/insert/patch/admin_config/fn_admin_check ditolak 42501; get_results kosong (open & draft); not_found/not_open/invalid_option; passphrase salah 28000 ≥ 0,9 dtk; Realtime SUBSCRIBED.
  - `--write`: **16 PASS** — vote uji recorded, event Realtime total 0→1 tiba **403 ms** (R-07 < 2 dtk), token sama → already_voted dan total tetap.
  - **Gate P2 LULUS.**
- Dampak ke fitur lain / risiko regresi: belum dipakai halaman (P3+). Data: sesi `wm-posture-test` kini berisi 1 suara uji (`total_votes`=1) → reset lewat admin (P6).
- Bug terkait: -
- Catatan untuk sesi berikutnya: P3 halaman vote memakai `session.ts` + `vote.ts` + `device.ts` (jangan impor `live.ts`/`supabase.ts` di vote; cek ukuran bundle vote ≤ 150 KB gzip).

### AL-0006 — 2026-12-18 — [DB] P1 dijalankan di Supabase; gate P1 LULUS (passphrase menyusul)
- Jenis: DB / CONFIG / RELEASE(db)
- Fase/ID rencana: P1
- File disentuh: .env (lokal, di-ignore), .env.example (catatan publishable key), docs/Migration.md (langkah manual), Audit-log (entri ini, KR-09)
- Ringkasan: Project Supabase `wm-posture-vote` (ref `qjywqnyfzozetwlquthi`, ap-southeast-1, Postgres 17.12). Atas izin user, dijalankan lewat koneksi Composio Supabase (Management API). Pra-cek: schema public kosong (hanya event trigger bawaan `rls_auto_enable` dari setelan "RLS otomatis"), pgcrypto di `extensions`, publication `supabase_realtime` ada. Migration dijalankan berurutan: 0001 → 0002 → 0003 → 0004 (isi identik dengan file repo).
- Tes dijalankan & hasil:
  - Verifikasi: 5 tabel (RLS on), sesi `wm-posture-live:draft:0` & `wm-posture-test:open:0`, 4 opsi, 2 trigger di votes, 2 policy, Realtime hanya `vote_sessions`, anon: SELECT votes=false, UPDATE sesi=false, EXECUTE fn_admin_check=false, EXECUTE cast_vote=true.
  - `security_tests.sql` di Supabase: **19 PASS, 0 FAIL**; sesudahnya votes=0, admin_actions=0, sesi kembali semula (rollback terbukti).
  - Uji REST dari luar dengan publishable key: baca sesi/opsi OK; baca votes/admin_config, panggil fn_admin_check, PATCH total → semua 401 `42501`; `get_results` saat open → `[]` (R-15, R-17).
  - **Gate P1 LULUS.** Sisa langkah manual: passphrase admin (diisi user sendiri; dibutuhkan sebelum P6).
- Insiden keamanan: `SUPABASE_GET_PROJECT_API_KEYS` (tanpa `reveal`) tetap mengembalikan **legacy JWT `service_role` utuh** → sempat lewat di konteks agent & log Composio. Tidak disimpan/dipakai di mana pun. Mitigasi: user diminta **Disable legacy API keys** (aplikasi memakai publishable key `sb_publishable_…`). Lihat KR-09.
- Bug terkait: -
- Catatan untuk sesi berikutnya: `.env` memakai publishable key (supabase-js v2 menerimanya di posisi anon key). Jangan pernah memanggil daftar API key lagi; ambil publishable key dari dashboard atau `SUPABASE_GET_PROJECT_API_KEY` by id. Koneksi Composio Supabase masih aktif (akses ke semua project user) — tawarkan pemutusan setelah fase DB selesai. Lanjut P2.

### AL-0005 — 2026-12-18 — [CONFIG] Setelan Data API project Supabase + pengaman grant schema
- Jenis: CONFIG / DB / DECISION
- Fase/ID rencana: P1
- File disentuh: supabase/migrations/20261218100200_rls_grants.sql, docs/Migration.md (blok 0003), docs/RLS-Policies.md (§3), Audit-log
- Ringkasan: Setelan pembuatan project Supabase: **Enable Data API = ON**, **Grant API access to new tables automatically = OFF**, **Enable RLS on new tables automatically = ON**. Migration 0003 ditambah `grant usage on schema public to anon, authenticated` (idempoten) agar tetap jalan bila setelan auto-grant mencabut akses schema. Migration belum pernah dijalankan di Supabase, jadi file boleh diubah.
- Alasan: auto-grant OFF = tabel baru tertutup secara default (lebih aman); akses publik hanya dari grant eksplisit di 0003.
- Dampak ke fitur lain / risiko regresi: tidak ada; grant yang ada tetap sama.
- Tes dijalankan & hasil: Postgres lokal skenario **ketat** (tanpa default privileges, `revoke all on schema public from public`, anon awalnya tanpa USAGE): 4 migration OK, `security_tests.sql` → `19 PASS, 0 FAIL`. Blok 0003 di Migration.md dan file migration tetap identik.
- Bug terkait: -
- Catatan untuk sesi berikutnya: bila setelan project berbeda dari di atas, catat di sini.

### AL-0004 — 2026-12-18 — [DB] P1 (bagian 1): file migration + skrip tes keamanan, diuji lokal
- Jenis: DB / FEAT / DOC
- Fase/ID rencana: P1
- File disentuh: supabase/migrations/20261218100000_core_tables.sql, …100100_functions.sql, …100200_rls_grants.sql, …100300_realtime_seed.sql, supabase/checks/security_tests.sql, docs/RLS-Policies.md (§5), docs/Migration.md (daftar file + langkah), Audit-log
- Ringkasan: 4 file migration diekstrak dengan skrip dari blok SQL Migration.md (isi identik). Skrip `security_tests.sql` (19 tes PASS/FAIL, satu transaksi, ROLLBACK, tanpa passphrase) menggantikan daftar tes manual di RLS-Policies §5.
- Alasan: menyiapkan P1 sebelum project Supabase tersedia; menguji SQL lebih dulu agar tidak ada migration rusak yang terlanjur jalan (append-only).
- Dampak ke fitur lain / risiko regresi: belum dijalankan di Supabase. Shim lokal meniru role `anon`/`authenticated`/`service_role`, schema `extensions`, publication `supabase_realtime`, dan **default privileges Supabase** (grant all ke anon/authenticated), jadi revoke di 0003 ikut teruji. Tidak meniru: Realtime sungguhan, PostgREST, auth.
- Tes dijalankan & hasil (Postgres 18.4 lokal, cluster sementara port 55432 di scratchpad, sudah dimatikan; service Postgres milik user tidak disentuh):
  - 4 migration jalan berurutan tanpa error (`ON_ERROR_STOP`).
  - `security_tests.sql`: **19 PASS, 0 FAIL** (R-15, R-17 versi SQL).
  - Uji mutasi: 4 celah buatan (votes terbaca + fn_admin_check terbuka; get_results bocor saat open; votes di Realtime; anon boleh update sesi) → semuanya FAIL sesuai harapan. Uji mutasi menemukan tes 06 awalnya tidak menangkap kasus fungsi terbuka (error 28000 lolos dan skrip berhenti tanpa ringkasan) → diperbaiki sebelum dipakai.
  - Tes admin lokal (passphrase uji coba sementara, hanya di DB lokal, di-rollback): login benar; simulasi di sesi live ditolak; count > 500 ditolak; simulasi 120+80 → `total_votes` 200 == `admin_get_results`; publik tetap tidak melihat hasil saat open; reset sesi live open ditolak; reset sesi test → 0; `admin_actions` mencatat aksi. 8/8 PASS.
  - Revisi skrip: SQL Editor Supabase tidak menampilkan NOTICE → skrip kini selalu berakhir dengan satu error ringkasan (`HASIL TES KEAMANAN: n PASS, m FAIL → gagal: …`), yang sekaligus membatalkan data uji. Diuji ulang: asli → `19 PASS, 0 FAIL`; mutasi → `17 PASS, 2 FAIL → gagal: 01 06`; data sesi kembali ke draft/open dengan total 0. (Saat revisi sempat terjadi syntax error karena `$$` di teks pengganti JS `String.replace` menjadi `$`; ketahuan saat uji ulang dan diperbaiki. Pelajaran: untuk menyunting SQL ber-`$$`, pakai Edit, bukan regex replace JS.)
- Bug terkait: - (kekurangan tes 06 ditemukan dan diperbaiki sebelum skrip dipakai; bukan bug aplikasi)
- Catatan untuk sesi berikutnya: **Gate P1 belum lulus** — tunggu user: jalankan 4 migration di SQL Editor Supabase, set passphrase, jalankan `security_tests.sql` (harus 19/0), isi `.env`. Setelah itu catat hasil dan lanjut P2.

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
