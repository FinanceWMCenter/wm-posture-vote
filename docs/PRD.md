# PRD — WM Posture Vote (Voting QR + Live Report)

> Status: **v0.2 (flow dikunci, AL-0002)** · Pemilik: Finance/Ops WM Center · Materi/konten voting: **menyusul** (lihat §12)

## 1. Ringkasan
Website voting sederhana untuk acara. Peserta scan QR di layar (kiri = opsi 1, kanan = opsi 2), menekan **Kirim pilihan**, dan suara tercatat. Selama voting, **layar live** hanya menampilkan **total suara** yang bertambah. Hasil per pilihan disembunyikan dan baru **di-reveal** saat admin menutup voting. Tanpa login. Satu HP = satu suara.

Opsi voting:
| Key | Label |
|---|---|
| `bungkuk` | Saat badan membungkuk |
| `belakang` | Saat badan condong ke belakang |

## 2. Tujuan
1. Peserta selesai vote dalam < 5 detik sejak scan (1 ketukan), tanpa daftar/login.
2. Total suara di layar live naik real-time (< 2 detik dari vote ke layar).
3. Momen *reveal* hasil yang menarik di proyektor saat voting ditutup.
4. Ringan dan aman untuk acara internal 100-200 peserta; tidak ada data pribadi.
5. Bisa dites sebelum acara (sesi test + simulasi) tanpa mengotori data live.

## 3. Non-tujuan
- Tidak ada login, profil, atau data pribadi peserta.
- Tidak menjamin anti-kecurangan 100% (lihat §9).
- Tidak ada ganti pilihan setelah suara terkirim.
- Tidak ada jadwal buka/tutup otomatis; semua manual oleh admin.
- Tidak ada export CSV (cukup lihat angka di admin / screenshot).
- Tidak ada figur 3D (diganti ilustrasi 2D, AL-0002).

## 4. Pengguna
| Peran | Akses | Kebutuhan |
|---|---|---|
| Peserta | `vote.html` via QR (mobile) | Scan, konfirmasi, lihat terima kasih |
| Penonton layar | `live.html` (proyektor/TV) | Lihat 2 QR + total live + reveal hasil |
| Panitia/Admin | `admin.html` (URL tidak dipublikasikan + passphrase) | Buka/tutup voting, reset, simulasi (test), lihat angka |

## 5. User Flow
**Peserta**
1. Scan QR kiri/kanan → buka `vote.html?s=<slug>&o=<key>`.
2. Halaman cek status sesi. Bila `open`: tampil pilihan sesuai QR + tombol besar **"Kirim pilihan"** + link kecil **"Bukan ini? Pilih [opsi lain]"**. (Param `o` kosong/salah → tampil dua tombol pilihan.)
3. Tekan Kirim → layar **"Terima kasih! Pilihanmu: X. Lihat layar untuk hasilnya."**
4. Scan lagi / reload → **"Kamu sudah memilih: X"**. Tidak ada suara kedua.
5. Sesi `draft` → "Voting belum dibuka". Sesi `closed` → "Voting sudah ditutup".

Di balik layar (tak terlihat peserta): browser menyimpan **kode perangkat acak** di localStorage. Kode ini dikirim bersama vote ke fungsi database `cast_vote`, yang menolak kode yang sudah pernah dipakai di sesi itu.

**Layar live**: QR **statis** (tidak berubah) sepanjang sesi, dari awal sampai akhir.
| Status sesi | Tengah layar |
|---|---|
| `draft` | "Voting segera dimulai" |
| `open` | Indikator LIVE + **total suara** (angka naik, pulse netral, tidak menunjukkan sisi mana yang bertambah) |
| `closed` | **Reveal**: persentase + bar per opsi naik dari 0, pemenang di-highlight, ilustrasi sisi pemenang beranimasi; seri → "Seri" |

**Admin**: masuk passphrase → pilih sesi → **Buka voting** / **Tutup voting** (memicu reveal) → reset (konfirmasi ketik slug) → simulasi vote (hanya sesi test) → lihat angka per opsi.

**Hari-H (ringkas)**: H-1 uji di sesi test (simulasi + ≥ 6 HP, tutup untuk cek reveal, reset) → hari-H layar live sesi `wm-posture-live` (status draft) → admin Buka → peserta vote → admin Tutup → reveal.

## 6. Fitur & Kebutuhan Fungsional
| ID | Fitur | Prioritas |
|---|---|---|
| F-01 | Halaman vote mobile dengan konfirmasi 1 ketukan, state: loading / pilih / mengirim / sukses / sudah vote / belum buka / ditutup / tidak ditemukan / error-retry | Must |
| F-02 | 1 suara per perangkat: kode perangkat di localStorage + RPC `cast_vote` + UNIQUE (session_id, voter_token) | Must |
| F-03 | Layar live: total suara realtime (Supabase Realtime pada `vote_sessions`) + fallback polling 2 dtk | Must |
| F-04 | QR statis berlogo WM di tengah (error correction H, logo ≤ 22% lebar QR) | Must |
| F-05 | Reveal hasil saat `closed`; angka per opsi tidak bisa diakses publik selama `open` | Must |
| F-06 | Ilustrasi postur 2D (SVG) per opsi dengan animasi pose | Must |
| F-07 | Mode test: sesi `is_test`, simulasi vote, reset | Must |
| F-08 | Admin: buka/tutup, reset, lihat angka, passphrase | Must |
| F-09 | Pakai Design Kit lokal (warna, font, logo) | Must |
| F-10 | Suara efek saat reveal (default mati) | Could |

