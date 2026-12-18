# MASTER PROMPT — untuk Claude di VS Code

> ⚠️ **Historis.** Sebagian spesifikasi di bawah (figur 3D Three.js, Anonymous Sign-in, auto-submit, tally per opsi di Realtime) **digantikan** oleh keputusan AL-0002 di `docs/Audit-log.md`. Ikuti `docs/` sebagai sumber kebenaran.

Tempel prompt di bawah ke Claude Code, di folder repo kosong yang sudah berisi paket blueprint ini.

---

## Persiapan sebelum menempel (1 menit)
1. Buat folder repo baru, mis. `wm-posture-vote`.
2. Taruh: `AGENTS.md` dan `README.md` di root; sisanya (`PRD.md`, `ERD.md`, `Schema.md`, `Data-model.md`, `RLS-Policies.md`, `Migration.md`, `implementation_plan.md`, `Audit-log.md`) di folder `docs/`. (Paket zip sudah berstruktur seperti ini.)
3. Siapkan: project Supabase kosong (URL + anon key) dan repo GitHub.

---

## PROMPT (salin dari sini)

```
Kamu akan membangun proyek "WM Posture Vote" dari blueprint yang sudah ada di repo ini. Kerjakan dengan disiplin dokumen.

KONTEKS
Website voting interaktif: peserta scan QR (kiri = "Saat badan membungkuk", kanan = "Saat badan condong ke belakang"), vote tercatat tanpa login (Supabase Anonymous Sign-in, 1 suara per perangkat), dan layar live menampilkan hasil real-time dengan animasi serta figur postur 3D. QR memiliki logo WM di tengahnya. Hosting GitHub Pages, database Supabase. Peserta 100-200. Ada mode test (simulasi vote + reset). UI berbahasa Indonesia.

LANGKAH 0 — BACA DULU (jangan menulis kode sebelum ini)
1. Baca AGENTS.md (aturan kerja) lalu docs/Audit-log.md, docs/implementation_plan.md, docs/PRD.md, docs/Schema.md, docs/Data-model.md, docs/RLS-Policies.md, docs/Migration.md, docs/ERD.md.
2. Buat CLAUDE.md berisi satu baris: @AGENTS.md
3. Cari Design Kit: folder bernama "Design-Kit" (atau mirip) di dalam folder "asset" atau "tax officer" di komputer ini. Gunakan Glob. Bila kandidat lebih dari satu atau tidak ketemu, TANYA saya, jangan menebak.
4. Dari Design Kit ambil: logo WM (untuk tengah QR dan header), palet warna, font, aturan komponen. Salin hanya yang dipakai ke public/assets/, ringkas token ke src/styles/tokens.css dan docs/design-notes.md. Jangan mengarang warna/font di luar Design Kit.
5. Laporkan ringkasan pemahamanmu (maks 10 baris) + daftar pertanyaan yang benar-benar menghalangi (nama repo GitHub, dll.). Tunggu jawaban hanya untuk hal yang memblokir; sisanya pakai default di dokumen dan catat sebagai DECISION di Audit-log.

CARA KERJA
- Ikuti docs/implementation_plan.md fase P0 sampai P7 secara BERURUTAN. Tiap fase punya gate. Jangan lanjut bila gate belum lulus; tulis hasil gate di Audit-log.
- Sebelum mengubah apa pun: cek Bug Registry dan entri terbaru di Audit-log agar tidak mengulang bug atau merusak fitur lama.
- Setelah SETIAP perubahan (fitur, fix, refactor, konfigurasi, dokumen, DB): tambahkan entri di docs/Audit-log.md sesuai format. Bug baru masuk Bug Registry lengkap dengan akar masalah, pencegahan, dan tes regresi.
- Perubahan database hanya lewat migration baru di supabase/migrations/ (isi awal dari docs/Migration.md 0001-0004). Update Schema.md dan RLS-Policies.md di commit yang sama.
- Langkah yang butuh dashboard Supabase (aktifkan Anonymous sign-ins, naikkan rate limit sign-in anonim, set passphrase admin) — berikan instruksi jelas kepada saya, tunggu konfirmasi, lalu catat di Audit-log. Jangan pernah meminta atau memakai service_role key, dan jangan menaruh passphrase/secret di repo.
- Commit kecil dan bermakna per tugas. Jalankan typecheck dan build sebelum menyatakan selesai.

SPESIFIKASI PENTING (detail lengkap ada di docs/)
1. Vote page: auto-submit (flag AUTO_SUBMIT=true), state lengkap (loading, sukses, sudah vote, belum buka, ditutup, error+retry), ringan, TANPA Three.js dan TANPA Realtime.
2. Live page: dua QR di kiri dan kanan memakai qr-code-styling (errorCorrectionLevel H, logo WM di tengah maksimal 22% lebar QR, ada margin logo, kontras tinggi), angka total/persen, bar tarik-tambang, update Realtime pada vote_tally + fallback polling 2 detik, digabung per requestAnimationFrame. Tombol fullscreen, cursor auto-hide, hormati prefers-reduced-motion, mode ?q=low.
3. Figur 3D: Three.js, mannequin procedural (tanpa aset eksternal wajib), pose netral/bungkuk/belakang dikonfigurasi di src/three/posture.config.ts (sudut sendi dalam derajat, mudah disetel), animasi loop netral→pose→netral, pulse + partikel +1 saat vote masuk, "heat" pada tulang belakang sesuai porsi suara memakai warna Design Kit. Target 60 fps, minimal 45 fps. Fallback 2D bila WebGL gagal. Dispose resource dengan benar.
4. Admin: halaman terpisah, passphrase via RPC admin_login_check (tidak disimpan di storage), set status, reset (konfirmasi ketik slug), simulasi vote hanya di sesi test.
5. Keamanan: ikuti RLS-Policies.md persis. Jalankan tes RLS dan buat scripts/rls-smoke.mjs. votes tidak boleh masuk Realtime.
6. Deploy: Vite base mengikuti nama repo; workflow GitHub Actions build + deploy ke Pages; env VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY dari Actions variables.

MATERI VOTING
Teks pertanyaan, copy final, konten pasca-vote, dan penyetelan sudut pose BELUM ada. Pakai placeholder {{PERTANYAAN_VOTING}} dan jangan mengarang isi final. Saya akan memberi materinya nanti; saat itu update lewat migration baru + posture.config.ts + catat di Audit-log.

OUTPUT AKHIR YANG SAYA HARAPKAN
Repo berjalan: npm run dev menampilkan vote/live/admin; migration terpasang; tes RLS lulus; simulasi 200 vote mulus; QR berlogo terbaca; Audit-log terisi lengkap; README checklist hari-H akurat.

Mulai dari LANGKAH 0 sekarang.
```

---

## Prompt lanjutan (siap pakai nanti)

**Saat materi sudah ada**
```
Materi voting sudah siap (terlampir/di folder materi/). Baca Audit-log dulu. Update: teks pertanyaan (migration baru), copy UI di vote/live, konten pasca-vote bila ada, dan sudut pose di posture.config.ts sesuai materi. Jalankan regression checklist R-01..R-18 yang relevan dan catat di Audit-log.
```

**Saat ada bug**
```
Ada bug: [gejala]. Baca Bug Registry dan entri Audit-log terbaru dulu. Buat entri BUG baru (gejala, akar masalah, pencegahan, tes regresi), perbaiki seminimal mungkin, tambahkan tes regresi, jalankan checklist terkait, lalu catat di Audit-log.
```

**Saat tambah fitur**
```
Tambah fitur: [deskripsi]. Baca Audit-log dan PRD dulu. Sebutkan area lain yang berisiko terdampak, update dokumen terkait (PRD/Schema/RLS bila perlu), implementasi, jalankan regression checklist, lalu catat di Audit-log.
```
