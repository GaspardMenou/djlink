import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { MixerMonitor } from '../src/mixer.ts';
import { startServer } from '../src/server.ts';
import type { Command, Deck, Frame, Layout, Snapshot } from '../src/protocol.ts';

type Server = Awaited<ReturnType<typeof startServer>>;

// Délais maximum d'attente d'une trame : on attend des événements, jamais un temps fixe.
const WAIT_MS = 2_000;
const TEST_MS = 15_000;
const HOSTILE_ORIGIN = 'https://evil.example';
const DEFAULT_LAYOUT: Layout = { revision: 0, order: [1, 2, 3, 4], hidden: [], zoom: 8 };

function rawText(data: WebSocket.RawData): string {
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8');
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString('utf8');
  return data.toString('utf8');
}

// Client WebSocket qui conserve toutes les trames reçues, pour attendre un événement
// à partir d'un repère (mark) pris juste avant l'envoi d'une commande.
class Client {
  readonly frames: Frame[] = [];
  id = '';
  readonly #ws: WebSocket;
  readonly #closed: Promise<void>;
  #wake: (() => void) | undefined;

  private constructor(ws: WebSocket) {
    this.#ws = ws;
    this.#closed = new Promise((resolve) => ws.once('close', () => resolve()));
    ws.on('message', (data) => {
      this.frames.push(JSON.parse(rawText(data)) as Frame);
      this.#wake?.();
    });
  }

  static async connect(url: string, origin: string): Promise<Client> {
    const ws = new WebSocket(`${url.replace(/^http/, 'ws')}/stream`, { origin });
    const client = new Client(ws);
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.on('error', reject);
    });
    const hello = await client.waitFor((f) => f.type === 'hello', 0, 'hello');
    if (hello.type !== 'hello') throw new Error('hello attendu');
    client.id = hello.id;
    return client;
  }

  mark(): number {
    return this.frames.length;
  }

  send(command: Command | string): void {
    this.#ws.send(typeof command === 'string' ? command : JSON.stringify(command));
  }

  waitFor(pred: (frame: Frame) => boolean, from = 0, label = 'trame'): Promise<Frame> {
    let scanned = from;
    return new Promise<Frame>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#wake = undefined;
        reject(new Error(`Délai dépassé (${label})`));
      }, WAIT_MS);
      const check = (): void => {
        while (scanned < this.frames.length) {
          const frame = this.frames[scanned++]!;
          if (pred(frame)) {
            clearTimeout(timer);
            this.#wake = undefined;
            resolve(frame);
            return;
          }
        }
      };
      this.#wake = check;
      check();
    });
  }

  async state(pred: (s: Snapshot) => boolean = () => true, from = 0, label = 'état'): Promise<Snapshot> {
    return (await this.waitFor((f) => f.type === 'state' && pred(f), from, label)) as Snapshot;
  }

  async error(from: number): Promise<string> {
    const frame = await this.waitFor((f) => f.type === 'error', from, 'erreur');
    return frame.type === 'error' ? frame.message : '';
  }

  async close(): Promise<void> {
    if (this.#ws.readyState === WebSocket.CLOSED) return;
    this.#ws.close();
    await this.#closed;
  }
}

function deckOf(s: Snapshot, id: number): Deck {
  const deck = s.decks.find((d) => d.id === id);
  if (!deck) throw new Error(`Deck ${id} absent`);
  return deck;
}

function loopSpan(deck: Deck): { start: number; end: number } {
  const { loop } = deck;
  if (!loop || loop.start === null || loop.end === null) throw new Error(`Deck ${deck.id} : boucle absente`);
  return { start: loop.start, end: loop.end };
}

async function claim(c: Client): Promise<Snapshot> {
  const from = c.mark();
  c.send({ type: 'claim' });
  return c.state((s) => s.operator === c.id, from, 'prise de contrôle');
}

async function release(c: Client): Promise<Snapshot> {
  const from = c.mark();
  c.send({ type: 'release' });
  return c.state((s) => s.operator === null, from, 'libération');
}

