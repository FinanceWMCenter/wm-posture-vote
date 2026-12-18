// Animasi angka sederhana berbasis requestAnimationFrame.

export const easeOutCubic = (t: number): number => 1 - Math.pow(1 - Math.min(Math.max(t, 0), 1), 3);

export function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Animasikan angka dari `from` ke `to`. Kembalikan fungsi pembatal.
 * Bila reduced motion atau durasi 0 → langsung ke nilai akhir.
 */
export function tweenNumber(
  from: number,
  to: number,
  durationMs: number,
  onUpdate: (value: number) => void,
  reduced = prefersReducedMotion(),
): () => void {
  if (reduced || durationMs <= 0 || from === to) {
    onUpdate(to);
    return () => {};
  }
  let raf = 0;
  const t0 = performance.now();
  const step = (now: number) => {
    const p = easeOutCubic((now - t0) / durationMs);
    onUpdate(Math.round(from + (to - from) * p));
    if (p < 1) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}
