# Design Notes — WM Posture Vote

Ringkasan pemakaian Design Kit WM Center di proyek ini (AL-0003). Jangan mengarang warna/font baru; semua lewat token.

## Sumber
- Design Kit: `C:\Aset WM Center\design-kit\` (dibuat 19 Okt 2026 dari sistem Aset WM Center). Satu-satunya kandidat yang ditemukan; folder Tax Officer (`C:\Tax Officer`, `D:\Backup-WM\tax-officer`, `G:\My Drive\Backup-WM\tax-officer`, Desktop `Deck Tax Officer`) tidak berisi Design Kit.
- Acuan utama: `DESIGN-GUIDE.md`, `tokens/wm-tokens.css`, `tokens/wm-components.css`.

## Yang disalin
| Di repo | Dari Design Kit | Dipakai untuk |
|---|---|---|
| `src/styles/tokens.css` | `tokens/wm-tokens.css` (apa adanya + header) | Semua warna, radius, bayangan, font, mode gelap |
| `src/styles/components.css` | subset `tokens/wm-components.css` (tombol, form dasar, kartu, badge, pesan, logo-auto) | Komponen vote/admin |
| `public/assets/logo-wm-center-navy.png` | `logo/` | Header di latar terang |
| `public/assets/logo-wm-center-white.png` | `logo/` | Layar live (gelap) |
| `public/assets/icon-512.png` | `logo/` | **Logo di tengah QR** (persegi, sudah ada bingkai putih) |
| `public/assets/favicon-32.png`, `apple-touch-icon-180.png` | `logo/` | Ikon tab / layar utama HP |

## Token penting
| Peran | Token | Terang | Gelap |
|---|---|---|---|
| Primer (tombol utama "Kirim pilihan") | `--primary` | `#0e234e` | `#7ea4f0` |
| Sekunder (tautan "Bukan ini? Pilih …", fokus) | `--secondary` | `#2051b4` | `#6f98ec` |
| Aksen | `--brand-orange` (teks di atasnya **selalu** `--brand-orange-foreground`) | `#ef8422` | `#e8862a` |
| Latar / kartu | `--background` / `--card` | `#f7f8fb` / `#ffffff` | `#0a1020` / `#111a2e` |
| Teks / redup | `--foreground` / `--muted-foreground` | `#0f1b33` / `#5b6a85` | `#e6ebf5` / `#94a3c0` |
| **Opsi 1 `bungkuk`** | `--viz-1` (biru) | `#2051b4` | `#4f82e0` |
| **Opsi 2 `belakang`** | `--viz-2` (oranye) | `#ef8422` | `#d4720f` |

Aturan Design Kit §2.6: grafik memakai dua warna kategori `--viz-1`/`--viz-2`. Karena itu opsi 1 = biru dan opsi 2 = oranye, konsisten di kartu pilihan HP, sisi layar besar, bar hasil admin, dan ilustrasi.

## Tema per halaman
| Halaman | Tema | Alasan |
|---|---|---|
| `vote.html` | ikut perangkat (terang/gelap) | HP peserta |
| `live.html` | dipaksa gelap (`data-theme="dark"`) | Lebih terbaca dan tidak menyilaukan di proyektor |
| `admin.html`, `index.html` | ikut perangkat | — |

## Huruf
Tumpukan font bawaan perangkat (`--font-sans`), sama dengan sistem asli. Instrument Sans **tidak** dimuat (hindari request eksternal; tampilan asli pun tidak memuatnya). Angka besar memakai `font-variant-numeric: tabular-nums` agar tween tidak bergoyang.

## QR
- `qr-code-styling`, error correction **H**, logo `icon-512.png` ≤ 22% lebar QR, margin logo.
- Modul QR **gelap di atas terang** agar mudah dipindai, juga di layar live yang gelap: QR ditaruh di kotak putih. Pustaka QR butuh string warna, jadi nilainya diambil dari token tema terang: modul `#0e234e` (`--primary` terang), latar `#ffffff` (`--card` terang). Tidak ada warna baru.
- Sejak AL-0019 hanya **satu QR per sesi**, dibuat di halaman admin (kartu "QR untuk peserta", `--qr-tile: #ffffff` = `--card` terang) dan diunduh sebagai PNG 1200 px dengan **zona sepi 120 px** (±4 modul) untuk dicetak. Layar besar tidak lagi menampilkan QR.
- QR sesi ACARA siap pakai (AL-0026): `public/assets/qr-vote-acara.png` (1200 px, zona sepi 120 px). Buat ulang dari admin bila domain/base/slug berubah.