// Serveur et clients sur un répertoire temporaire ; tout est fermé en fin de test.
async function harness(t: TestContext, mixer?: MixerMonitor) {
  const directory = await mkdtemp(join(tmpdir(), 'djlink-v2-server-'));
  const clients: Client[] = [];
  let srv: Server | undefined;

  const h = {
    directory,
    get url(): string {
      if (!srv) throw new Error('Serveur arrêté');
      return srv.url;
    },
    async start(): Promise<void> {
      srv = await startServer({ port: 0, directory, mixer });
    },
    async stop(): Promise<void> {
      const current = srv;
      srv = undefined;
      await current?.close();
    },
    async connect(origin?: string): Promise<Client> {
      const client = await Client.connect(h.url, origin ?? h.url);
      clients.push(client);
      return client;
    },
  };

  t.after(async () => {
    for (const client of clients) await client.close();
    await h.stop();
    await rm(directory, { recursive: true, force: true });
  });
  await h.start();
  return h;
}

test('hello puis états périodiques sans commande', { timeout: TEST_MS }, async (t) => {
  const h = await harness(t);
  const c = await h.connect();
  assert.equal(c.frames[0]?.type, 'hello');
  const first = await c.state(() => true, 0, 'premier état');
  assert.equal(first.v, 2);
  assert.equal(first.operator, null);
  assert.equal(first.clients, 1);
  assert.equal(first.decks.length, 4);
  assert.deepEqual(first.layout, DEFAULT_LAYOUT);

  const second = await c.state(() => true, c.mark(), 'second état');
  const third = await c.state(() => true, c.mark(), 'troisième état');
  assert.ok(second.at <= third.at);
});

test('origine hostile refusée, origine du serveur acceptée', { timeout: TEST_MS }, async (t) => {
  const h = await harness(t);
  await assert.rejects(Client.connect(h.url, HOSTILE_ORIGIN));
  const ok = await h.connect();
  assert.notEqual(ok.id, '');
});

test('exclusivité : un seul opérateur, commandes interdites aux autres', { timeout: TEST_MS }, async (t) => {
  const h = await harness(t);
  const a = await h.connect();
  const b = await h.connect();

  const held = await claim(a);
  assert.equal(held.operator, a.id);

  const claimFrom = b.mark();
  b.send({ type: 'claim' });
  assert.notEqual(await b.error(claimFrom), '');
  const stillA = await b.state((s) => s.operator === a.id, claimFrom, 'opérateur toujours A');
  assert.equal(stillA.operator, a.id);

  const pauseFrom = b.mark();
  b.send({ type: 'pause', deck: 1 });
  assert.notEqual(await b.error(pauseFrom), '');
  const layoutFrom = b.mark();
  b.send({ type: 'layout', layout: { ...DEFAULT_LAYOUT, zoom: 4 } });
  assert.notEqual(await b.error(layoutFrom), '');

  // La commande rejetée n'a rien changé : deck 1 joue toujours.
  const after = await b.state(() => true, b.mark(), 'état après commandes rejetées');
  assert.equal(deckOf(after, 1).playing, true);
  assert.deepEqual(after.layout, DEFAULT_LAYOUT);
});

test(
  'commandes invalides : JSON cassé, type inconnu, longueur de boucle invalide',
  { timeout: TEST_MS },
  async (t) => {
    const h = await harness(t);
    const a = await h.connect();
    await claim(a);

    const brokenFrom = a.mark();
    a.send('{pas du json');
    assert.notEqual(await a.error(brokenFrom), '');

    const unknownFrom = a.mark();
    a.send({ type: 'explode' } as unknown as Command);
    assert.notEqual(await a.error(unknownFrom), '');

    const sizeFrom = a.mark();
    a.send({ type: 'loop', deck: 1, size: 3 } as unknown as Command);
    assert.notEqual(await a.error(sizeFrom), '');

    const s = await a.state(() => true, a.mark());
    assert.equal(s.operator, a.id);
    assert.equal(deckOf(s, 1).loop, null);
  }
);

