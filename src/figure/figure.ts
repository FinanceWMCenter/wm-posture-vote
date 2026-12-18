// Figur postur SVG + satu loop animasi bersama (rAF) untuk semua figur di halaman.
// Hanya atribut geometri yang diubah per frame; warna lewat class CSS (token Design Kit, src/styles/figure.css).
import { BODY, OPTION_POSE, POSES, TORSO, WAIST_AT } from './posture.config';
import { closedSmoothPath, cycleProgress, lerpPose, smoothPath, solve, spineAt, torsoOutline, vertebraeLine, type Pt } from './kinematics';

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
  // Siluet orang tampak samping (AL-0023): celana, sepatu, baju, kulit, rambut — warna lewat CSS (figure.css).
  const ground = el('ellipse', { class: 'fig-ground', cx: BODY.footX + 8, cy: BODY.groundY + 2, rx: 70, ry: 7 });
  const leg = el('path', { class: 'fig-pants-stroke', 'stroke-width': BODY.legWidth + 2 });
  const shoe = el('path', { class: 'fig-shoe', 'stroke-width': 11 });
  const neck = el('path', { class: 'fig-skin-stroke', 'stroke-width': 12 });
  const torso = el('path', { class: 'fig-shirt fig-torso' });
  const pants = el('path', { class: 'fig-pants' });
  const glow = el('circle', { class: 'fig-strain', r: 22 });
  const spineLane = el('path', { class: 'fig-spine-lane' });
  const spine = el('path', { class: 'fig-spine' });
  const sleeve = el('path', { class: 'fig-sleeve', 'stroke-width': BODY.limbWidth + 1 });
  const forearm = el('path', { class: 'fig-skin-stroke', 'stroke-width': BODY.limbWidth - 3 });
  const hand = el('circle', { class: 'fig-skin', r: 6.5 });
  const ear = el('circle', { class: 'fig-ear', r: 3.6 });
  const head = el('circle', { class: 'fig-skin fig-head', r: BODY.headR });
  const nose = el('circle', { class: 'fig-skin', r: 3.4 });
  const hair = el('path', { class: 'fig-hair', 'stroke-width': 9 });
  const eye = el('circle', { class: 'fig-eye', r: 2.2 });
  // Urutan: badan → tulang belakang "x-ray" di atas baju → lengan di depan (bahu digeser ke depan agar tidak menutupi ruas).
  g.append(ground, leg, shoe, neck, torso, pants, glow, spineLane, spine, sleeve, forearm, hand, head, nose, ear, hair, eye);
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
      // Sepatu: dari tumit sedikit di belakang mata kaki sampai ujung jari.
      shoe.setAttribute('d', line([{ x: j.ankle.x - 4, y: j.ankle.y + 1 }, j.toe]));
      torso.setAttribute('d', closedSmoothPath(torsoOutline(j)));
      pants.setAttribute('d', closedSmoothPath(torsoOutline(j, TORSO[0].at, WAIST_AT, 4)));
      const collar = spineAt(j, 0.86).p;
      neck.setAttribute('d', line([collar, j.spine[3]]));
      sleeve.setAttribute('d', line([j.shoulder, j.elbow]));
      forearm.setAttribute('d', line([j.elbow, j.hand]));
      hand.setAttribute('cx', f(j.hand.x));
      hand.setAttribute('cy', f(j.hand.y));

      // Kerangka lokal kepala: up = dari pangkal leher ke pusat kepala, fwd = arah wajah.
      const hc = j.head;
      const ux = (hc.x - j.spine[3].x) / BODY.headR;
      const uy = (hc.y - j.spine[3].y) / BODY.headR;
      const fx = -uy;
      const fy = ux;
      const at = (fwd: number, up: number): Pt => ({ x: hc.x + fx * fwd + ux * up, y: hc.y + fy * fwd + uy * up });
      const R = BODY.headR;
      head.setAttribute('cx', f(hc.x));
      head.setAttribute('cy', f(hc.y));
      const n = at(R - 0.5, -2);
      nose.setAttribute('cx', f(n.x));
      nose.setAttribute('cy', f(n.y));
      const e = at(R * 0.45, 3);
      eye.setAttribute('cx', f(e.x));
      eye.setAttribute('cy', f(e.y));
      const er = at(-2.5, -0.5);
      ear.setAttribute('cx', f(er.x));
      ear.setAttribute('cy', f(er.y));
      // Rambut: busur tebal di ubun-ubun sampai belakang kepala (sudut dari atas; + = ke depan).
      const arc: Pt[] = [];
      for (let k = 0; k <= 8; k++) {
        const th = ((28 - (158 * k) / 8) * Math.PI) / 180;
        arc.push(at(Math.sin(th) * (R - 2.5), Math.cos(th) * (R - 2.5)));
      }
      hair.setAttribute('d', smoothPath(arc));

      // Tulang belakang "x-ray": jalur gelap + ruas-ruas warna pilihan, dekat permukaan punggung.
      const vd = smoothPath(vertebraeLine(j));
      spineLane.setAttribute('d', vd);
      spine.setAttribute('d', vd);
      // Penanda "pegal" di punggung bawah: makin terang saat pose makin dalam.
      glow.setAttribute('cx', f(j.lowBack.x));
      glow.setAttribute('cy', f(j.lowBack.y));
      glow.style.opacity = (0.7 * p).toFixed(3);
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
