import { describe, expect, it, vi } from 'vitest';

// Pustaka QR butuh DOM; yang dites di sini hanya pembentuk URL.
vi.mock('qr-code-styling', () => ({ default: class {} }));
const { voteUrl, QR_LOGO_SIZE } = await import('./qr');

describe('voteUrl', () => {
  it('GitHub Pages: base repo + vote.html + s & o', () => {
    expect(voteUrl('https://wmcenter.github.io', '/wm-posture-vote/', 'wm-posture-live', 'bungkuk')).toBe(
      'https://wmcenter.github.io/wm-posture-vote/vote.html?s=wm-posture-live&o=bungkuk',
    );
  });
  it('dev: base "/"', () => {
    expect(voteUrl('http://192.168.1.5:5173', '/', 'wm-posture-test', 'belakang')).toBe(
      'http://192.168.1.5:5173/vote.html?s=wm-posture-test&o=belakang',
    );
  });
  it('base tanpa garis miring akhir tetap benar', () => {
    expect(voteUrl('https://x.io', '/repo', 'abc', 'k1')).toBe('https://x.io/repo/vote.html?s=abc&o=k1');
  });
  it('satu QR per sesi (AL-0019): tanpa optionKey → tanpa parameter o', () => {
    expect(voteUrl('https://financewmcenter.github.io', '/wm-posture-vote/', 'wm-posture-live')).toBe(
      'https://financewmcenter.github.io/wm-posture-vote/vote.html?s=wm-posture-live',
    );
  });
  it('logo ≤ 22% lebar QR (KR-05)', () => {
    expect(QR_LOGO_SIZE).toBeLessThanOrEqual(0.22);
  });
});
