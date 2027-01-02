import { Pause, Play, Repeat2, Unplug } from 'lucide-react';
import type { Deck } from '../src/protocol.ts';
import { Overview, type Palette } from './Wave.tsx';
import './cabin.css';

export type Feed = {
  decks: Deck[];
  palette: Palette;
  channels: (number | undefined)[];
  source: string;
};
export const pad = (n: number) => String(Math.floor(n)).padStart(2, '0');
export function remaining(d: Deck) {
  const seconds = Math.ceil(Math.max(0, d.duration - d.position) / 1000);
  return pad(seconds / 60) + ':' + pad(seconds % 60);
}

export function Air({ deck }: { deck: Deck }) {
  const air = deck.online ? deck.onAir : null;
  return (
    <strong className={'air ' + (air == null ? 'unreported' : air ? 'live' : 'off')} role="status">
      {air == null ? 'AIR ?' : air ? 'ON AIR' : 'OFF AIR'}
    </strong>
  );
}

export function Player({ deck: d, palette }: { deck: Deck; palette: Palette }) {
  const loop = d.loop?.size;
  return (
    <article className="player" aria-label={'Lecteur ' + d.id}>
      <div className="playerTop">
        <b>{pad(d.id)}</b>
        <div className="names">
          <h2 title={d.title}>{d.title}</h2>
          <span>{d.artist}</span>
        </div>
        {d.master && <strong>Master</strong>}
      </div>
      {!d.online ? (
        <div className="noSignal">
          <Unplug /> Signal perdu
        </div>
      ) : (
        <>
          <div className="overview">
            <Overview deck={d} palette={palette} />
          </div>
          <div className="platter">
            <svg viewBox="0 0 200 200" aria-hidden="true">
              <circle cx="100" cy="100" r="95" stroke="#525961" strokeWidth="1" />
              <circle
                cx="100"
                cy="100"
                r="88"
                stroke="#737b85"
                strokeWidth="6"
                strokeDasharray="1 3"
                pathLength="480"
              />
              <circle cx="100" cy="100" r="78" stroke="#303943" strokeWidth="4" />
              <circle
                cx="100"
                cy="100"
                r="78"
                stroke={loop ? 'var(--accent)' : 'currentColor'}
                strokeWidth="4"
                pathLength="100"
                strokeDasharray={(100 * d.position) / d.duration + ' 100'}
                transform="rotate(-90 100 100)"
              />
              <circle cx="100" cy="100" r="69" fill="#080a0d" stroke="#333940" />
            </svg>
            <div>
              <small>Restant</small>
              <b>{remaining(d)}</b>
              <span>{d.bpm.toFixed(1)} BPM</span>
            </div>
          </div>
          <div className="playerStatus">
            <span>
              {d.playing ? <Play fill="currentColor" /> : <Pause fill="currentColor" />}
              {d.playing ? 'Lecture' : 'Pause'}
            </span>
            {loop && (
              <span className="inLoop">
                <Repeat2 />
                {loop === 'unknown' ? 'Boucle' : (loop === 0.25 ? '¼' : loop) + ' temps'}
              </span>
            )}
          </div>
        </>
      )}
    </article>
  );
}

export function Console({ feed }: { feed: Feed }) {
  const { source, decks, channels } = feed;
  const az = source === 'XDJ-AZ';
  const sorted = [...decks].sort((a, b) => (channels[a.id - 1] || 99) - (channels[b.id - 1] || 99));
  return (
    <section className="console" aria-label="Mixeur">
      <div className="consoleTitle">
        <h2>Mixeur</h2>
        <span>{source}</span>
      </div>
      <div className={az ? 'azBank' : 'bank'}>
        {sorted.map((d) => {
          if (az)
            return (
              <div key={d.id} className="azSignal">
                <span>Platine {pad(d.id)}</span>
                <Air deck={d} />
              </div>
            );
          const route = channels[d.id - 1];
          const value = d.online ? d.fader : null;
          return (
            <div key={d.id} className="channel" aria-label={'Voie de la platine ' + d.id}>
              <span>{route ? 'CH ' + route : 'Non liée'}</span>
              <b>{pad(d.id)}</b>
              <Air deck={d} />
              {value != null ? (
                <div
                  className="travel"
                  role="meter"
                  aria-label={'Fader de voie ' + d.id}
                  aria-valuemin={0}
                  aria-valuemax={127}
                  aria-valuenow={value}
                >
                  <div style={{ height: (value / 127) * 100 + '%' }}>
                    <span />
                  </div>
                </div>
              ) : (
                <div className="noTravel">{!d.online ? 'Hors ligne' : 'Sans retour'}</div>
              )}
            </div>
          );
        })}
      </div>
      {az && <small>Positions des faders indisponibles sur cette source.</small>}
    </section>
  );
}

export function Cabin({ feed }: { feed: Feed }) {
  const master = feed.decks.find((d) => d.master && d.online);
  return (
    <main className="cabin">
      {feed.decks.map((d) => (
        <Player key={d.id} deck={d} palette={feed.palette} />
      ))}
      <div className="desk">
        <div className="deskClock">
          <span>{master ? 'Master ' + pad(master.id) : 'Sans master'}</span>
          <strong>
            {master?.bpm.toFixed(1) ?? '—'} <small>BPM</small>
          </strong>
          <div aria-hidden="true">
            {[0, 1, 2, 3].map((i) => (
              <b
                className={
                  master?.playing && Math.floor((master.position * master.bpm) / 60000) % 4 === i ? 'now' : ''
                }
                key={i}
              />
            ))}
          </div>
        </div>
        <Console feed={feed} />
      </div>
    </main>
  );
}
