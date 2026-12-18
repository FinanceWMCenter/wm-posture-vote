# PRD — WM Posture Vote (Voting QR + Live Report)

> Status: **v0.3 (konsep satu QR, hasil hanya di admin — AL-0019; menggantikan v0.2/AL-0002 di bagian yang bertentangan)** · Pemilik: Finance/Ops WM Center

## 1. Ringkasan
Website voting sederhana untuk acara. Peserta scan **satu QR** (dicetak/ditaruh di kotak atau ditampilkan panitia), lalu di HP **memilih 1 atau 2** dan menekan **Kirim pilihan**. HP dan layar besar hanya menampilkan **berapa orang yang sudah memilih**. **Hasil per pilihan hanya terlihat di halaman admin** — tidak pernah ditampilkan ke publik, juga setelah voting ditutup. Tanpa login. Satu HP = satu suara.

Opsi voting:
| Key | Label |
|---|---|
| `bungkuk` | Saat badan membungkuk |
| `belakang` | Saat badan condong ke belakang |

## 2. Tujuan
1. Peserta selesai vote dalam < 10 detik sejak scan (pilih + Kirim), tanpa daftar/login.
2. Jumlah pemilih di layar besar naik real-time (< 2 detik dari vote ke layar); di HP diperbarui berkala (≤ 10 dtk).
3. Pilihan diperagakan ilustrasi postur beranimasi (di HP dan layar besar) agar jelas maksudnya.
4. Ringan dan aman untuk acara internal 100-200 peserta; tidak ada data pribadi.
5. Bisa dites sebelum acara (sesi test + simulasi) tanpa mengotori data live.

## 3. Non-tujuan
- Tidak ada login, profil, atau data pribadi peserta.
- Tidak menjamin anti-kecurangan 100% (lihat §9).
- Tidak ada ganti pilihan setelah suara terkirim.
- Tidak ada jadwal buka/tutup otomatis; semua manual oleh admin.
- Tidak ada reveal hasil di layar publik (AL-0019); hasil diumumkan panitia dari halaman admin.
- ~~Tidak ada export CSV~~ — dibatalkan: user meminta tabel data + CSV di admin (AL-0025).
- Tidak ada figur 3D (ilustrasi 2D, AL-0002).

## 4. Pengguna
| Peran | Akses | Kebutuhan |
|---|---|---|
| Peserta | `vote.html?s=<slug>` via satu QR (mobile) | Lihat 2 pilihan beranimasi, pilih, kirim, lihat jumlah pemilih |
| Penonton layar | `live.html?s=<slug>` (proyektor/TV, opsional) | Pertanyaan, 2 pilihan beranimasi, jumlah orang yang sudah memilih |
| Panitia/Admin | `admin.html` (URL tidak dipublikasikan + passphrase) | Hasil per pilihan (live), buka/tutup, tabel data suara + unduh CSV, riwayat admin, reset, simulasi (test), unduh QR |

## 5. User Flow
**Peserta**
1. Scan QR → buka `vote.html?s=<slug>`.
2. Bila `open`: tampil pertanyaan, **"N orang sudah memilih"**, dan dua kartu pilihan (Pilihan 1 / Pilihan 2) masing-masing dengan figur beranimasi. Ketuk satu kartu (tertandai ✓), lalu tekan **"Kirim pilihan"** (tombol aktif setelah memilih; pilihan bisa diganti sebelum kirim).
3. Terkirim → **"Terima kasih! Suaramu sudah tercatat."** + kartu pilihanmu + "Hasil akan diumumkan oleh panitia." Jumlah pemilih ikut naik.
4. Scan lagi / reload → **"Kamu sudah memilih"** + pilihannya. Tidak ada suara kedua.
5. Sesi `draft` → "Voting belum dibuka" (halaman terbuka otomatis saat voting dimulai). Sesi `closed` → "Voting sudah ditutup".
6. Tautan lama per pilihan (`&o=<key>`) masih berfungsi: pilihan itu sudah tertandai, tetap harus Kirim.

