import { useEffect, useState } from 'react';
import { Pause, Play, Unplug, SlidersVertical, ArrowDownToLine } from 'lucide-react';
import type { Deck } from '../src/protocol.ts';
import type { DisplayDeck } from './playback.ts';
import { Wave, Overview, usePlayhead, type Palette, type createZoom } from './Wave.tsx';
import './cabin.css';

export type Feed = {
  decks: DisplayDeck[];
  palette: Palette;
  channels: (number | undefined)[];
  source: string;
};
export const pad = (n: number) => String(Math.floor(n)).padStart(2, '0');
export function Remaining({ deck }: { deck: DisplayDeck }) {
  const [seconds, setSeconds] = useState(() => Math.ceil((deck.duration - deck.position) / 1000));
  usePlayhead(deck, (position) => setSeconds(Math.ceil(Math.max(0, deck.duration - position) / 1000)));
  return (
    <>
      {pad(seconds / 60)}:{pad(seconds % 60)}
    </>
  );
}

export function BeatLights({ deck, active }: { deck?: DisplayDeck; active: string }) {
  const [beat, setBeat] = useState(-1);
  usePlayhead(deck, (position) =>
    setBeat(deck?.playing && position < deck.duration ? Math.floor((position * deck.bpm) / 60000) % 4 : -1)
  );
  return (
    <>
      {[0, 1, 2, 3].map((i) => (
        <b className={beat === i ? active : ''} key={i} />
      ))}
    </>
  );
}

export function Air({ deck }: { deck: Deck }) {
  const air = deck.online ? deck.onAir : null;
  return (
    <strong className={'air ' + (air == null ? 'unreported' : air ? 'live' : 'off')} role="status">
      {air == null ? 'AIR ?' : air ? 'ON AIR' : 'OFF AIR'}
    </strong>
  );
}

type ZoomProps = { zoom: ReturnType<typeof createZoom> };
export type SetFader = (deck: number, value: number) => void;

export function Player({ deck: d, palette, zoom }: ZoomProps & { deck: DisplayDeck; palette: Palette }) {
  return (
    <article className="player" aria-label={'Lecteur ' + d.id}>
      <div className="playerTop">
        <b>{pad(d.id)}</b>
        <div className="names">
          <h2 title={d.title}>{d.title}</h2>
          <span>{d.artist}</span>
        </div>
        {d.master && d.online && <strong>Master</strong>}
      </div>
      {!d.online ? (
        <div className="noSignal">
          <Unplug /> Signal perdu
        </div>
      ) : (
        <>
          <div className="playerReadout">
            <div>
              <small>Restant</small>
              <b>
                <Remaining deck={d} />
              </b>
            </div>
            <div>
              <small>BPM</small>
              <b>{d.bpm.toFixed(1)}</b>
            </div>
          </div>
          <div className="wave">
            <Wave deck={d} palette={palette} zoom={zoom} />
          </div>
          <div className="overview">
            <Overview deck={d} palette={palette} />
          </div>
          <div className="playerStatus">
            <span>
              {d.playing ? <Play fill="currentColor" /> : <Pause fill="currentColor" />}
              {d.playing ? 'Lecture' : d.position >= d.duration ? 'Terminé' : 'Pause'}
            </span>
            <Air deck={d} />
          </div>
        </>
      )}
    </article>
  );
}

function Fader({ deck, change }: { deck: Deck; change?: SetFader }) {
  const value = deck.fader;
  // Keep the latest gesture visible while the server echoes preceding positions.
  // Never resend an input on reconnect or keep an unconfirmed value indefinitely.
  const [pending, setPending] = useState<number | null>(null);
  useEffect(() => {
    if (pending == null) return;
    if (pending === value) {
      setPending(null);
      return;
    }
    const timer = window.setTimeout(() => setPending(null), 900);
    return () => window.clearTimeout(timer);
  }, [value, pending]);
  if (!deck.online || value == null)
    return (
      <div className="noTravel">
        {!deck.online ? (
          'Hors ligne'
        ) : change ? (
          <button
            onClick={() => change(deck.id, 0)}
            title="Initialiser le fader fermé"
            aria-label={'Initialiser le fader ' + deck.id + ' fermé'}
          >
            <ArrowDownToLine />
            <span>Initialiser</span>
          </button>
        ) : (
          'Sans retour'
        )}
      </div>
    );
  const label = 'Fader de voie ' + deck.id;
  const position = change ? (pending ?? value) : value;
  return (
    <div
      className="travel"
      {...(!change
        ? {
            role: 'meter',
            'aria-label': label,
            'aria-valuemin': 0,
            'aria-valuemax': 127,
            'aria-valuenow': value,
          }
        : {})}
    >
      <div className="lift" style={{ height: (position / 127) * 100 + '%' }}>
        <span />
      </div>
      {change && (
        <input
          type="range"
          min={0}
          max={127}
          aria-orientation="vertical"
          aria-label={label}
          value={position}
          onChange={(e) => {
            const next = e.currentTarget.valueAsNumber;
            setPending(next);
            change(deck.id, next);
          }}
        />
      )}
    </div>
  );
}

