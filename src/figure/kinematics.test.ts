import { describe, expect, it } from 'vitest';
import { backNormal, closedSmoothPath, cycleMs, cycleProgress, lerpPose, smoothPath, solve, spineAt, torsoOutline, vertebraeLine } from './kinematics';
import { BODY, POSES, TIMING, TORSO } from './posture.config';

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

describe('siluet (AL-0023)', () => {
  // Jarak bertanda titik q dari garis tulang belakang: + = ke arah punggung.
  const side = (j: ReturnType<typeof solve>, at: number, q: { x: number; y: number }) => {
    const { p, a } = spineAt(j, at);
    const n = backNormal(a);
    return (q.x - p.x) * n.x + (q.y - p.y) * n.y;
  };
  for (const [name, pose] of Object.entries(POSES)) {
    const j = solve(pose);
    it(`${name}: spineAt 0 = panggul, 1 = pangkal leher`, () => {
      expect(dist(spineAt(j, 0).p, j.spine[0])).toBeLessThan(1e-6);
      expect(dist(spineAt(j, 1).p, j.spine[j.spine.length - 1])).toBeLessThan(1e-6);
    });
    it(`${name}: ruas tulang belakang di dalam badan, dekat punggung (bukan di luar siluet)`, () => {
      const v = vertebraeLine(j);
      const from = 0.02;
      const to = 0.95;
      v.forEach((q, k) => {
        const at = from + ((to - from) * k) / (v.length - 1);
        const back = side(j, at, q);
        expect(back).toBeGreaterThan(0); // di sisi punggung
        // Jalur x-ray (lebar 9 → setengah 4.5) tidak keluar dari garis punggung.
        const c = Math.min(at, TORSO[TORSO.length - 1].at);
        const i = TORSO.findIndex((t) => t.at >= c);
        const lo = TORSO[i - 1];
        const hi = TORSO[i];
        const edge = lo.back + ((hi.back - lo.back) * (c - lo.at)) / (hi.at - lo.at);
        // Di leher (lebar goresan 12 → setengah 6) batasnya lebar leher.
        expect(back + 4.5).toBeLessThanOrEqual(Math.max(edge, 6) + 0.6);
      });
    });
    it(`${name}: bahu di depan tulang belakang (lengan tidak menutupi ruas)`, () => {
      expect(side(j, BODY.shoulderAt * (BODY.thoracic / (BODY.lumbar + BODY.thoracic + BODY.neck)) + BODY.lumbar / (BODY.lumbar + BODY.thoracic + BODY.neck), j.shoulder)).toBeLessThan(0);
    });
    it(`${name}: garis luar badan tertutup dan valid`, () => {
      const o = torsoOutline(j);
      expect(o).toHaveLength(2 * 15);
      const d = closedSmoothPath(o);
      expect(d.startsWith('M')).toBe(true);
      expect(d.endsWith('Z')).toBe(true);
      expect(d).not.toMatch(/NaN|Infinity/);
    });
  }
  it('closedSmoothPath: kurang dari 3 titik → kosong', () => {
    expect(closedSmoothPath([{ x: 0, y: 0 }, { x: 1, y: 1 }])).toBe('');
  });
});
