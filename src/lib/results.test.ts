import { describe, expect, it } from 'vitest';
import { computeShares, leader } from './results';
import type { ResultRow } from './types';

const row = (option_key: string, vote_count: number, sort_order: number): ResultRow => ({
  option_key,
  label: option_key,
  sort_order,
  vote_count,
});
const sum = (xs: { pct: number }[]) => xs.reduce((s, x) => s + x.pct, 0);

describe('computeShares', () => {
  it('total 0 → semua 0%, tanpa pemenang', () => {
    const s = computeShares([row('bungkuk', 0, 1), row('belakang', 0, 2)]);
    expect(s.map((x) => x.pct)).toEqual([0, 0]);
    expect(leader(s)).toBeNull();
  });

  it('seri 1:1 → 50/50 dan leader null ("Seri")', () => {
    const s = computeShares([row('bungkuk', 1, 1), row('belakang', 1, 2)]);
    expect(s.map((x) => x.pct)).toEqual([50, 50]);
    expect(leader(s)).toBeNull();
  });

  it('pembulatan 12,5/87,5 tetap berjumlah 100 (selisih ke opsi terbesar)', () => {
    const s = computeShares([row('bungkuk', 1, 1), row('belakang', 7, 2)]);
    expect(sum(s)).toBe(100);
    expect(s.map((x) => x.pct)).toEqual([13, 87]);
    expect(leader(s)).toBe('belakang');
  });

  it('2:1 → 67/33', () => {
    const s = computeShares([row('bungkuk', 2, 1), row('belakang', 1, 2)]);
    expect(s.map((x) => x.pct)).toEqual([67, 33]);
    expect(leader(s)).toBe('bungkuk');
  });

  it('tiga opsi 1:1:1 → total 100, selisih ke opsi pertama', () => {
    const s = computeShares([row('a', 1, 1), row('b', 1, 2), row('c', 1, 3)]);
    expect(sum(s)).toBe(100);
    expect(s.map((x) => x.pct)).toEqual([34, 33, 33]);
    expect(leader(s)).toBeNull();
  });

  it('urut menurut sort_order apa pun urutan input', () => {
    const s = computeShares([row('belakang', 3, 2), row('bungkuk', 1, 1)]);
    expect(s.map((x) => x.key)).toEqual(['bungkuk', 'belakang']);
    expect(s.map((x) => x.pct)).toEqual([25, 75]);
  });

  it('banyak kombinasi acak selalu 100%', () => {
    for (let a = 0; a <= 60; a++) {
      for (let b = 0; b <= 60; b++) {
        if (a + b === 0) continue;
        expect(sum(computeShares([row('x', a, 1), row('y', b, 2)]))).toBe(100);
      }
    }
  });

  it('daftar kosong aman', () => {
    expect(computeShares([])).toEqual([]);
    expect(leader([])).toBeNull();
  });
});
