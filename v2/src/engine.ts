import type { Action, Deck, Size } from './protocol.ts';

// Simulation déterministe : le temps (ms, monotone) est fourni par le serveur.
type ActiveLoop = { size: Size; start: number; end: number };
type DeckState = Omit<Deck, 'loop'> & { loop: ActiveLoop | null };

// Longueur interne d'une boucle dont les bornes ne sont pas publiées.
const UNKNOWN_BEATS = 8;

// [titre, artiste, bpm, durée, position initiale, cues]
const TRACKS: readonly (readonly [string, string, number, number, number, readonly number[]])[] = [
  ['Verre Fumé', 'Nox Avelane', 200, 228_000, 114_000, [0, 38_400, 96_000, 172_800]],
  ['Orbite Basse', 'Les Satellites Lents', 200, 246_000, 124_800, [0, 48_000, 105_600, 192_000]],
  ['Marée Électrique', 'Ilo Vasseur', 196, 204_000, 100_000, [0, 29_400, 88_200, 156_800]],
  ['Dernier Métro pour Vénus', 'Camille Orage', 204, 282_000, 140_000, [0, 56_470, 131_765, 225_882]],
];

function initialDecks(): DeckState[] {
  const decks: DeckState[] = TRACKS.map(([title, artist, bpm, duration, position, cues], i) => ({
    id: i + 1,
    title,
    artist,
    bpm,
    duration,
    position,
    cues: [...cues],
    playing: i < 2,
    online: true,
    master: i === 0,
    onAir: i === 3 ? null : i === 0,
    fader: [119, 38, 0, null][i] ?? null,
    loop: null,
  }));
  const looped = decks[1]!;
  looped.loop = makeLoop(looped, 4, looped.position);
  return decks;
}

// La boucle reste toujours à l'intérieur du morceau.
function makeLoop(deck: DeckState, size: Size, anchor: number): ActiveLoop {
  const length = ((size === 'unknown' ? UNKNOWN_BEATS : size) * 60_000) / deck.bpm;
  const start = Math.max(0, Math.min(anchor, deck.duration - length));
  return { size, start, end: start + length };
}

function wrap(position: number, loop: ActiveLoop): number {
  return position < loop.end ? position : loop.start + ((position - loop.start) % (loop.end - loop.start));
}

const beats = (size: Size): string =>
  size === 'unknown' ? 'de longueur inconnue' : size === 0.25 ? 'de ¼ temps' : `de ${size} temps`;

export class Engine {
  #now: number;
  #decks: DeckState[] = initialDecks();

  constructor(now: number) {
    if (!Number.isFinite(now)) throw new Error('Horodatage invalide');
    this.#now = now;
  }

  snapshot(now: number): Deck[] {
    this.#advance(now);
    return this.#decks.map((deck) => ({
      ...deck,
      cues: [...deck.cues],
      loop:
        deck.loop &&
        (deck.loop.size === 'unknown' ? { size: deck.loop.size, start: null, end: null } : { ...deck.loop }),
    }));
  }

  // Les entrées viennent du réseau : tout est revérifié à l'exécution.
  apply(action: Action, now: number): string {
    this.#advance(now);
    if (typeof action !== 'object' || action === null) throw new Error('Action invalide');
    if (action.type === 'reset') {
      this.#decks = initialDecks();
      return 'Simulation réinitialisée';
    }
    if (
      !['play', 'pause', 'exit', 'toggleOnline', 'master', 'loop', 'cue', 'seek', 'fader', 'onAir'].includes(
        action.type
      )
    ) {
      throw new Error('Type d’action inconnu');
    }
    const deck = this.#decks.find((d) => d.id === action.deck);
    if (!deck) throw new Error('Deck inconnu');
    const name = `Deck ${deck.id}`;

    if (action.type === 'toggleOnline') {
      deck.online = !deck.online;
      if (deck.online) return `${name} reconnecté, en pause`;
      deck.playing = false;
      deck.master = false;
      deck.onAir = null;
      deck.fader = null;
      deck.loop = null;
      return `${name} : signal perdu`;
    }
    if (!deck.online) throw new Error(`${name} hors ligne`);

    switch (action.type) {
      case 'onAir': {
        const { value } = action;
        if (value !== null && typeof value !== 'boolean') throw new Error('État antenne invalide');
        deck.onAir = value;
        return name + (value === null ? ' · antenne inconnue' : value ? ' · ON AIR' : ' · OFF AIR');
      }
      case 'fader': {
        const { value } = action;
        if (value !== null && (!Number.isInteger(value) || value < 0 || value > 127))
          throw new Error('Position de fader invalide');
        deck.fader = value;
        return name + (value === null ? ' · fader inconnu' : ' · fader ' + value + '/127');
      }
      case 'play':
        if (deck.position >= deck.duration) throw new Error(`${name} : fin du morceau atteinte`);
        deck.playing = true;
        return `${name} : lecture`;
      case 'pause':
        deck.playing = false;
        deck.loop = null;
        return `${name} : pause`;
      case 'master':
        for (const other of this.#decks) other.master = other === deck;
        return `${name} devient master`;
      case 'exit':
        if (!deck.loop) throw new Error(`${name} : aucune boucle active`);
        deck.loop = null;
        return `${name} : sortie de boucle`;
      case 'loop': {
        const { size } = action;
        if (size !== 0.25 && size !== 1 && size !== 4 && size !== 'unknown') {
          throw new Error('Longueur de boucle invalide');
        }
        if (!deck.playing) throw new Error(`${name} : boucle impossible en pause`);
        deck.loop = makeLoop(deck, size, deck.loop?.start ?? deck.position);
        deck.position = wrap(deck.position, deck.loop);
        return `${name} : boucle ${beats(size)}`;
      }
      case 'cue': {
        const position = Number.isInteger(action.index) ? deck.cues[action.index] : undefined;
        if (position === undefined) throw new Error('Cue invalide');
        deck.position = position;
        deck.loop = null;
        return `${name} : saut au cue ${action.index + 1}`;
      }
      case 'seek': {
        const { position } = action;
        if (!Number.isFinite(position) || position < 0 || position > deck.duration) {
          throw new Error('Position invalide');
        }
        deck.position = position;
        deck.loop = null;
        if (position === deck.duration) deck.playing = false;
        return `${name} : position déplacée`;
      }
    }
  }

  #advance(now: number): void {
    if (!Number.isFinite(now) || now < this.#now) throw new Error('Horodatage invalide ou non monotone');
    const elapsed = now - this.#now;
    this.#now = now;
    for (const deck of this.#decks) {
      if (!deck.playing) continue;
      const position = deck.position + elapsed;
      if (deck.loop) {
        deck.position = wrap(position, deck.loop);
      } else {
        deck.position = Math.min(position, deck.duration);
        if (position >= deck.duration) deck.playing = false;
      }
    }
  }
}
