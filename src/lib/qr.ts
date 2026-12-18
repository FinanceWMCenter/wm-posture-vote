// QR berlogo WM (qr-code-styling). Acuan: PRD F-04, design-notes.md §QR, KR-05.
import QRCodeStyling from 'qr-code-styling';

// Pustaka QR butuh string warna. Nilai = token tema TERANG Design Kit (design-notes.md):
// modul gelap di atas putih agar mudah dipindai, juga di layar live yang bertema gelap.
const QR_DARK = '#0e234e'; // --primary (terang)
const QR_LIGHT = '#ffffff'; // --card (terang)
/** Logo maksimal 22% lebar QR (KR-05). icon-512.png sudah berbingkai putih. */
export const QR_LOGO_SIZE = 0.22;

/** URL halaman vote untuk satu opsi. `origin` = origin halaman live (Pages/LAN/dev). */
export function voteUrl(origin: string, baseUrl: string, slug: string, optionKey: string): string {
  const u = new URL(`${baseUrl.replace(/\/?$/, '/')}vote.html`, origin);
  u.searchParams.set('s', slug);
  u.searchParams.set('o', optionKey);
  return u.toString();
}

export function renderQr(container: HTMLElement, data: string, logoUrl: string, sizePx = 640): void {
  const qr = new QRCodeStyling({
    type: 'svg',
    width: sizePx,
    height: sizePx,
    margin: 0,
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
}
