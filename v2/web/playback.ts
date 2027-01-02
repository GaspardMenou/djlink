import type { Deck, Snapshot } from '../src/protocol.ts';

export const signalTimeout = 1500;
type Stamp = Pick<Snapshot, 'session' | 'seq' | 'at'>;
export type Timing = Stamp & {
  received: number;
  // Browser time minus server time, in ms. The two clocks have unrelated origins.
  offset: number;
  target: number;
};
export type DisplayDeck = Deck & { timing: Timing };

function offsetAt(timing: Timing, now: number) {
  // Slew by at most 2% of real time. Bursts of messages cannot accelerate the correction.
  const limit = Math.max(0, now - timing.received) * 0.02;
  return timing.offset + Math.max(-limit, Math.min(limit, timing.target - timing.offset));
}

export function observe(previous: Timing | undefined, stamp: Stamp, received: number): Timing | undefined {
  const { session, at, seq } = stamp;
  if (!Number.isFinite(at) || !Number.isFinite(received) || !Number.isSafeInteger(seq)) return;
  const sample = received - at;
  if (!previous || session !== previous.session) {
    return { session, at, seq, received, offset: sample, target: sample };
  }
  if (seq <= previous.seq || at < previous.at || received < previous.received) return;
  // Extra transit delay only increases the sample. Follow the fastest path, allowing
  // its baseline to drift slowly (0.5 ms/s) as the two clocks run at different rates.
  const target = Math.min(sample, previous.target + (received - previous.received) * 0.0005);
  if (sample - target >= signalTimeout) return;
  // The tablet's monotonic clock can stop during sleep while the server keeps running.
  const offset = previous.target - sample >= signalTimeout ? sample : offsetAt(previous, received);
  return { session, at, seq, received, offset, target };
}

export function positionAt(deck: DisplayDeck, now: number) {
  if (!deck.online || !deck.playing) return deck.position;
  const t = deck.timing;
  const elapsed = Math.min(signalTimeout, now - offsetAt(t, now) - t.at);
  const position = deck.position + elapsed;
  const loop = deck.loop;
  if (loop?.start != null && loop.end != null && loop.end > loop.start) {
    const length = loop.end - loop.start;
    const phase = (position - loop.start) % length;
    return loop.start + (phase < 0 ? phase + length : phase);
  }
  return Math.max(0, Math.min(deck.duration, position));
}
