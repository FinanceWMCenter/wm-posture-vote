// Perhitungan murni (tanpa DOM): interpolasi pose, posisi sendi (forward kinematics), dan siklus animasi.
import { BODY, TIMING, TORSO, type Pose } from './posture.config';

export interface Pt {
  x: number;
  y: number;
}

export interface Joints {
  ankle: Pt;
  toe: Pt;
  knee: Pt;
  hip: Pt;
  /** Titik tulang belakang dari bawah ke atas: hip → lumbar → thoracic → leher. */
  spine: Pt[];
  /** Sudut global tiap segmen tulang belakang (untuk arah punggung). */
  spineAngles: number[];
  shoulder: Pt;
  elbow: Pt;
  hand: Pt;
  head: Pt;
  /** Pusat area punggung bawah (untuk penanda "pegal"). */
  lowBack: Pt;
}

const rad = (d: number) => (d * Math.PI) / 180;
/** Vektor satuan untuk sudut a (0 = atas, + = ke depan/kanan). */
export const dir = (a: number): Pt => ({ x: Math.sin(rad(a)), y: -Math.cos(rad(a)) });
const add = (p: Pt, v: Pt, k: number): Pt => ({ x: p.x + v.x * k, y: p.y + v.y * k });
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function lerpPose(a: Pose, b: Pose, t: number): Pose {
  const out = {} as Pose;
  for (const k of Object.keys(a) as (keyof Pose)[]) out[k] = lerp(a[k], b[k], t);
  return out;
}

/** Arah "punggung" untuk segmen bersudut a: tegak lurus ke belakang (kiri bila figur menghadap kanan). */
export const backNormal = (a: number): Pt => ({ x: -Math.cos(rad(a)), y: -Math.sin(rad(a)) });

export function solve(p: Pose, body = BODY): Joints {
  const ankle = { x: body.footX, y: body.groundY - 4 };
  const toe = { x: ankle.x + body.foot, y: ankle.y + 2 };
  const legLen = body.thigh + body.shin;
  // Tinggi panggul tetap (kaki hampir lurus); bila jarak melebihi panjang kaki, panggul turun sedikit.
  const baseHipY = ankle.y - legLen + 1;
  let hip = { x: ankle.x + p.hipShift, y: baseHipY };
  const d0 = Math.hypot(hip.x - ankle.x, hip.y - ankle.y);
  if (d0 > legLen - 0.5) {
    const s = (legLen - 0.5) / d0;
    hip = { x: ankle.x + (hip.x - ankle.x) * s, y: ankle.y + (hip.y - ankle.y) * s };
  }
  // Lutut: IK dua tulang, lutut menekuk ke depan (+x).
  const dx = hip.x - ankle.x;
  const dy = hip.y - ankle.y;
  const d = Math.hypot(dx, dy);
  const a = (body.shin * body.shin - body.thigh * body.thigh + d * d) / (2 * d);
  const hh = Math.sqrt(Math.max(body.shin * body.shin - a * a, 0));
  const mid = { x: ankle.x + (dx * a) / d, y: ankle.y + (dy * a) / d };
  // Normal kanan dari vektor ankle→hip (menunjuk ke depan untuk kaki tegak).
  const knee = { x: mid.x - (dy / d) * hh, y: mid.y + (dx / d) * hh };

  const a1 = p.pelvis + p.lumbar;
  const a2 = a1 + p.thoracic;
  const a3 = a2 + p.neck;
  const a4 = a3 + p.head;
  const l1 = add(hip, dir(a1), body.lumbar);
  const t1 = add(l1, dir(a2), body.thoracic);
  const n1 = add(t1, dir(a3), body.neck);
  const head = add(n1, dir(a4), body.headR);
  const shoulder = add(add(l1, dir(a2), body.thoracic * body.shoulderAt), backNormal(a2), -body.shoulderForward);
  // Lengan mengikuti gravitasi: 180° = lurus ke bawah.
  const g1 = 180 - p.arm;
  const elbow = add(shoulder, dir(g1), body.upperArm);
  const hand = add(elbow, dir(g1 - p.elbow), body.forearm);
  const lowBack = add(add(hip, dir(a1), body.lumbar * 0.55), backNormal(a1), body.torsoWidth / 2);

  return { ankle, toe, knee, hip, spine: [hip, l1, t1, n1], spineAngles: [a1, a2, a3], shoulder, elbow, hand, head, lowBack };
}

