import { describe, expect, it } from 'vitest';
import { cycleMs, cycleProgress, lerpPose, smoothPath, solve } from './kinematics';
import { BODY, POSES, TIMING } from './posture.config';

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

describe('solve (forward kinematics)', () => {
  for (const [name, pose] of Object.entries(POSES)) {
    it(`${name}: kaki menapak di titik tetap, panjang tulang terjaga`, () => {
      const j = solve(pose);
      expect(j.ankle).toEqual({ x: BODY.footX, y: BODY.groundY - 4 });
      expect(dist(j.ankle, j.knee)).toBeCloseTo(BODY.shin, 1);
      expect(dist(j.knee, j.hip)).toBeCloseTo(BODY.thigh, 1);
      expect(dist(j.spine[0], j.spine[1])).toBeCloseTo(BODY.lumbar, 5);
      expect(dist(j.shoulder, j.elbow)).toBeCloseTo(BODY.upperArm, 5);
      // Semua titik di dalam viewBox 260×300.
      for (const p of [j.knee, j.hip, ...j.spine, j.head, j.hand, j.toe]) {
        expect(p.x).toBeGreaterThan(BODY.headR);
        expect(p.x).toBeLessThan(260 - BODY.headR);
        expect(p.y).toBeGreaterThan(BODY.headR);
        expect(p.y).toBeLessThan(300);
      }
    });
  }

  it('netral: tegak (kepala hampir di atas panggul)', () => {
    const j = solve(POSES.netral);
    expect(Math.abs(j.head.x - j.hip.x)).toBeLessThan(15);
  });

  it('bungkuk: dada condong ke depan ±45° (PRD §8), kepala jauh di depan panggul', () => {
    const p = POSES.bungkuk;
    const chest = p.pelvis + p.lumbar + p.thoracic;
    expect(chest).toBeGreaterThanOrEqual(40);
    expect(chest).toBeLessThanOrEqual(55);
    const j = solve(p);
    expect(j.head.x - j.hip.x).toBeGreaterThan(40);
    expect(j.hip.x).toBeLessThan(BODY.footX); // panggul mundur
  });

  it('belakang: dada condong ke belakang ±20–35°, panggul maju', () => {
    const p = POSES.belakang;
    const chest = p.pelvis + p.lumbar + p.thoracic;
    expect(chest).toBeLessThanOrEqual(-20);
    expect(chest).toBeGreaterThanOrEqual(-35);
    const j = solve(p);
    expect(j.hip.x).toBeGreaterThan(BODY.footX);
    expect(j.spine[2].x).toBeLessThan(j.hip.x); // dada di belakang panggul
  });
});

describe('lerpPose', () => {
  it('t=0 → a, t=1 → b, t=0.5 → tengah', () => {
    expect(lerpPose(POSES.netral, POSES.bungkuk, 0)).toEqual(POSES.netral);
    expect(lerpPose(POSES.netral, POSES.bungkuk, 1)).toEqual(POSES.bungkuk);
    expect(lerpPose(POSES.netral, POSES.bungkuk, 0.5).thoracic).toBeCloseTo((POSES.netral.thoracic + POSES.bungkuk.thoracic) / 2);
  });
});

describe('cycleProgress', () => {
  const T = TIMING;
  it('tahan tegak → naik → tahan pose → turun → berulang', () => {
    expect(cycleProgress(0)).toBe(0);
    expect(cycleProgress(T.holdNeutral - 1)).toBe(0);
    expect(cycleProgress(T.holdNeutral + T.toPose / 2)).toBeCloseTo(0.5, 5);
    expect(cycleProgress(T.holdNeutral + T.toPose + 10)).toBe(1);
    expect(cycleProgress(cycleMs() - 1)).toBeLessThan(0.01);
    expect(cycleProgress(cycleMs() + 5)).toBe(cycleProgress(5));
  });
  it('mulus: tidak ada lompatan besar antar frame 16 ms', () => {
    let prev = cycleProgress(0);
    for (let t = 16; t < cycleMs() * 2; t += 16) {
      const v = cycleProgress(t);
      expect(Math.abs(v - prev)).toBeLessThan(0.05);
      prev = v;
    }
  });
});

describe('smoothPath', () => {
  it('mulai di titik pertama dan berakhir di titik terakhir', () => {
    const d = smoothPath([{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 0 }]);
    expect(d.startsWith('M0.0 0.0')).toBe(true);
    expect(d.endsWith('L20.0 0.0')).toBe(true);
  });
});
