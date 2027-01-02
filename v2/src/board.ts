import type { Deck } from './protocol.ts';

// Logical units keep a saved screen independent of the monitor's resolution.
export const columns = 12;
export const rows = 48;
export const limit = 24;
export const modules = {
  wave: { label: 'Forme d’onde', w: 8, h: 2, minW: 2, minH: 1 },
  player: { label: 'Platine', w: 4, h: 4, minW: 2, minH: 2 },
  mixer: { label: 'Mixeur', w: 4, h: 5, minW: 2, minH: 2 },
  air: { label: 'Diffusion', w: 3, h: 2, minW: 1, minH: 1 },
  time: { label: 'Temps restant', w: 3, h: 2, minW: 1, minH: 1 },
  master: { label: 'Tempo master', w: 3, h: 2, minW: 1, minH: 1 },
  track: { label: 'Morceau', w: 4, h: 2, minW: 2, minH: 1 },
};
export type Kind = keyof typeof modules;
export const sources = ['pair12', 'pair34', 'air1', 'air2', 'allAir', 'master'] as const;
export type Source = (typeof sources)[number];
export type Tile = {
  id: number;
  kind: Kind;
  deck: number;
  source?: Source;
  visible?: 'auto' | number[];
  x: number;
  y: number;
  w: number;
  h: number;
};
export type Board = { revision: number; tiles: Tile[] };
export const initialBoard: Board = {
  revision: 0,
  tiles: [
    { id: 1, kind: 'wave', deck: 1, source: 'pair12', x: 0, y: 0, w: 8, h: 2 },
    { id: 2, kind: 'wave', deck: 3, source: 'pair34', x: 0, y: 2, w: 8, h: 2 },
    { id: 3, kind: 'mixer', deck: 1, x: 8, y: 0, w: 4, h: 6 },
    { id: 4, kind: 'master', deck: 1, x: 0, y: 4, w: 2, h: 2 },
    { id: 5, kind: 'air', deck: 1, source: 'allAir', x: 2, y: 4, w: 3, h: 2 },
    { id: 6, kind: 'time', deck: 1, source: 'air1', x: 5, y: 4, w: 3, h: 2 },
  ],
};

// Deterministic across browsers, even if a tablet joins in the middle of a fade.
// The fader level is never evidence that a player is on air.
export function resolveDecks<T extends Deck>(tile: Tile, decks: T[]): T[] {
  const source = tile.kind === 'master' ? 'master' : tile.source;
  if (!source) return decks.filter((d) => d.id === tile.deck);
  const online = decks.filter((d) => d.online);
  if (source === 'master') return online.filter((d) => d.master).slice(0, 1);
  const priority = (a: Deck, b: Deck) => Number(b.master) - Number(a.master) || a.id - b.id;
  const live = online.filter((d) => d.onAir === true).sort(priority);
  if (source === 'allAir') return live;
  if (source === 'air1') return live.slice(0, 1);
  if (source === 'air2') return live.slice(1, 2);
  const pair = (d: Deck) => d.id <= 2 === (source === 'pair12');
  const current = live.find(pair);
  if (current) return [current];
  return online
    .filter(pair)
    .sort((a, b) => Number(b.playing) - Number(a.playing) || priority(a, b))
    .slice(0, 1);
}

const overlaps = (a: Tile, b: Tile) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export function singleton(kind: Kind) {
  return kind === 'mixer' || kind === 'master';
}
export function parseBoard(value: unknown, restore = false): Board {
  const { revision, tiles } = (value ?? {}) as Board;
  const invalid = new Error('Écran invalide. Vérifie les modules et leurs positions.');
  if (
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    !Array.isArray(tiles) ||
    !tiles.length ||
    tiles.length > limit
  )
    throw invalid;
  const result: Tile[] = [];
  for (const raw of tiles) {
    if (!raw || typeof raw.kind !== 'string' || !Object.hasOwn(modules, raw.kind)) throw invalid;
    const { id, kind, deck, x, y, w, h } = raw;
    const spec = modules[kind];
    const tile: Tile = { id, kind, deck, x, y, w, h };
    const { source, visible } = raw;
    if (source !== undefined) {
      if (
        singleton(kind) ||
        !sources.includes(source) ||
        (source === 'allAir' && kind !== 'time' && kind !== 'air')
      )
        throw invalid;
      tile.source = source;
    }
    if (visible !== undefined) {
      if (
        kind !== 'mixer' ||
        (visible !== 'auto' &&
          (!Array.isArray(visible) ||
            !visible.length ||
            visible.some((id) => ![1, 2, 3, 4].includes(id)) ||
            new Set(visible).size !== visible.length))
      )
        throw invalid;
      tile.visible = visible;
    }
    // Older files could contain several copies of the shared mixer or clock.
    if (singleton(kind) && result.some((t) => t.kind === kind)) {
      if (restore) continue;
      throw invalid;
    }
    if (
      ![id, deck, x, y, w, h].every(Number.isSafeInteger) ||
      id < 1 ||
      id > limit ||
      deck < 1 ||
      deck > 4 ||
      x < 0 ||
      y < 0 ||
      w < spec.minW ||
      h < spec.minH ||
      x + w > columns ||
      y + h > rows ||
      result.some((t) => t.id === id || overlaps(t, tile))
    )
      throw invalid;
    result.push(tile);
  }
  return { revision, tiles: result };
}

// Choose the nearest vacant rectangle. An exact swap gets priority during a move.
export function vacant(tiles: Tile[], tile: Tile) {
  let nearest: Tile | undefined;
  let distance = Infinity;
  for (let y = 0; y <= rows - tile.h; y++)
    for (let x = 0; x <= columns - tile.w; x++) {
      const d = Math.abs(tile.x - x) + Math.abs(tile.y - y);
      if (d >= distance) continue;
      const candidate = { ...tile, x, y };
      if (tiles.some((other) => overlaps(candidate, other))) continue;
      nearest = candidate;
      distance = d;
      if (!d) return nearest;
    }
  return nearest;
}

export function arrange(tiles: Tile[], target: Tile): Tile[] | null {
  const old = tiles.find((t) => t.id === target.id);
  const rest = tiles.filter((t) => t.id !== target.id);
  const result = [target, ...rest.filter((t) => !overlaps(t, target))];
  for (const other of rest.filter((t) => overlaps(t, target))) {
    const next = vacant(result, old ? { ...other, x: old.x, y: old.y } : other);
    if (!next) return null;
    result.push(next);
  }
  return result.sort((a, b) => a.id - b.id);
}
