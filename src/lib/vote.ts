// Kirim suara lewat RPC cast_vote dan petakan ke state UI. Idempoten: retry dengan token sama aman.
import { ApiError, rpc } from './rest';
import type { CastVoteResponse, VotePageState } from './types';

export const MSG = {
  network: 'Koneksi bermasalah. Periksa internet HP lalu coba lagi.',
  server: 'Server sedang sibuk. Tunggu sebentar lalu coba lagi.',
  invalidOption: 'Pilihan tidak dikenali. Scan ulang QR dari panitia.',
  unknown: 'Suara belum terkirim. Coba lagi.',
} as const;

export function mapCastVote(res: CastVoteResponse): VotePageState {
  switch (res.result) {
    case 'recorded':
      return { kind: 'recorded', optionKey: res.option };
    case 'already_voted':
      return { kind: 'already_voted', optionKey: res.option };
    case 'not_open':
      return { kind: 'not_open', status: res.status };
    case 'not_found':
      return { kind: 'not_found' };
    case 'invalid_option':
      return { kind: 'error', message: MSG.invalidOption, retryable: false };
    default:
      return { kind: 'error', message: MSG.unknown, retryable: true };
  }
}

export function mapError(e: unknown): VotePageState {
  if (e instanceof ApiError) {
    if (e.status === 0) return { kind: 'error', message: MSG.network, retryable: true };
    if (e.retryable) return { kind: 'error', message: MSG.server, retryable: true };
    return { kind: 'error', message: MSG.unknown, retryable: true };
  }
  return { kind: 'error', message: MSG.unknown, retryable: true };
}

export async function submitVote(slug: string, optionKey: string, token: string): Promise<VotePageState> {
  try {
    const res = await rpc<CastVoteResponse>('cast_vote', {
      p_slug: slug,
      p_option_key: optionKey,
      p_token: token,
    });
    return mapCastVote(res);
  } catch (e) {
    return mapError(e);
  }
}
