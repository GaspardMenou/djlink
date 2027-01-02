import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type IncomingMessage, type ServerResponse, type Server } from 'node:http';
import { networkInterfaces } from 'node:os';
import { BlockList } from 'node:net';

export type Adapter = { name: string; address: string; cidr: string };
export type ShareInfo = { adapters: Omit<Adapter, 'cidr'>[]; link?: string; viewers: number };

export function localAdapters(): Adapter[] {
  return Object.entries(networkInterfaces()).flatMap(([name, addresses]) =>
    (addresses ?? []).flatMap(({ address, cidr, internal, family }) =>
      family === 'IPv4' && !internal && cidr && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address)
        ? [{ name, address, cidr }]
        : []
    )
  );
}

// The management route belongs exclusively to the loopback HTTP server.
// The second listener serves static assets and authenticated read-only upgrades.
export function screenShare({
  adapters,
  serve,
  attach,
  disconnect,
  count,
}: {
  adapters: () => Adapter[];
  serve: (req: IncomingMessage, res: ServerResponse, host: string) => void;
  attach: (
    server: Server,
    host: string,
    protocol: string,
    allowed: (req: IncomingMessage) => boolean
  ) => void;
  disconnect: () => void;
  count: () => number;
}) {
  let current: { server: Server; link: string } | undefined;
  let opening: Server | undefined;
  let busy = false;
  async function stop() {
    const server = current?.server ?? opening;
    current = undefined;
    opening = undefined;
    if (!server) return;
    disconnect();
    const closed = new Promise<void>((resolve) => server.close(() => resolve()));
    server.closeAllConnections();
    await closed;
  }
  async function start(adapter: Adapter, port: number) {
    const peers = new BlockList();
    peers.addSubnet(adapter.address, Number(adapter.cidr.split('/')[1]));
    const token = randomBytes(24).toString('hex');
    let host = '';
    const allowed = (req: IncomingMessage) =>
      current?.server === server && !!req.socket.remoteAddress && peers.check(req.socket.remoteAddress);
    const server = createServer((req, res) => {
      if (!allowed(req) || req.url === '/') return res.writeHead(404).end();
      if (req.url === '/view') req.url = '/';
      serve(req, res, host);
    });
    opening = server;
    try {
      server.listen(port, adapter.address);
      await once(server, 'listening');
      if (opening !== server) {
        server.close();
        return;
      }
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw Error();
      host = adapter.address + ':' + addr.port;
      attach(server, host, 'djlink.' + token, allowed);
      current = { server, link: 'http://' + host + '/view#join=' + token };
    } finally {
      opening = undefined;
    }
  }
  async function handle(req: IncomingMessage, res: ServerResponse, authority: string) {
    res.setHeader('Cache-Control', 'no-store');
    if (
      req.headers.host !== authority ||
      req.headers['x-djlink'] !== 'display' ||
      (req.method !== 'GET' && (req.method !== 'POST' || req.headers.origin !== 'http://' + authority))
    ) {
      res.writeHead(403).end();
      return;
    }
    const available = adapters();
    if (req.method === 'POST') {
      if (busy) {
        res.writeHead(409).end();
        return;
      }
      busy = true;
      try {
        const address = req.headers['x-address'];
        if (address === 'stop') await stop();
        else {
          const selected = available.find((a) => a.address === address);
          if (!selected || current) {
            res.writeHead(409).end();
            return;
          }
          // A loopback-only test adapter already hosts the local operator.
          await start(selected, selected.address === req.socket.localAddress ? 0 : req.socket.localPort!);
        }
      } catch {
        res.writeHead(503).end();
        return;
      } finally {
        busy = false;
      }
    }
    const info: ShareInfo = {
      adapters: available.map(({ name, address }) => ({ name, address })),
      link: current?.link,
      viewers: count(),
    };
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(info));
  }
  return { handle, stop };
}