Di balik layar (tak terlihat peserta): browser menyimpan **kode perangkat acak** di localStorage. Kode ini dikirim bersama vote ke fungsi database `cast_vote`, yang menolak kode yang sudah pernah dipakai di sesi itu. Setelah admin reset, HP bisa memilih lagi (BUG-002).

**Layar besar** (tanpa QR):
| Status sesi | Tengah layar |
|---|---|
| `draft` | "Voting segera dimulai" |
| `open` | Indikator LIVE + **jumlah orang yang sudah memilih** (angka naik, pulse netral) |
| `closed` | "Voting ditutup" + "Terima kasih!" + jumlah akhir + "Hasil akan diumumkan oleh panitia" |
Kiri/kanan: label pilihan + figur beranimasi (keduanya selalu bergerak; tidak ada pemenang di layar).

**Admin**: masuk passphrase → pilih sesi (TEST/ACARA) → lihat **hasil per pilihan (diperbarui otomatis)** → **Buka voting** / **Tutup voting** → unduh/salin **QR untuk peserta** → lihat **tabel data suara** / **unduh CSV** / riwayat admin → simulasi (hanya sesi test) → reset (konfirmasi ketik slug).

**Hari-H (ringkas)**: H-1 uji di sesi test (QR test, simulasi + ≥ 6 HP, tutup, cek angka admin, reset) → cetak QR sesi acara → hari-H (opsional) layar besar `live.html?s=wm-posture-live` → admin Buka → peserta vote → admin Tutup → panitia umumkan hasil dari admin.

## 6. Fitur & Kebutuhan Fungsional
| ID | Fitur | Prioritas |
|---|---|---|
| F-01 | Halaman vote mobile: 2 kartu pilihan berfigur + Kirim, state: loading / pilih / mengirim / sukses / sudah vote / belum buka / ditutup / tidak ditemukan / error-retry; jumlah pemilih | Must |
| F-02 | 1 suara per perangkat: kode perangkat di localStorage + RPC `cast_vote` + UNIQUE (session_id, voter_token) | Must |
| F-03 | Layar besar: jumlah pemilih realtime (Supabase Realtime pada `vote_sessions`) + fallback polling 2 dtk | Must |
| F-04 | Satu QR berlogo WM per sesi (error correction H, logo ≤ 22% lebar QR, zona sepi), diunduh dari admin | Must |
| F-05 | Hasil per pilihan **hanya** lewat RPC admin berpassphrase; tidak bisa diakses publik di status apa pun | Must |
| F-06 | Ilustrasi postur 2D (SVG) per opsi dengan animasi pose (HP + layar besar) | Must |
| F-07 | Mode test: sesi `is_test`, simulasi vote, reset | Must |
| F-08 | Admin: hasil live, buka/tutup, reset, QR, passphrase | Must |
| F-08b | Admin: tabel data suara (no urut, waktu, pilihan, asli/simulasi; 100 terbaru, auto-update), unduh CSV semua suara, riwayat aksi admin. Tanpa kode perangkat/data pribadi (AL-0025) | Must |
| F-09 | Pakai Design Kit lokal (warna, font, logo) | Must |

## 7. Spesifikasi Layar Besar (16:9, juga tahan 4:3 dan 21:9)
- **Kiri**: "Pilihan 1", label, ilustrasi pose `bungkuk` (mengisi sisa tinggi).
- **Kanan**: mirror, "Pilihan 2", ilustrasi pose `belakang`.
- **Tengah**: logo, judul/pertanyaan, status, jumlah orang yang sudah memilih (besar), petunjuk.
- **Event vote (open)**: angka tween 600 ms + pulse netral di tengah. Tidak ada efek per sisi.
- **Burst handling**: update realtime digabung per `requestAnimationFrame`.
- Tombol fullscreen, kursor otomatis hilang 3 dtk, `prefers-reduced-motion` dihormati.

