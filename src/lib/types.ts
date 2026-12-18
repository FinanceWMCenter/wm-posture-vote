// Acuan: docs/Data-model.md §3.

export type SessionStatus = 'draft' | 'open' | 'closed';

export interface VoteSession {
  id: string;
  slug: string;
  title: string;
  question: string;
  status: SessionStatus;
  is_test: boolean;
  total_votes: number;
  /** Naik setiap sesi di-reset; cache "sudah memilih" di HP dengan nilai lain dianggap usang (AL-0016). */
  reset_count: number;
}

export interface VoteOption {
  id: string;
  key: string;
  label: string;
  description: string | null;
  sort_order: number;
}

export interface SessionWithOptions {
  session: VoteSession;
  options: VoteOption[];
}

/** Baris dari RPC get_results / admin_get_results. */
export interface ResultRow {
  option_key: string;
  label: string;
  sort_order: number;
  vote_count: number;
}

/** Balasan RPC cast_vote (jsonb). */
export type CastVoteResponse =
  | { result: 'recorded'; option: string }
  | { result: 'already_voted'; option: string }
  | { result: 'not_open'; status: SessionStatus }
  | { result: 'not_found' }
  | { result: 'invalid_option' };

/** State UI halaman vote. */
export type VotePageState =
  | { kind: 'loading' }
  | { kind: 'choose'; optionKey: string | null }
  | { kind: 'submitting'; optionKey: string }
  | { kind: 'recorded'; optionKey: string }
  | { kind: 'already_voted'; optionKey: string }
  | { kind: 'not_open'; status: SessionStatus }
  | { kind: 'not_found' }
  | { kind: 'error'; message: string; retryable: boolean };

/** Potongan sesi yang berubah secara live (Realtime/polling). */
export interface LiveSessionState {
  status: SessionStatus;
  total_votes: number;
}
