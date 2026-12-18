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

Aturan Design Kit §2.6: grafik memakai dua warna kategori `--viz-1`/`--viz-2`. Karena itu opsi 1 = biru dan opsi 2 = oranye, konsisten di QR label, bar reveal, dan ilustrasi.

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
- Kotak putih di belakang QR di `live.css` memakai variabel lokal `--qr-tile: #ffffff` dengan nilai yang sama (`--card` terang), karena tema live dipaksa gelap.

## Halaman admin (P6, AL-0018)
- Tema ikut perangkat; kartu `wm-card`, tombol `wm-btn-*`, badge status `wm-badge` (terbuka = `is-good`, ditutup = `is-critical`, belum dibuka = netral), selalu dengan teks.
- Bar hasil memakai slot opsi yang sama dengan layar live: opsi 1 `--viz-1`, opsi 2 `--viz-2`, latar bar `--viz-grid`. Opsi unggul ditandai teks " · unggul" (bukan warna saja).
- Tombol "Tutup voting & tampilkan hasil" oranye (`wm-btn-orange`, teks navy sesuai aturan kit) karena aksi utama saat acara; reset `wm-btn-danger`.
- Tab sesi aktif: garis bawah oranye (pola `wm-card-brand`). Grid kartu `auto-fit` (2 kolom di laptop, 1 kolom di HP).

## Layar live (P4, AL-0009)
- Grid 3 kolom: sisi pilihan (kiri `--viz-1`, kanan `--viz-2`) dan tengah (logo putih, judul, badge status, total). Sisi kiri/kanan memakai **CSS subgrid** agar label dan QR selalu sejajar walau label beda jumlah baris (4:3).
- Ukuran berbasis `vh`/`vw` + `clamp()`: QR 34% tinggi layar di 16:9, 4:3, 21:9 (PRD minimal 28%).
- Badge status memakai `wm-badge`: draft netral, open `is-good` + titik berkedip, closed `is-warning`. Selalu teks + warna, sesuai aturan status Design Kit.
- Pulse netral = cincin `--primary` di angka total + "+N", sama untuk vote mana pun.
- Reveal: QR memudar, kotak hasil (persen besar warna slot + jumlah suara) muncul di tempat yang sama; bar tarik-tambang dua warna; kartu pemenang diberi garis warna slot + sedikit membesar, kartu kalah diredupkan. Seri/nol suara tanpa highlight.
- Reduced motion: tanpa transisi/pulse/kedip; angka akhir langsung tampil.

## Ilustrasi postur (P5, AL-0014)
- Figur **berdiri, tampak samping**, SVG buatan sendiri (`src/figure/`). Kiri menghadap kanan, kanan dicerminkan → keduanya menghadap ke tengah.
- Warna hanya token: badan `--viz-ink`, lengan sedikit lebih redup, mata `--card`, bayangan lantai `--viz-grid`; **tulang belakang** = titik-titik warna slot (`--viz-1`/`--viz-2`) di tepi punggung; **area pegal** = lingkaran blur warna slot di punggung bawah, opasitas naik mengikuti kedalaman pose.
- Tulang belakang & area pegal digambar di atas lengan (gaya diagram) agar pesan utamanya tidak tertutup.
- Garis tebal & ujung bulat agar terbaca dari jauh. Pose disetel di `src/figure/posture.config.ts`.
- Penyetelan dari target awal PRD §8: `bungkuk` dada ±46° (sesuai target ±45°); `belakang` dada ±32° (target awal ±20° kurang terbaca di layar), panggul maju 12 unit, kepala mengimbangi.
- Reveal: figur pemenang terus beranimasi, yang kalah berdiri tegak dan sedikit redup; seri/nol → keduanya beranimasi.

## Deviasi sadar dari Design Kit
- Design Kit untuk aplikasi kerja menyebut "tanpa ilustrasi besar dan animasi berlebihan". Layar live adalah tampilan acara, dan PRD meminta ilustrasi postur serta animasi reveal. Kompromi: hanya dua warna merek, gerak singkat, tanpa gradien mencolok, dan `prefers-reduced-motion` mematikan animasi.
- Teks UI tanpa emoji (sesuai Design Kit §3).