## 8. Spesifikasi Ilustrasi 2D
- SVG inline buatan sendiri (tanpa aset eksternal wajib), segmen berhirarki: pelvis → lumbar → thoracic → neck → head; lengan; kaki.
- Pose di `src/figure/posture.config.ts` (sudut segmen dalam derajat):
  - `netral`: tegak.
  - `bungkuk`: fleksi ke depan, kepala turun.
  - `belakang`: condong ke belakang, pinggul maju, dada terbuka.
- Animasi loop netral → pose → netral (rAF), pause saat tab tersembunyi; reduced-motion → pose statis.
- Warna dari Design Kit; garis tegas agar jelas dari jauh dan di layar HP.

## 9. Keamanan & Batasan
- Anon key Supabase bersifat publik; keamanan ada di **RLS + grant + RPC** (RLS-Policies.md). `service_role` key **dilarang** ada di repo/frontend.
- Tabel `votes` **tertutup total** untuk publik. Vote hanya lewat RPC `cast_vote` yang mengecek: sesi ada & `open`, opsi valid milik sesi, kode perangkat belum dipakai.
- Publik hanya bisa membaca `vote_sessions` (termasuk `total_votes`, `reset_count`) dan `vote_options`. Angka per opsi **hanya** lewat RPC admin (`admin_get_results`); `get_results` tidak lagi di-grant ke publik (0007).
- Admin lewat RPC `SECURITY DEFINER` + passphrase ter-hash (bcrypt) di DB; salah passphrase ditunda 1 dtk.
- **Batasan 1 suara**: hilang jika peserta hapus data browser / incognito / pindah browser/HP. Diterima untuk acara internal.
- **Batasan spam**: orang yang paham teknis bisa memanggil `cast_vote` berulang dengan kode acak lewat skrip. Diterima (acara internal); admin memantau angka.
- Tidak butuh Anonymous Sign-in maupun pengaturan rate limit Auth.

## 10. Non-Fungsional
| Aspek | Target |
|---|---|
| Kapasitas | 200 peserta, burst ±100 vote/menit |
| Latensi vote→layar besar | < 2 dtk (p95) |
| Beban polling HP | 1 request/10 dtk per HP yang terbuka (berhenti saat tab tersembunyi) |
| Waktu muat vote.html | < 2 dtk di 4G, JS vote ≤ 150 KB gzip |
| Browser | Chrome/Safari mobile 2 versi terakhir; layar besar di Chrome desktop |
| Bahasa UI | Indonesia |
| Hosting | GitHub Pages (static), Supabase free tier |

## 11. Metrik Keberhasilan
- 0 vote ganda dari perangkat yang sama pada uji coba.
- Simulasi 200 vote: layar tetap ≥ 45 fps, total akhir == jumlah di DB == jumlah di admin.
- ≥ 95% HP uji (iOS + Android, ≥ 6 perangkat) berhasil vote dari scan pertama.
- QR cetak terbaca dari scan pertama oleh kamera bawaan & Google Lens.
- Angka per opsi tidak bisa diambil lewat API publik di status apa pun.

## 12. Open Questions
1. Konten edukasi setelah vote (jika ada) dan sumbernya.
2. Ukuran/penempatan QR cetak ("kotak") di lokasi acara.

## 13. Risiko
| Risiko | Dampak | Mitigasi |
|---|---|---|
| Salah ketuk pilihan | Salah pilih | Pilihan tertandai ✓ dan bisa diganti; baru tercatat setelah "Kirim pilihan" |
| Spam `cast_vote` via skrip | Angka tidak akurat | Diterima (acara internal); pantau angka admin; reset bila perlu |
| Supabase free project ter-pause | Semua gagal | Buka dashboard H-1 dan hari-H; health check di README |
| QR dengan logo tidak terbaca | Vote macet | Error correction H, logo kecil, zona sepi, kontras tinggi, uji cetak |
| Webview scanner (in-app) memakai storage terpisah | Bisa vote lagi dari app lain | Diterima; uji scanner bawaan iOS/Android + Google Lens |
| Regresi saat tambah fitur | Fitur lama rusak | Wajib baca/isi `Audit-log.md`, jalankan regression checklist |
