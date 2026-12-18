// QR berlogo WM (qr-code-styling). Acuan: PRD F-04, design-notes.md §QR, KR-05.
import QRCodeStyling from 'qr-code-styling';

// Pustaka QR butuh string warna. Nilai = token tema TERANG Design Kit (design-notes.md):
// modul gelap di atas putih agar mudah dipindai, juga di layar live yang bertema gelap.
const QR_DARK = '#0e234e'; // --primary (terang)
const QR_LIGHT = '#ffffff'; // --card (terang)
/** Logo maksimal 22% lebar QR (KR-05). icon-512.png sudah berbingkai putih. */
export const QR_LOGO_SIZE = 0.22;

/**
 * URL halaman vote. Konsep sekarang (AL-0019): satu QR per sesi, tanpa `optionKey`; peserta memilih di HP.
 * `optionKey` hanya untuk kompatibilitas tautan lama per pilihan.
 */
export function voteUrl(origin: string, baseUrl: string, slug: string, optionKey?: string): string {
  const u = new URL(`${baseUrl.replace(/\/?$/, '/')}vote.html`, origin);
  u.searchParams.set('s', slug);
  if (optionKey) u.searchParams.set('o', optionKey);
  return u.toString();
}

/**
 * Render QR berlogo ke `container`; kembalikan objeknya (mis. untuk `download` PNG di admin).
 * `marginPx` = zona sepi putih di sekeliling QR (wajib untuk QR cetak, ±4 modul); 0 bila wadah sudah berbingkai putih.
 */
export function renderQr(container: HTMLElement, data: string, logoUrl: string, sizePx = 640, marginPx = 0): QRCodeStyling {
  const qr = new QRCodeStyling({
    type: 'svg',
    width: sizePx,
    height: sizePx,
    margin: marginPx,
    data,
    image: logoUrl,
    qrOptions: { errorCorrectionLevel: 'H' },
    dotsOptions: { type: 'square', color: QR_DARK },
    cornersSquareOptions: { type: 'square', color: QR_DARK },
    cornersDotOptions: { type: 'square', color: QR_DARK },
    backgroundOptions: { color: QR_LIGHT },
    imageOptions: { imageSize: QR_LOGO_SIZE, margin: 4, hideBackgroundDots: true, crossOrigin: 'anonymous' },
  });
  container.replaceChildren();
  qr.append(container);
  return qr;
}
