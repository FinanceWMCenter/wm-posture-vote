import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFigureLoop, type Figure } from './figure';

// Loop animasi dites dengan figur palsu (tanpa DOM SVG): yang dicek hanya keputusan render & rAF (R-13, R-14).
function fakeFigure(key: string) {
  const seen: number[] = [];
  const fig = { key, svg: {} as SVGSVGElement, render: (p: number) => void seen.push(p) } satisfies Figure;
  return { fig, seen, last: () => seen[seen.length - 1] };
}

describe('createFigureLoop', () => {
  let frames: ((t: number) => void)[];
  let listeners: Record<string, (() => void)[]>;
  let visibility: DocumentVisibilityState;
  let now: number;
  const tick = (ms: number) => {
    now += ms;
    frames.splice(0).forEach((cb) => cb(now));
  };

  beforeEach(() => {
    frames = [];
    listeners = {};
    visibility = 'visible';
    now = 0;
    vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => void) => frames.push(cb));
    vi.stubGlobal('cancelAnimationFrame', () => {
      frames = [];
    });
    vi.stubGlobal('performance', { now: () => now });
    vi.stubGlobal('document', {
      get visibilityState() {
        return visibility;
      },
      addEventListener: (t: string, cb: () => void) => (listeners[t] ??= []).push(cb),
      removeEventListener: (t: string, cb: () => void) => (listeners[t] = (listeners[t] ?? []).filter((x) => x !== cb)),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('loop: kedua figur bergerak dari tegak menuju pose', () => {
    const a = fakeFigure('bungkuk');
    const b = fakeFigure('belakang');
    createFigureLoop([a.fig, b.fig], () => false);
    expect(frames.length).toBe(1);
    tick(16);
    expect(a.last()).toBe(0);
    tick(1500); // lewat masa tahan tegak, sedang menuju pose
    expect(a.last()).toBeGreaterThan(0);
    expect(b.last()).toBe(a.last());
  });

  it('reduced motion: tanpa rAF, figur langsung di pose penuh', () => {
    const a = fakeFigure('bungkuk');
    createFigureLoop([a.fig], () => true);
    expect(frames.length).toBe(0);
    expect(a.seen).toEqual([1]);
  });

  it('tab tersembunyi → rAF berhenti; terlihat lagi → jalan lagi', () => {
    const a = fakeFigure('bungkuk');
    createFigureLoop([a.fig], () => false);
    visibility = 'hidden';
    listeners.visibilitychange.forEach((cb) => cb());
    expect(frames.length).toBe(0);
    visibility = 'visible';
    listeners.visibilitychange.forEach((cb) => cb());
    expect(frames.length).toBe(1);
  });

  it('reveal: pemenang loop, yang kalah diam tegak; tanpa figur loop → rAF berhenti', () => {
    const a = fakeFigure('bungkuk');
    const b = fakeFigure('belakang');
    const loop = createFigureLoop([a.fig, b.fig], () => false);
    loop.setModes({ bungkuk: 'loop', belakang: 'neutral' });
    tick(2500);
    expect(a.last()).toBeGreaterThan(0);
    expect(b.last()).toBe(0);
    loop.setModes({ bungkuk: 'neutral', belakang: 'neutral' });
    expect(frames.length).toBe(0);
    expect(a.last()).toBe(0);
  });

  it('stop: listener dilepas, tidak ada frame tersisa (R-14)', () => {
    const a = fakeFigure('bungkuk');
    const loop = createFigureLoop([a.fig], () => false);
    loop.stop();
    expect(frames.length).toBe(0);
    expect(listeners.visibilitychange.length).toBe(0);
  });
});
