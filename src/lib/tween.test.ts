import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { easeOutCubic, tweenNumber } from './tween';

describe('easeOutCubic', () => {
  it('0 → 0, 1 → 1, dijepit di luar rentang', () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(-1)).toBe(0);
    expect(easeOutCubic(2)).toBe(1);
  });
});

describe('tweenNumber', () => {
  let now = 0;
  let frames: ((t: number) => void)[] = [];
  const tick = (ms: number) => {
    now += ms;
    frames.splice(0).forEach((cb) => cb(now));
  };

  beforeEach(() => {
    now = 0;
    frames = [];
    vi.stubGlobal('performance', { now: () => now });
    vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => void) => frames.push(cb));
    vi.stubGlobal('cancelAnimationFrame', () => {
      frames = [];
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('reduced motion → langsung nilai akhir, tanpa frame', () => {
    const seen: number[] = [];
    tweenNumber(0, 50, 600, (v) => seen.push(v), true);
    expect(seen).toEqual([50]);
    expect(frames.length).toBe(0);
  });

  it('naik bulat, monoton, berakhir tepat di nilai akhir', () => {
    const seen: number[] = [];
    tweenNumber(10, 210, 600, (v) => seen.push(v), false);
    for (let i = 0; i < 50 && frames.length; i++) tick(16);
    expect(seen[seen.length - 1]).toBe(210);
    expect(seen.every((v) => Number.isInteger(v))).toBe(true);
    expect(seen.every((v, i) => i === 0 || v >= seen[i - 1])).toBe(true);
    expect(frames.length).toBe(0);
  });

  it('dibatalkan → berhenti di tengah', () => {
    const seen: number[] = [];
    const cancel = tweenNumber(0, 100, 600, (v) => seen.push(v), false);
    tick(100);
    cancel();
    tick(1000);
    expect(seen[seen.length - 1]).toBeLessThan(100);
  });
});
