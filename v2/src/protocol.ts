import type { Board } from './board.ts';
export type Size = 0.25 | 1 | 4 | 'unknown';
export type Loop = { size: Size; start: number | null; end: number | null };
export type Deck = {
  id: number;
  title: string;
  artist: string;
  bpm: number;
  playing: boolean;
  online: boolean;
  position: number;
  duration: number;
  loop: Loop | null;
  cues: number[];
  master: boolean;
  onAir: boolean | null;
  fader: number | null; // channel position 0..127, independent from onAir
};
export type Action =
  | { type: 'play' | 'pause' | 'exit' | 'toggleOnline' | 'master'; deck: number }
  | { type: 'loop'; deck: number; size: Size }
  | { type: 'cue'; deck: number; index: number }
  | { type: 'seek'; deck: number; position: number }
  | { type: 'fader'; deck: number; value: number | null }
  | { type: 'onAir'; deck: number; value: boolean | null }
  | { type: 'reset' };
export type Layout = { revision: number; order: number[]; hidden: number[]; zoom: number };
export type Command =
  | Action
  | { type: 'claim' }
  | { type: 'release' }
  | { type: 'layout'; layout: Layout }
  | { type: 'board'; board: Board };
export type MixerModel = 'XDJ-AZ' | 'DJM-A9' | 'DJM-V10';
export type Snapshot = {
  mixer?: { model: MixerModel; channels: readonly number[] };
  v: 2;
  type: 'state';
  session: string;
  seq: number;
  at: number;
  decks: Deck[];
  operator: string | null;
  clients: number;
  layout: Layout;
  board: Board;
  event: string;
};
export type Frame = Snapshot | { v: 2; type: 'hello'; id: string } | { v: 2; type: 'error'; message: string };

export function parseLayout(value: unknown): Layout {
  const { revision, order, hidden, zoom } = (value ?? {}) as Layout;
  const validIds = (ids: unknown): ids is number[] =>
    Array.isArray(ids) && ids.every((id) => [1, 2, 3, 4].includes(id)) && new Set(ids).size === ids.length;
  if (
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    !validIds(order) ||
    order.length !== 4 ||
    !validIds(hidden) ||
    hidden.length >= 4 ||
    ![2, 4, 8, 16].includes(zoom)
  ) {
    throw new Error('Disposition invalide. Conserve au moins une platine visible.');
  }
  return { revision, order, hidden, zoom };
}
