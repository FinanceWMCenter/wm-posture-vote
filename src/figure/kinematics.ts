// Perhitungan murni (tanpa DOM): interpolasi pose, posisi sendi (forward kinematics), dan siklus animasi.
import { BODY, TIMING, type Pose } from './posture.config';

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
  const shoulder = add(l1, dir(a2), body.thoracic * body.shoulderAt);
  // Lengan mengikuti gravitasi: 180° = lurus ke bawah.
  const g1 = 180 - p.arm;
  const elbow = add(shoulder, dir(g1), body.upperArm);
  const hand = add(elbow, dir(g1 - p.elbow), body.forearm);
  const lowBack = add(add(hip, dir(a1), body.lumbar * 0.55), backNormal(a1), body.torsoWidth / 2);

  return { ankle, toe, knee, hip, spine: [hip, l1, t1, n1], spineAngles: [a1, a2, a3], shoulder, elbow, hand, head, lowBack };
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
