import { homedir } from 'node:os';
import { join } from 'node:path';
import { startServer } from './server.ts';
import { configuredMixer, listenMixer } from './mixer.ts';

const mixer = configuredMixer(process.env);
const stopMixer = mixer && (await listenMixer(mixer));
const server = await startServer({
  mixer,
  port: Number(process.env.DJLINK_V2_PORT ?? 8282),
  directory: join(homedir(), '.djlink', 'v2-simulation'),
});
console.log(
  'DJ Link V2 · ' +
    (mixer ? 'Titres simulés · Écoute passive ' + mixer.model : 'Simulation isolée') +
    ' · ' +
    server.url
);
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () => {
    stopMixer?.();
    void server.close();
  });
