// Figur postur SVG + satu loop animasi bersama (rAF) untuk semua figur di halaman.
// Hanya atribut geometri yang diubah per frame; warna lewat class CSS (token Design Kit, src/styles/live.css).
import { BODY, OPTION_POSE, POSES } from './posture.config';
import { cycleProgress, lerpPose, smoothPath, solve, type Pt } from './kinematics';

const SVG_NS = 'http://www.w3.org/2000/svg';
const VIEW_W = 260;
const VIEW_H = 300;

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}
const f = (n: number) => n.toFixed(1);
const line = (pts: Pt[]) => `M${pts.map((p) => `${f(p.x)} ${f(p.y)}`).join(' L')}`;

export interface Figure {
  readonly key: string;
  readonly svg: SVGSVGElement;
  /** Gambar pose pada progres 0 (tegak) … 1 (pose penuh). */
  render(progress: number): void;
}

export function createFigure(optionKey: string, mirror: boolean): Figure {
  const target = POSES[OPTION_POSE[optionKey] ?? 'netral'];
  const neutral = POSES.netral;

  const svg = el('svg', {
    viewBox: `0 0 ${VIEW_W} ${VIEW_H}`,
    class: 'fig',
    preserveAspectRatio: 'xMidYMax meet',
    'aria-hidden': 'true',
    focusable: 'false',
  });
  const g = el('g', mirror ? { transform: `translate(${VIEW_W} 0) scale(-1 1)` } : {});
  const ground = el('ellipse', { class: 'fig-ground', cx: BODY.footX + 8, cy: BODY.groundY + 2, rx: 70, ry: 7 });
  const leg = el('path', { class: 'fig-body', 'stroke-width': BODY.legWidth });
  const foot = el('path', { class: 'fig-body', 'stroke-width': BODY.legWidth * 0.7 });
  const torso = el('path', { class: 'fig-body', 'stroke-width': BODY.torsoWidth });
  const glow = el('circle', { class: 'fig-strain', r: 22 });
  const spine = el('path', { class: 'fig-spine' });
  const arm = el('path', { class: 'fig-body fig-arm', 'stroke-width': BODY.limbWidth });
  const head = el('circle', { class: 'fig-head', r: BODY.headR });
  const eye = el('circle', { class: 'fig-eye', r: 2.4 });
  // Tulang belakang & area pegal digambar paling atas (gaya diagram) agar tidak tertutup lengan.
  g.append(ground, leg, foot, torso, arm, head, eye, glow, spine);
  svg.append(g);

  let last = -1;
  return {
    key: optionKey,
    svg,
    render(progress: number) {
      const p = Math.round(Math.min(Math.max(progress, 0), 1) * 1000) / 1000;
      if (p === last) return; // tidak ada perubahan → tidak menyentuh DOM
      last = p;
      const j = solve(lerpPose(neutral, target, p));
      leg.setAttribute('d', line([j.ankle, j.knee, j.hip]));
      foot.setAttribute('d', line([j.ankle, j.toe]));
      torso.setAttribute('d', smoothPath(j.spine));
      arm.setAttribute('d', line([j.shoulder, j.elbow, j.hand]));
      head.setAttribute('cx', f(j.head.x));
      head.setAttribute('cy', f(j.head.y));
      // Mata di sisi depan kepala (arah pandang = tegak lurus sumbu leher), sedikit di atas pusat.
      const r = (j.spineAngles[2] * Math.PI) / 180;
      const fwd = { x: Math.cos(r), y: Math.sin(r) };
      const up = { x: Math.sin(r), y: -Math.cos(r) };
      eye.setAttribute('cx', f(j.head.x + fwd.x * BODY.headR * 0.5 + up.x * 3));
      eye.setAttribute('cy', f(j.head.y + fwd.y * BODY.headR * 0.5 + up.y * 3));
      // Tulang belakang: titik-titik di sepanjang tepi punggung.
      const off = BODY.torsoWidth / 2 + 3;
      const back = j.spine.map((pt, i) => {
        const ang = j.spineAngles[Math.min(i, j.spineAngles.length - 1)];
        const r = (ang * Math.PI) / 180;
        return { x: pt.x - Math.cos(r) * off, y: pt.y - Math.sin(r) * off };
      });
      spine.setAttribute('d', smoothPath(back));
      // Penanda "pegal" di punggung bawah: makin terang saat pose makin dalam.
      glow.setAttribute('cx', f(j.lowBack.x));
      glow.setAttribute('cy', f(j.lowBack.y));
      glow.style.opacity = (0.65 * p).toFixed(3);
    },
  };
}

export type FigureMode = 'loop' | 'neutral' | 'pose';

export interface FigureLoop {
  /** Atur mode per opsi (key); opsi yang tidak disebut → 'loop'. */
  setModes(modes: Record<string, FigureMode>): void;
  stop(): void;
}

/**
 * Satu rAF untuk semua figur. Berhenti saat tab tersembunyi dan saat tidak ada figur 'loop'.
 * Reduced motion: tanpa animasi; figur 'loop' digambar diam di pose penuh agar maknanya tetap terlihat.
 */
export function createFigureLoop(figures: Figure[], reduced: () => boolean): FigureLoop {
  let modes: Record<string, FigureMode> = {};
  let raf = 0;
  let t0 = 0;
  let stopped = false;
  const modeOf = (fig: Figure) => modes[fig.key] ?? 'loop';
  const staticProgress = (m: FigureMode) => (m === 'neutral' ? 0 : 1);

  const frame = (now: number) => {
    raf = 0;
    if (stopped) return;
    const p = cycleProgress(now - t0);
    for (const fig of figures) {
      const m = modeOf(fig);
      fig.render(m === 'loop' ? p : staticProgress(m));
    }
    raf = requestAnimationFrame(frame);
  };
  const halt = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  };
  const sync = () => {
    if (stopped) return;
    const animate = !reduced() && document.visibilityState === 'visible' && figures.some((x) => modeOf(x) === 'loop');
    if (!animate) {
      halt();
      for (const fig of figures) {
        const m = modeOf(fig);
        fig.render(m === 'loop' ? (reduced() ? 1 : 0) : staticProgress(m));
      }
      return;
    }
    if (!raf) {
      t0 = performance.now();
      raf = requestAnimationFrame(frame);
    }
  };
  const onVisibility = () => sync();
  document.addEventListener('visibilitychange', onVisibility);
  sync();

  return {
    setModes(next) {
      modes = { ...next };
      halt(); // mulai siklus dari tegak agar pergantian mode rapi
      sync();
    },
    stop() {
      stopped = true;
      halt();
      document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
