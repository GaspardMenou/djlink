import { createSocket, type Socket } from 'node:dgram';
import { once } from 'node:events';
import { isIPv4 } from 'node:net';
import type { Deck, MixerModel } from './protocol.ts';

type Sample<T> = { at: number; value: T };
function fresh<T>(sample: Sample<T> | undefined, now: number): T | null {
  return sample && now >= sample.at && now - sample.at < 1500 ? sample.value : null;
}

// Passive input only. Observed formats and references are documented in README.md.
export class MixerMonitor {
  readonly model: MixerModel;
  readonly ip: string;
  readonly channels: readonly number[];
  #air = new Map<number, Sample<boolean>>();
  #positions = new Map<number, Sample<number>>();

  constructor(model: string, ip: string, mapping?: string) {
    if (model !== 'XDJ-AZ' && model !== 'DJM-A9' && model !== 'DJM-V10')
      throw new Error('Choisir XDJ-AZ, DJM-A9 ou DJM-V10 dans DJLINK_MIXER_MODEL.');
    if (!isIPv4(ip) || ip === '0.0.0.0') throw new Error('Adresse DJLINK_MIXER_IP invalide.');
    this.model = model;
    this.ip = ip;
    if (model === 'XDJ-AZ') {
      if (mapping) throw new Error('Le XDJ-AZ utilise les numéros de platine de ses statuts.');
      this.channels = [1, 2, 3, 4];
    } else {
      const channels = mapping?.split(',').map((c) => (/^[0-6]$/.test(c) ? Number(c) : NaN)) ?? [];
      const assigned = channels.filter(Boolean);
      if (
        channels.length !== 4 ||
        channels.some((ch) => !Number.isInteger(ch) || ch > (model === 'DJM-V10' ? 6 : 4)) ||
        !assigned.length ||
        assigned.length !== new Set(assigned).size
      )
        throw new Error(
          'DJLINK_MIXER_CHANNELS doit associer 4 platines à des voies distinctes, 0 pour ignorer.'
        );
      this.channels = channels;
    }
  }

  ingest(data: Buffer, port: number, sender: string, at: number) {
    if (sender !== this.ip || data.length < 36 || data.toString('latin1', 0, 10) !== 'Qspt1WmJOL') return;
    const name = data.toString('latin1', 11, 31).split('\0')[0].trim();
    if (name !== this.model) return;
    const type = data[10];
    if (this.model === 'XDJ-AZ') {
      // An AZ status describes one deck. Its routing flag has no continuous position.
      const id = data[0x21];
      if (port === 50002 && type === 0x0a && data.length === 292 && id >= 1 && id <= 4)
        this.#air.set(id, { at, value: !!(data[0x89] & 8) });
      return;
    }
    const count = this.model === 'DJM-V10' ? 6 : 4;
    if (type === 0x39 && (port === 50001 || port === 50002) && data.length === 248) {
      for (let i = 0; i < count; i++) {
        const raw = data[0x2f + 24 * i];
        this.#positions.set(i + 1, { at, value: Math.round((raw * 127) / 255) });
      }
    } else if (type === 0x03 && port === 50001 && (data.length === 45 || data.length === 53)) {
      const flags = [...data.subarray(36, 40)];
      if (data.length === 53 && count === 6) flags.push(data[45], data[46]);
      if (flags.some((value) => value > 1)) return;
      this.#air.clear();
      flags.forEach((value, i) => this.#air.set(i + 1, { at, value: value === 1 }));
    }
  }

  apply(decks: Deck[], now: number) {
    // Opting in replaces *both* simulated signals, even before the first packet.
    for (const deck of decks) {
      const ch = deck.online ? this.channels[deck.id - 1] : 0;
      deck.onAir = fresh(this.#air.get(ch), now);
      deck.fader = fresh(this.#positions.get(ch), now);
    }
  }
}

export function configuredMixer(env: NodeJS.ProcessEnv) {
  const { DJLINK_MIXER_MODEL: model, DJLINK_MIXER_IP: ip, DJLINK_MIXER_CHANNELS: channels } = env;
  if (!model && !ip && !channels) return undefined;
  return new MixerMonitor(model ?? '', ip ?? '', channels);
}

export async function listenMixer(mixer: MixerMonitor) {
  const sockets: Socket[] = [];
  const close = () => {
    for (const socket of sockets.splice(0)) socket.close();
  };
  try {
    for (const port of mixer.model === 'XDJ-AZ' ? [50002] : [50001, 50002]) {
      const socket = createSocket('udp4');
      socket.on('message', (packet, sender) => mixer.ingest(packet, port, sender.address, performance.now()));
      socket.bind(port, mixer.ip.startsWith('127.') ? '127.0.0.1' : '0.0.0.0');
      await once(socket, 'listening');
      sockets.push(socket);
      socket.on('error', (error) => {
        console.error('Écoute de la table interrompue', error.message);
        close();
      });
    }
  } catch (error) {
    close();
    throw error;
  }
  return close;
}