function sortedChannels({ decks, channels }: Feed) {
  return [...decks].sort((a, b) => (channels[a.id - 1] || 99) - (channels[b.id - 1] || 99));
}

export function hasReturn(d: Deck) {
  return d.online && (d.fader != null || d.onAir != null);
}

export function Console({
  feed,
  visible,
  change,
}: {
  feed: Feed;
  visible?: 'auto' | number[];
  change?: SetFader;
}) {
  const { source, channels } = feed;
  const az = source === 'XDJ-AZ';
  const shown = sortedChannels(feed).filter((d) =>
    visible === 'auto' ? hasReturn(d) : !visible || visible.includes(d.id)
  );
  return (
    <section className="console miniConsole" aria-label="Mixeur">
      <div className="consoleTitle">
        <h2>Mixeur</h2>
        <span>{source}</span>
      </div>
      {!shown.length ? (
        <div className="noSignal">Aucun retour</div>
      ) : (
        <div
          className={'bank' + (az ? ' azBank' : '')}
          style={{ gridTemplateColumns: 'repeat(' + shown.length + ', minmax(0,1fr))' }}
        >
          {shown.map((d) => {
            const route = channels[d.id - 1];
            return (
              <div key={d.id} className="channel" aria-label={'Voie de la platine ' + d.id}>
                <span>{az ? 'Platine' : route ? 'CH ' + route : 'Non liée'}</span>
                <b>{pad(d.id)}</b>
                <Air deck={d} />
                {!az && (
                  <Fader key={String(!!change && d.online && d.fader != null)} deck={d} change={change} />
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function Cabin({
  feed,
  zoom,
  change,
  toggle,
}: ZoomProps & { feed: Feed; change?: SetFader; toggle?: () => void }) {
  const master = feed.decks.find((d) => d.master && d.online);
  const az = feed.source === 'XDJ-AZ';
  return (
    <main className="cabin">
      <section className={'console lanes' + (az ? ' noFaders' : '')} aria-label="Mixeur">
        {sortedChannels(feed).map((d) => {
          const ch = feed.channels[d.id - 1];
          return (
            <div key={d.id} className="channel" aria-label={'Voie de la platine ' + d.id}>
              <Player deck={d} palette={feed.palette} zoom={zoom} />
              {!az && (
                <div className="stripFader">
                  <span>{ch ? 'CH ' + ch : 'Non liée'}</span>
                  <Fader key={String(!!change && d.online && d.fader != null)} deck={d} change={change} />
                </div>
              )}
            </div>
          );
        })}
      </section>
      <div className="deskClock">
        <span>{master ? 'Master ' + pad(master.id) : 'Sans master'}</span>
        <div aria-hidden="true">
          <BeatLights deck={master} active="now" />
        </div>
        {master && <strong>{master.bpm.toFixed(1)} BPM</strong>}
        {toggle ? (
          <button
            className="primary"
            onClick={toggle}
            title={
              change
                ? 'Rendre la main aux autres écrans'
                : 'Prendre la main sur la simulation pour déplacer les faders'
            }
          >
            <SlidersVertical />
            {change ? 'Passer en lecture seule' : 'Activer les faders'}
          </button>
        ) : (
          <span>{feed.source === 'Simulation' ? 'Lecture seule' : feed.source + ' · Lecture seule'}</span>
        )}
      </div>
    </main>
  );
}