## 7. Spesifikasi Layar Live (16:9, juga tahan 4:3 dan 21:9)
- **Kiri**: QR opsi 1 (min 28% tinggi layar), label, ilustrasi pose `bungkuk`.
- **Kanan**: mirror, QR opsi 2, ilustrasi pose `belakang`.
- **Tengah**: judul/pertanyaan, status, total suara besar.
- **Event vote (open)**: angka total tween 600 ms + pulse netral di tengah. Tidak ada efek per sisi (agar hasil tidak bocor).
- **Burst handling**: update realtime digabung per `requestAnimationFrame`.
- **Reveal (closed)**: bar & persen tumbuh ±1,2 dtk, pemenang di-highlight; reduced-motion → langsung tampil angka akhir. Bila sesi dibuka lagi → hasil disembunyikan lagi.
- Tombol fullscreen, kursor otomatis hilang 3 dtk, `prefers-reduced-motion` dihormati.

## 8. Spesifikasi Ilustrasi 2D
- SVG inline buatan sendiri (tanpa aset eksternal wajib), segmen berhirarki: pelvis → lumbar → thoracic → neck → head; lengan; kaki.
- Pose di `src/figure/posture.config.ts` (sudut segmen dalam derajat) agar mudah disetel setelah materi diterima:
  - `netral`: tegak.
  - `bungkuk`: fleksi ke depan (target awal ±45°), kepala turun.
  - `belakang`: condong ke belakang (target awal ±20°), pinggul maju, dada terbuka.
- Animasi loop netral → pose → netral via `transform` SVG (rAF/CSS), pause saat tab tersembunyi; reduced-motion → pose statis.
- Warna dari Design Kit; garis tegas agar jelas dari jauh.

## 9. Keamanan & Batasan
- Anon key Supabase bersifat publik; keamanan ada di **RLS + grant + RPC** (RLS-Policies.md). `service_role` key **dilarang** ada di repo/frontend.
- Tabel `votes` **tertutup total** untuk publik (tidak bisa baca/tulis langsung). Vote hanya lewat RPC `cast_vote` yang mengecek: sesi ada & `open`, opsi valid milik sesi, kode perangkat belum dipakai.
- Publik hanya bisa membaca `vote_sessions` (termasuk `total_votes`) dan `vote_options`. Angka per opsi hanya lewat `get_results` (sesi `closed`) atau RPC admin.
- Admin lewat RPC `SECURITY DEFINER` + passphrase ter-hash (bcrypt) di DB; salah passphrase ditunda 1 dtk.
- **Batasan 1 suara**: hilang jika peserta hapus data browser / incognito / pindah browser/HP. Diterima untuk acara internal; panitia mengumumkan "scan sekali saja".
- **Batasan spam**: orang yang paham teknis bisa memanggil `cast_vote` berulang dengan kode acak lewat skrip. Diterima untuk acara internal (tidak ada data sensitif); admin bisa memantau angka.
- Tidak butuh Anonymous Sign-in maupun pengaturan rate limit Auth.

## 10. Non-Fungsional
| Aspek | Target |
|---|---|
| Kapasitas | 200 peserta, burst ±100 vote/menit |
| Latensi vote→layar | < 2 dtk (p95) |
| Waktu muat vote.html | < 2 dtk di 4G, JS vote ≤ 150 KB gzip |
| Browser | Chrome/Safari mobile 2 versi terakhir; live di Chrome desktop |
| Bahasa UI | Indonesia |
| Hosting | GitHub Pages (static), Supabase free tier |

## 11. Metrik Keberhasilan
- 0 vote ganda dari perangkat yang sama pada uji coba.
- Simulasi 200 vote: layar tetap ≥ 45 fps, total akhir == jumlah di DB.
- ≥ 95% HP uji (iOS + Android, ≥ 6 perangkat) berhasil vote dari scan pertama.
- QR berlogo terbaca ≥ 95% dari jarak ±5 m di layar proyektor (uji nyata).
- Selama `open`, angka per opsi tidak bisa diambil lewat API publik.

## 12. Open Questions (menunggu materi/keputusan)
1. Teks pertanyaan voting dan copy final (placeholder: `{{PERTANYAAN_VOTING}}`).
2. Ilustrasi berdiri atau duduk? (default: berdiri).
3. Konten edukasi setelah vote / setelah reveal (jika ada) dan sumbernya.
4. Nama repo GitHub / domain final (menentukan `base` Vite dan URL di QR) — **wajib sebelum uji QR**.

## 13. Risiko
| Risiko | Dampak | Mitigasi |
|---|---|---|
| Kamera menangkap QR yang salah (2 QR satu layar) | Salah pilih | Konfirmasi "Kirim pilihan" + link ganti opsi sebelum kirim |
| Spam `cast_vote` via skrip | Angka tidak akurat | Diterima (acara internal); pantau angka admin; reset bila perlu |
| Supabase free project ter-pause | Semua gagal | Buka dashboard H-1 dan hari-H; health check di README |
| QR dengan logo tidak terbaca | Vote macet | Error correction H, logo kecil, kontras tinggi, uji jarak |
| Webview scanner (in-app) memakai storage terpisah | Bisa vote lagi dari app lain | Diterima; uji scanner bawaan iOS/Android + Google Lens |
| Regresi saat tambah fitur | Fitur lama rusak | Wajib baca/isi `Audit-log.md`, jalankan regression checklist |
