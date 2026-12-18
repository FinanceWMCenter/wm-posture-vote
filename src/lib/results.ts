// Hasil per opsi (reveal) + turunan angka. Acuan: docs/Data-model.md §5.
import { rpc } from './rest';
import type { ResultRow } from './types';

export interface Share {
  key: string;
  label: string;
  count: number;
  /** Persen bulat; jumlah semua = 100 bila total > 0. */
  pct: number;
}

/**
 * Persen bulat per opsi. Selisih pembulatan diberikan ke opsi dengan suara terbanyak
 * (opsi pertama menurut sort_order bila seri) agar total tepat 100%.
 */
export function computeShares(rows: ResultRow[]): Share[] {
  const sorted = [...rows].sort((a, b) => a.sort_order - b.sort_order);
  const total = sorted.reduce((s, r) => s + r.vote_count, 0);
  const shares = sorted.map((r) => ({
    key: r.option_key,
    label: r.label,
    count: r.vote_count,
    pct: total === 0 ? 0 : Math.round((r.vote_count / total) * 100),
  }));
  if (total === 0 || shares.length === 0) return shares;
  const diff = 100 - shares.reduce((s, x) => s + x.pct, 0);
  if (diff !== 0) {
    let top = 0;
    shares.forEach((x, i) => {
      if (x.count > shares[top].count) top = i;
    });
    shares[top].pct += diff;
  }
  return shares;
}

/** Key opsi dengan suara terbanyak; null bila belum ada suara atau seri di posisi teratas. */
export function leader(shares: Share[]): string | null {
  if (shares.length === 0) return null;
  const max = Math.max(...shares.map((s) => s.count));
  if (max === 0) return null;
  const top = shares.filter((s) => s.count === max);
  return top.length === 1 ? top[0].key : null;
}

/** Publik: hanya mengembalikan baris bila sesi closed (selain itu []). */
export function fetchResults(slug: string): Promise<ResultRow[]> {
  return rpc<ResultRow[]>('get_results', { p_slug: slug });
}
