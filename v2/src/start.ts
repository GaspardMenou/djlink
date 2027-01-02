import { homedir } from 'node:os';
import { join } from 'node:path';
import { startServer } from './server.ts';

const server = await startServer({
  port: Number(process.env.DJLINK_V2_PORT ?? 8282),
  directory: join(homedir(), '.djlink', 'v2-simulation'),
});
console.log('DJ Link V2 · Simulation isolée · ' + server.url);
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => void server.close());