## Halaman admin (P6, AL-0018)
- Tema ikut perangkat; kartu `wm-card`, tombol `wm-btn-*`, badge status `wm-badge` (terbuka = `is-good`, ditutup = `is-critical`, belum dibuka = netral), selalu dengan teks.
- Bar hasil memakai slot opsi yang sama dengan layar live: opsi 1 `--viz-1`, opsi 2 `--viz-2`, latar bar `--viz-grid`. Opsi unggul ditandai teks " · unggul" (bukan warna saja).
- Tombol "Tutup voting" oranye (`wm-btn-orange`, teks navy sesuai aturan kit) karena aksi utama saat acara; reset `wm-btn-danger`.
- Tab sesi aktif: garis bawah oranye (pola `wm-card-brand`). Grid kartu `auto-fit` (2 kolom di laptop, 1 kolom di HP).
- **Tabel data & riwayat (AL-0025)**: kartu lebar penuh (`.admin-wide`), tabel di wadah bergulir dengan header lengket, angka `tabular-nums`, titik warna slot + teks "Pilihan 1/2" (warna tidak sendirian). Di layar < 34rem label pilihan disembunyikan (tetap di CSV & layar lebar). Urutan kartu: Hasil, Voting, **Data suara**, QR, (Simulasi), Reset, **Riwayat admin**.

## Halaman vote (HP, AL-0019)
- Dua **kartu pilihan berfigur** berdampingan (satu kolom bila layar < ±330 px): garis atas warna slot, eyebrow "Pilihan 1/2" warna slot, figur beranimasi, label tebal.
- Terpilih: garis tepi warna slot + cincin lembut + tanda ✓ dalam lingkaran warna slot (✓ navy di atas oranye, aturan kit); kartu lain diredupkan. Jadi status terpilih tidak hanya lewat warna.
- Penghitung "N orang sudah memilih" berupa pil `--accent` di bawah pertanyaan.
- Setelah kirim: kartu ringkas "Pilihanmu" (figur tetap bergerak) + "Hasil akan diumumkan oleh panitia."

## Layar besar (P4 AL-0009, diubah AL-0019)
- Grid 3 kolom: sisi pilihan (kiri `--viz-1`, kanan `--viz-2`) dan tengah (logo putih, judul, badge status, jumlah pemilih). Sisi kiri/kanan memakai **CSS subgrid** agar label dan figur selalu sejajar walau label beda jumlah baris (4:3).
- Tanpa QR dan tanpa reveal (AL-0019): figur mengisi sisa tinggi sisi (≥ 69% tinggi layar di 16:9, 4:3, 21:9).
- Badge status memakai `wm-badge`: draft netral, open `is-good` + titik berkedip, closed `is-warning`. Selalu teks + warna, sesuai aturan status Design Kit.
- Pulse netral = cincin `--primary` di angka total + "+N", sama untuk vote mana pun.
- Ditutup: badge `is-warning` "Voting ditutup" + "Terima kasih!" + jumlah akhir; hasil per pilihan tidak pernah tampil.
- Reduced motion: tanpa pulse/kedip; figur diam di pose penuh.

## Ilustrasi postur (P5 AL-0014, siluet AL-0023)
- Figur **berdiri, tampak samping**, SVG buatan sendiri (`src/figure/`). Kiri menghadap kanan, kanan dicerminkan → keduanya menghadap ke tengah.
- **Siluet orang** (AL-0023, permintaan user "gambar orangnya ga proper"): badan bervolume dari profil `TORSO` (lebar ke punggung/depan sepanjang tulang belakang), celana, sepatu, baju + lengan baju, lengan bawah & tangan, kepala dengan rambut, telinga, hidung, mata.
- **Tulang belakang "x-ray"**: jalur warna kartu (sedikit bernuansa slot) di dalam badan dekat permukaan punggung, di atasnya ruas-ruas putus-putus warna slot (`--viz-1`/`--viz-2`). **Area pegal** = lingkaran blur warna slot di punggung bawah, opasitas naik mengikuti kedalaman pose.
- Warna hanya campuran token (`color-mix` dari `--viz-ink`, `--card`, `--foreground`/`--background`), variabel `--fig-*` di `figure.css`; mode gelap memakai campuran terbalik agar kulit tetap paling terang dan rambut/sepatu paling gelap. Bayangan lantai `--viz-grid`.
- Sendi bahu digeser 4 unit ke depan garis tulang belakang (`shoulderForward`) sehingga lengan tidak menutupi ruas; ruas digambar di atas baju (gaya x-ray).
- Bentuk tebal & ujung bulat agar terbaca dari jauh. Pose disetel di `src/figure/posture.config.ts`.
- Penyetelan dari target awal PRD §8: `bungkuk` dada ±46° (sesuai target ±45°); `belakang` dada ±32° (target awal ±20° kurang terbaca di layar), panggul maju 12 unit, kepala mengimbangi.
- Gaya figur ada di `src/styles/figure.css` (dipakai HP & layar besar). Sejak AL-0019 kedua figur selalu beranimasi (tidak ada pemenang di layar).

## Deviasi sadar dari Design Kit
- Design Kit untuk aplikasi kerja menyebut "tanpa ilustrasi besar dan animasi berlebihan". Layar besar dan halaman vote adalah tampilan acara, dan PRD meminta ilustrasi postur beranimasi. Kompromi: hanya dua warna merek, gerak singkat, tanpa gradien mencolok, dan `prefers-reduced-motion` mematikan animasi.
- Teks UI tanpa emoji (sesuai Design Kit §3).