test('boucle ¼ temps partagée entre les clients', { timeout: TEST_MS }, async (t) => {
  const h = await harness(t);
  const a = await h.connect();
  const b = await h.connect();
  await claim(a);

  const from = a.mark();
  a.send({ type: 'loop', deck: 1, size: 0.25 });
  const mine = await a.state((s) => deckOf(s, 1).loop?.size === 0.25, from, 'boucle ¼ (opérateur)');
  const { start, end } = loopSpan(deckOf(mine, 1));
  assert.equal(end - start, 75);

  const seen = await b.state((s) => deckOf(s, 1).loop?.size === 0.25, b.mark(), 'boucle ¼ (spectateur)');
  assert.deepEqual(loopSpan(deckOf(seen, 1)), { start, end });

  // La position reste dans la boucle d'un état à l'autre.
  for (let i = 0; i < 3; i++) {
    const next = await b.state(() => true, b.mark(), 'état en boucle');
    const { position } = deckOf(next, 1);
    assert.ok(position >= start && position < end, `position ${position} hors boucle`);
  }
});

test('pause, lecture, libération et reprise par un autre client', { timeout: TEST_MS }, async (t) => {
  const h = await harness(t);
  const a = await h.connect();
  const b = await h.connect();
  await claim(a);

  const pauseFrom = a.mark();
  a.send({ type: 'pause', deck: 1 });
  const paused = await a.state((s) => deckOf(s, 1).playing === false, pauseFrom, 'pause');
  assert.equal(deckOf(paused, 1).playing, false);

  const playFrom = a.mark();
  a.send({ type: 'play', deck: 1 });
  const playing = await a.state((s) => deckOf(s, 1).playing === true, playFrom, 'lecture');
  assert.equal(deckOf(playing, 1).playing, true);

  const released = await release(a);
  assert.equal(released.operator, null);

  // Après libération, A n'a plus le droit de commander.
  const forbiddenFrom = a.mark();
  a.send({ type: 'pause', deck: 1 });
  assert.notEqual(await a.error(forbiddenFrom), '');

  const taken = await claim(b);
  assert.equal(taken.operator, b.id);
});

test('perte de l’opérateur : libéré automatiquement, reprise possible', { timeout: TEST_MS }, async (t) => {
  const h = await harness(t);
  const a = await h.connect();
  const b = await h.connect();
  await claim(a);

  const from = b.mark();
  await a.close();
  const lost = await b.state((s) => s.operator === null && s.clients === 1, from, 'perte opérateur');
  assert.equal(lost.operator, null);

  const taken = await claim(b);
  assert.equal(taken.operator, b.id);
});

test('reconnexion sans perte de session ni réarmement', { timeout: TEST_MS }, async (t) => {
  const h = await harness(t);
  const a = await h.connect();
  const before = await claim(a);
  const session = before.session;

  const pauseFrom = a.mark();
  a.send({ type: 'pause', deck: 1 });
  const paused = await a.state((s) => deckOf(s, 1).playing === false, pauseFrom, 'pause');
  const frozenPosition = deckOf(paused, 1).position;

  const loopFrom = a.mark();
  a.send({ type: 'loop', deck: 2, size: 1 });
  await a.state((s) => deckOf(s, 2).loop?.size === 1, loopFrom, 'boucle 1 temps');

  // Fermeture de tous les clients, puis reconnexion.
  await a.close();
  const c = await h.connect();
  const resumed = await c.state(() => true, 0, 'état après reconnexion');

  assert.equal(resumed.session, session);
  assert.equal(resumed.operator, null);
  assert.equal(deckOf(resumed, 1).playing, false);
  assert.equal(deckOf(resumed, 1).position, frozenPosition);
  // Une réinitialisation aurait remis la boucle d'origine (4 temps) et deck 2 lecture.
  assert.equal(deckOf(resumed, 2).loop?.size, 1);

  // La session reste pilotable après reconnexion.
  const reclaimed = await claim(c);
  assert.equal(reclaimed.operator, c.id);
  assert.equal(reclaimed.session, session);
});

