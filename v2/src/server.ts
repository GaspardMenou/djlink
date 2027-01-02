import { createServer, type Server, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import type { MixerMonitor } from './mixer.ts';
import { initialBoard, parseBoard } from './board.ts';
import { localAdapters, screenShare } from './sharing.ts';
import { Engine } from './engine.ts';
import { parseLayout, type Command, type Snapshot, type Layout, type Frame } from './protocol.ts';

const assets = new Map([
  ['/', ['web/index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['dist/app.js', 'text/javascript; charset=utf-8']],
  ['/app.css', ['dist/app.css', 'text/css; charset=utf-8']],
]);

export async function startServer({
  port,
  directory,
  mixer,
  adapters = localAdapters,
}: {
  port: number;
  directory: string;
  mixer?: MixerMonitor;
  adapters?: typeof localAdapters;
}) {
  const session = randomUUID();
  const engine = new Engine(performance.now());
  let event = 'Simulation démarrée';
  function store<T extends { revision: number }>(
    name: string,
    fallback: T,
    parse: (value: unknown, restore?: boolean) => T
  ) {
    const file = join(directory, name + '.json');
    let current = fallback;
    if (existsSync(file)) {
      const raw = readFileSync(file, 'utf8');
      try {
        current = parse(JSON.parse(raw), true);
      } catch {
        const backup = file + '.invalid-' + session;
        renameSync(file, backup);
        event = name + '.json illisible, valeurs par défaut restaurées';
        console.warn(event + ' · ' + backup);
      }
    }
    function save(input: unknown) {
      const next = parse(input);
      if (next.revision !== current.revision)
        throw new Error('Disposition modifiée depuis un autre écran. Recharge la vue.');
      next.revision++;
      const tmp = file + '.' + session + '.tmp';
      try {
        mkdirSync(directory, { recursive: true });
        writeFileSync(tmp, JSON.stringify(next), { mode: 0o600, flag: 'wx', flush: true });
        renameSync(tmp, file);
      } catch {
        try {
          rmSync(tmp, { force: true });
        } catch {}
        throw new Error('Écriture de la disposition impossible.');
      }
      current = next;
    }
    return { read: () => current, save };
  }
  const layout = store<Layout>(
    'layout',
    { revision: 0, order: [1, 2, 3, 4], hidden: [], zoom: 8 },
    parseLayout
  );
  const board = store('board', initialBoard, parseBoard);

  let authority = '';
  function serve(req: IncomingMessage, res: ServerResponse, authority: string) {
    const asset = assets.get(req.url ?? '');
    if (req.headers.host !== authority || req.method !== 'GET' || !asset) {
      res.writeHead(404).end();
      return;
    }
    const [path, mime] = asset;
    const url = new URL('../' + path, import.meta.url);
    if (!existsSync(url)) {
      res.writeHead(503).end('Exécuter npm run build dans v2.');
      return;
    }
    res.writeHead(200, {
      'Content-Type': mime,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
      'Content-Security-Policy':
        "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws://" +
        authority +
        "; frame-ancestors 'none'; base-uri 'none'",
    });
    res.end(readFileSync(url));
  }
  const http = createServer((req, res) => {
    if (req.url === '/sharing') void share.handle(req, res, authority);
    else serve(req, res, authority);
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096, perMessageDeflate: false });
  const peers = new Map<WebSocket, { id: string; alive: boolean; viewer: boolean }>();
  let seq = 0,
    operator: string | null = null;
  let stopping = false;
  function broadcast() {
    if (stopping || !peers.size) return;
    const at = performance.now();
    const decks = engine.snapshot(at);
    mixer?.apply(decks, at);
    const snapshot: Snapshot = {
      mixer: mixer && { model: mixer.model, channels: mixer.channels },
      v: 2,
      type: 'state',
      session,
      seq: ++seq,
      at,
      decks,
      clients: peers.size,
      operator,
      layout: layout.read(),
      board: board.read(),
      event,
    };
    const payload = JSON.stringify(snapshot);
    for (const ws of peers.keys()) {
      if (ws.bufferedAmount > 64 * 1024) ws.terminate();
      else if (ws.readyState === WebSocket.OPEN) ws.send(payload);
    }
  }

  function command(id: string, cmd: Command) {
    if (!cmd || typeof cmd.type !== 'string') throw new Error('Commande invalide.');
    if (cmd.type === 'claim') {
      if (operator && operator !== id) throw new Error('Un autre écran a la main.');
      operator = id;
      event = 'Commande attribuée';
    } else {
      if (operator !== id) throw new Error('Lecture seule. Prends la main pour piloter la simulation.');
      if (cmd.type === 'release') {
        operator = null;
        event = 'Commande libérée';
      } else if (cmd.type === 'layout') {
        layout.save(cmd.layout);
        event = 'Disposition enregistrée';
      } else if (cmd.type === 'board') {
        board.save(cmd.board);
        event = 'Écran personnalisé enregistré';
      } else {
        if (mixer && (cmd.type === 'onAir' || cmd.type === 'fader'))
          throw new Error('Table LINK en lecture seule.');
        event = engine.apply(cmd, performance.now());
      }
    }
    broadcast();
  }
  function attach(
    server: Server,
    authority: string,
    protocol?: string,
    allowed?: (req: IncomingMessage) => boolean
  ) {
    const viewer = !!protocol;
    server.on('upgrade', (req, socket, head) => {
      if (
        stopping ||
        (allowed && !allowed(req)) ||
        req.headers['sec-websocket-protocol'] !== protocol ||
        (viewer && peers.size >= 12) ||
        req.headers.host !== authority ||
        req.headers.origin !== 'http://' + authority ||
        req.url !== '/stream' ||
        peers.size >= 16
      ) {
        socket.on('error', () => socket.destroy());
        socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        const peer = { id: randomUUID(), alive: true, viewer };
        peers.set(ws, peer);
        const send = (frame: Frame) => ws.send(JSON.stringify(frame));
        ws.on('error', () => ws.terminate());
        ws.on('pong', () => {
          peer.alive = true;
        });
        ws.on('close', () => {
          peers.delete(ws);
          if (operator === peer.id) {
            operator = null;
            event = 'Écran de commande déconnecté';
          }
          broadcast();
        });
        ws.on('message', (data, binary) => {
          if (viewer) return ws.close(1008, 'Lecture seule');
          if (binary) return ws.close(1003);
          try {
            command(peer.id, JSON.parse(data.toString()));
          } catch (error) {
            const message =
              error instanceof Error && !(error instanceof SyntaxError) ? error.message : 'Message invalide.';
            send({ v: 2, type: 'error', message });
          }
        });
        send({ v: 2, type: 'hello', id: peer.id });
        broadcast();
      });
    });
  }
  const share = screenShare({
    adapters,
    serve,
    attach,
    count: () => [...peers.values()].filter((p) => p.viewer).length,
    disconnect: () => {
      for (const [ws, peer] of peers) if (peer.viewer) ws.terminate();
    },
  });
  http.listen(port, '127.0.0.1');
  await once(http, 'listening');
  const addr = http.address();
  if (!addr || typeof addr === 'string') throw new Error('Port local indisponible');
  authority = '127.0.0.1:' + addr.port;
  attach(http, authority);
  const ticks = setInterval(broadcast, 100);
  const heartbeat = setInterval(() => {
    for (const [ws, peer] of peers) {
      if (!peer.alive) ws.terminate();
      else {
        peer.alive = false;
        ws.ping();
      }
    }
  }, 3000);
  return {
    url: 'http://' + authority,
    async close() {
      stopping = true;
      await share.stop();
      clearInterval(ticks);
      clearInterval(heartbeat);
      for (const ws of peers.keys()) ws.terminate();
      wss.close();
      await new Promise<void>((resolve) => http.close(() => resolve()));
    },
  };
}
