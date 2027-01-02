// The sliding maximum only keeps gaps that can still become the largest.
// All measurements are local to the display. They are never sent to the server.
export class Intervals {
  #previous?: number;
  #peaks: { at: number; gap: number }[] = [];

  sample(now: number) {
    const last = this.#previous;
    this.#previous = now;
    if (last === undefined || now <= last) return;
    const gap = now - last;
    this.#expire(now);
    while (this.#peaks.length && this.#peaks.at(-1)!.gap <= gap) this.#peaks.pop();
    this.#peaks.push({ at: now, gap });
  }

  #expire(now: number) {
    while (this.#peaks.length && now - this.#peaks[0].at >= 30000) this.#peaks.shift();
  }

  peak(now: number) {
    this.#expire(now);
    return this.#peaks.length ? Math.round(this.#peaks[0].gap) : null;
  }

  reset() {
    this.#previous = undefined;
    this.#peaks.length = 0;
  }
}