test('disposition : droits, révision, zoom et conflits', { timeout: TEST_MS }, async (t) => {
  const h = await harness(t);
  const a = await h.connect();
  const b = await h.connect();

  const initial = await a.state(() => true, 0, 'disposition initiale');
  assert.deepEqual(initial.layout, DEFAULT_LAYOUT);

  // Un non-opérateur ne peut pas modifier la disposition.
  const deniedFrom = b.mark();
  b.send({ type: 'layout', layout: { revision: 0, order: [2, 1, 3, 4], hidden: [], zoom: 4 } });
  assert.notEqual(await b.error(deniedFrom), '');

  await claim(a);

  // Révision périmée : rejet, disposition inchangée.
  const staleFrom = a.mark();
  a.send({ type: 'layout', layout: { revision: 7, order: [2, 1, 3, 4], hidden: [4], zoom: 4 } });
  assert.notEqual(await a.error(staleFrom), '');
  const unchanged = await a.state(() => true, a.mark(), 'disposition inchangée');
  assert.deepEqual(unchanged.layout, DEFAULT_LAYOUT);

  // Zoom hors de [2, 4, 8, 16] : rejet.
  const zoomFrom = a.mark();
  a.send({ type: 'layout', layout: { revision: 0, order: [1, 2, 3, 4], hidden: [], zoom: 3 } });
  assert.notEqual(await a.error(zoomFrom), '');

  // Modification valide : le serveur incrémente la révision.
  const applyFrom = a.mark();
  a.send({ type: 'layout', layout: { revision: 0, order: [2, 1, 3, 4], hidden: [4], zoom: 4 } });
  const applied = await a.state((s) => s.layout.revision === 1, applyFrom, 'révision 1');
  assert.deepEqual(applied.layout, { revision: 1, order: [2, 1, 3, 4], hidden: [4], zoom: 4 });

  // Libération puis reprise par B : B doit partir de la révision courante.
  await release(a);
  await claim(b);

  const conflictFrom = b.mark();
  b.send({ type: 'layout', layout: { revision: 0, order: [1, 2, 3, 4], hidden: [], zoom: 2 } });
  assert.notEqual(await b.error(conflictFrom), '');

  const nextFrom = b.mark();
  b.send({ type: 'layout', layout: { revision: 1, order: [1, 2, 3, 4], hidden: [], zoom: 16 } });
  const nextState = await b.state((s) => s.layout.revision === 2, nextFrom, 'révision 2');
  assert.deepEqual(nextState.layout, { revision: 2, order: [1, 2, 3, 4], hidden: [], zoom: 16 });
});

test('persistance : seule la disposition survit au redémarrage', { timeout: TEST_MS }, async (t) => {
  const h = await harness(t);
  const a = await h.connect();
  await claim(a);

  const layoutFrom = a.mark();
  a.send({ type: 'layout', layout: { revision: 0, order: [3, 1, 4, 2], hidden: [2], zoom: 2 } });
  await a.state((s) => s.layout.revision === 1, layoutFrom, 'disposition enregistrée');

  const pauseFrom = a.mark();
  a.send({ type: 'pause', deck: 1 });
  await a.state((s) => deckOf(s, 1).playing === false, pauseFrom, 'pause avant redémarrage');

  await a.close();
  await h.stop();
  await h.start();

  const c = await h.connect();
  const restarted = await c.state(() => true, 0, 'état après redémarrage');
  assert.deepEqual(restarted.layout, { revision: 1, order: [3, 1, 4, 2], hidden: [2], zoom: 2 });
  assert.equal(restarted.operator, null);
  // La simulation n'est pas persistée : deck 1 revient en lecture.
  assert.equal(deckOf(restarted, 1).playing, true);

  // La révision reprend là où elle s'était arrêtée.
  await claim(c);
  const continueFrom = c.mark();
  c.send({ type: 'layout', layout: { revision: 1, order: [3, 1, 4, 2], hidden: [2], zoom: 4 } });
  const continued = await c.state(
    (s) => s.layout.revision === 2,
    continueFrom,
    'révision 2 après redémarrage'
  );
  assert.equal(continued.layout.zoom, 4);
});