export interface SpineSample {
  p: Pt;
  /** Sudut lokal tulang belakang (derajat). */
  a: number;
}

/** Titik pada tulang belakang di posisi `at` (0 = panggul, 1 = ujung leher; di luar rentang = ekstrapolasi). */
export function spineAt(j: Joints, at: number): SpineSample {
  const pts = j.spine;
  const lens = pts.slice(1).map((q, i) => Math.hypot(q.x - pts[i].x, q.y - pts[i].y));
  const total = lens.reduce((x, y) => x + y, 0);
  let s = at * total;
  let i = 0;
  while (i < lens.length - 1 && s > lens[i]) {
    s -= lens[i];
    i++;
  }
  const a = j.spineAngles[i];
  return { p: add(pts[i], dir(a), s), a };
}

const interp = (at: number, key: 'back' | 'front', prof = TORSO) => {
  if (at <= prof[0].at) return prof[0][key];
  for (let i = 1; i < prof.length; i++) {
    if (at <= prof[i].at) {
      const t = (at - prof[i - 1].at) / (prof[i].at - prof[i - 1].at);
      return lerp(prof[i - 1][key], prof[i][key], t);
    }
  }
  return prof[prof.length - 1][key];
};

/** Garis luar badan (tertutup) dari `from` sampai `to` sepanjang tulang belakang, mengikuti profil TORSO. */
export function torsoOutline(j: Joints, from = TORSO[0].at, to = TORSO[TORSO.length - 1].at, steps = 14): Pt[] {
  const front: Pt[] = [];
  const back: Pt[] = [];
  for (let k = 0; k <= steps; k++) {
    const at = from + ((to - from) * k) / steps;
    const { p, a } = spineAt(j, at);
    const n = backNormal(a);
    back.push(add(p, n, interp(at, 'back')));
    front.push(add(p, n, -interp(at, 'front')));
  }
  return [...front, ...back.reverse()];
}

/** Garis ruas tulang belakang: di dalam badan, dekat permukaan punggung. */
export function vertebraeLine(j: Joints, from = 0.02, to = 0.95, inset = 8, steps = 12): Pt[] {
  const out: Pt[] = [];
  for (let k = 0; k <= steps; k++) {
    const at = from + ((to - from) * k) / steps;
    const { p, a } = spineAt(j, at);
    out.push(add(p, backNormal(a), Math.max(interp(Math.min(at, 0.9), 'back') - inset, 1.5)));
  }
  return out;
}

/** Path tertutup halus (Catmull-Rom → kubik) melalui titik-titik. */
export function closedSmoothPath(pts: Pt[]): string {
  const f = (n: number) => n.toFixed(1);
  const n = pts.length;
  if (n < 3) return '';
  let d = `M${f(pts[0].x)} ${f(pts[0].y)}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
    d += ` C${f(c1.x)} ${f(c1.y)} ${f(c2.x)} ${f(c2.y)} ${f(p2.x)} ${f(p2.y)}`;
  }
  return `${d}Z`;
}

/** Path SVG halus melalui titik-titik (kurva kuadratik lewat titik tengah). */
export function smoothPath(pts: Pt[]): string {
  const f = (n: number) => n.toFixed(1);
  if (pts.length < 2) return '';
  let d = `M${f(pts[0].x)} ${f(pts[0].y)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const m = { x: (pts[i].x + pts[i + 1].x) / 2, y: (pts[i].y + pts[i + 1].y) / 2 };
    d += ` Q${f(pts[i].x)} ${f(pts[i].y)} ${f(m.x)} ${f(m.y)}`;
  }
  const last = pts[pts.length - 1];
  return `${d} L${f(last.x)} ${f(last.y)}`;
}

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export const cycleMs = (t = TIMING) => t.holdNeutral + t.toPose + t.holdPose + t.toNeutral;

/** Progres pose 0 (tegak) … 1 (pose penuh) pada waktu `ms` dalam siklus berulang. */
export function cycleProgress(ms: number, t = TIMING): number {
  const total = cycleMs(t);
  let x = ((ms % total) + total) % total;
  if (x < t.holdNeutral) return 0;
  x -= t.holdNeutral;
  if (x < t.toPose) return easeInOut(x / t.toPose);
  x -= t.toPose;
  if (x < t.holdPose) return 1;
  x -= t.holdPose;
  return 1 - easeInOut(x / t.toNeutral);
}