test('un fichier de disposition invalide est préservé à part', async (t) => {
  const { writeFile, readFile, readdir } = await import('node:fs/promises');
  const directory = await mkdtemp(join(tmpdir(), 'djlink-recovery-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, 'layout.json'), '{bad');
  const server = await startServer({ port: 0, directory });
  t.after(() => server.close());
  const client = await Client.connect(server.url, server.url);
  assert.deepEqual((await client.state()).layout, DEFAULT_LAYOUT);
  const backup = (await readdir(directory)).find((name) => name.startsWith('layout.json.invalid-'));
  assert.ok(backup);
  assert.equal(await readFile(join(directory, backup), 'utf8'), '{bad');
  await client.close();
});

test(
  'les positions et l’antenne suivent l’opérateur sur les deux écrans',
  { timeout: TEST_MS },
  async (t) => {
    const h = await harness(t);
    const a = await h.connect(),
      b = await h.connect();
    await claim(a);
    const denied = b.mark();
    b.send({ type: 'onAir', deck: 2, value: true });
    assert.match(await b.error(denied), /Lecture seule/);
    const first = b.mark();
    a.send({ type: 'fader', deck: 2, value: 0 });
    const muted = await b.state((s) => deckOf(s, 2).fader === 0, first);
    assert.equal(deckOf(muted, 2).onAir, false);
    const second = b.mark();
    a.send({ type: 'onAir', deck: 2, value: null });
    const unknown = await b.state((s) => deckOf(s, 2).onAir === null, second);
    assert.equal(deckOf(unknown, 2).fader, 0);
  }
);

test(
  'LINK en lecture seule : seul un paquet de la table fait apparaître un fader',
  { timeout: TEST_MS },
  async (t) => {
    const mixer = new MixerMonitor('DJM-A9', '192.0.2.3', '2,1,0,4');
    const h = await harness(t, mixer);
    const a = await h.connect();
    const first = await claim(a);
    assert.equal(first.mixer?.model, 'DJM-A9');
    assert.ok(first.decks.every((d) => d.fader === null && d.onAir === null));
    for (const command of [
      { type: 'onAir', value: true },
      { type: 'fader', value: 100 },
    ] as const) {
      const mark = a.mark();
      a.send({ ...command, deck: 1 });
      assert.match(await a.error(mark), /Table LINK en lecture seule/);
    }
    const msg = Buffer.alloc(248);
    msg.write('Qspt1WmJOL');
    msg[10] = 0x39;
    msg.write('DJM-A9', 11);
    msg[71] = 255;
    const from = a.mark();
    mixer.ingest(msg, 50002, mixer.ip, performance.now());
    const state = await a.state((s) => deckOf(s, 1).fader === 127, from);
    assert.equal(deckOf(state, 1).onAir, null);
    assert.equal(deckOf(state, 2).fader, 0);
    assert.equal(deckOf(state, 3).fader, null);
  }
);

test(
  'écran personnalisé : publication indépendante du Mix, conflits et redémarrage',
  { timeout: TEST_MS },
  async (t) => {
    const h = await harness(t);
    const a = await h.connect(),
      b = await h.connect();
    const base = (await b.state()).board;
    const board = { revision: 0, tiles: [base.tiles[1]] };
    const denied = b.mark();
    b.send({ type: 'board', board });
    assert.match(await b.error(denied), /Lecture seule/);
    await claim(a);
    const bad = a.mark();
    a.send({ type: 'board', board: { revision: 0, tiles: [] } });
    assert.match(await a.error(bad), /invalide/);
    const sent = b.mark();
    a.send({ type: 'board', board });
    const saved = await b.state((s) => s.board.revision === 1, sent);
    assert.deepEqual(saved.layout, DEFAULT_LAYOUT);
    assert.deepEqual(saved.board.tiles, board.tiles);
    const stale = a.mark();
    a.send({ type: 'board', board: base });
    assert.match(await a.error(stale), /modifiée/);
    await a.close();
    await b.close();
    await h.stop();
    await h.start();
    const c = await h.connect();
    const reloaded = await c.state();
    assert.deepEqual(reloaded.board, saved.board);
    assert.equal(reloaded.operator, null);
  }
);
