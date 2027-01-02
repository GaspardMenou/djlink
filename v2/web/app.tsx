import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import {
  Activity,
  Maximize,
  Minimize,
  AudioLines,
  CircleStop,
  Monitor,
  LayoutPanelTop,
  Minus,
  Pause,
  Play,
  Plus,
  Radio,
  Repeat2,
  RotateCcw,
  SlidersHorizontal,
  Unplug,
  X,
} from 'lucide-react';
import type { Command, Deck, Size, Snapshot } from '../src/protocol.ts';
import { useSession } from './connection.ts';
import { Workspace } from './Workspace.tsx';
import { Wave } from './Wave.tsx';
import '@fontsource/barlow-condensed/latin-700-italic.css';
import './style.css';

type Send = (command: Command) => void;
const pad = (n: number) => String(Math.floor(n)).padStart(2, '0');
const time = (ms: number) =>
  pad(ms / 60000) + ':' + pad((ms / 1000) % 60) + '.' + String(Math.floor(ms % 1000)).padStart(3, '0');
const sizes: [Size, string][] = [
  [0.25, '¼'],
  [1, '1'],
  [4, '4'],
  ['unknown', '?'],
];
const pages = [
  ['mix', 'Mix', AudioLines],
  ['vue', 'Disposition', LayoutPanelTop],
  ['diagnostic', 'Diagnostic', Activity],
] as const;
const route = () => pages.find(([name]) => name === location.hash.slice(1))?.[0] ?? 'mix';

function Strip({
  deck: d,
  received,
  zoom,
  send,
  operator,
}: {
  deck: Deck;
  received: number;
  zoom: number;
  send: Send;
  operator: boolean;
}) {
  const { id, loop } = d;
  const canPlay = operator && d.online;
  return (
    <article
      aria-label={'Platine ' + id}
      className={(!d.online ? 'lost ' : loop ? 'looping ' : '') + 'strip'}
    >
      <div className="identity">
        <div className="track">
          <b className="number">{pad(id)}</b>
          <div>
            <h2 title={d.title}>{d.title}</h2>
            <span>{d.artist}</span>
          </div>
          {d.master && <b className="master">MASTER</b>}
        </div>
        <div className="transport">
          <button
            className={d.playing ? 'playing' : ''}
            aria-label={(d.playing ? 'Pause ' : 'Lecture ') + id}
            disabled={!canPlay}
            onClick={() => send({ type: d.playing ? 'pause' : 'play', deck: id })}
          >
            {d.playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
          </button>
          <strong>
            {d.online ? d.bpm.toFixed(1) : '—'} <small>BPM</small>
          </strong>
          <time>{d.online ? time(d.position) : 'Hors ligne'}</time>
        </div>
        <div className="controls">
          <div className="group">
            {d.cues.map((pos, index) => (
              <button
                key={index}
                disabled={!canPlay}
                title={'Cue ' + String.fromCharCode(index + 65) + ' · ' + time(pos)}
                onClick={() => send({ type: 'cue', deck: id, index })}
              >
                {String.fromCharCode(index + 65)}
              </button>
            ))}
          </div>
          <div className="group loops">
            <Repeat2 size={15} />
            {sizes.map(([size, name]) => (
              <button
                key={name}
                disabled={!canPlay || !d.playing}
                title={name === '?' ? 'Boucle sans bornes connues' : name + ' temps'}
                aria-pressed={loop?.size === size}
                onClick={() => send({ type: 'loop', deck: id, size })}
              >
                {name}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="wave">
        {d.online ? (
          <Wave
            deck={d}
            zoom={zoom}
            received={received}
            onSeek={canPlay ? (position) => send({ type: 'seek', deck: id, position }) : undefined}
          />
        ) : (
          <div className="noSignal">
            <Unplug /> Signal perdu · Reconnexion dans Diagnostic
          </div>
        )}
        {loop && (
          <div className="loopTag">
            <Repeat2 />
            {loop.size === 'unknown' ? 'Boucle active' : (loop.size === 0.25 ? '¼' : loop.size) + ' temps'}
          </div>
        )}
        {loop && (
          <div className="exitLoop">
            <button disabled={!canPlay} onClick={() => send({ type: 'exit', deck: id })}>
              Sortir
            </button>
          </div>
        )}
      </div>
    </article>
  );
}

function Diagnostic({ state, send, operator }: { state: Snapshot; send: Send; operator: boolean }) {
  return (
    <section className="page">
      <h1>Diagnostic</h1>
      <p>
        Session {state.session.slice(0, 8)} · Trame {state.seq} · {state.clients} écran(s) · WebSocket local
      </p>
      {state.decks.map((d) => (
        <div key={d.id} className="line">
          <b>{pad(d.id)}</b>
          <strong>{d.title}</strong>
          <span>{!d.online ? 'Hors ligne' : d.playing ? 'Lecture' : 'Pause'}</span>
          <button
            disabled={!operator || !d.online || d.master}
            onClick={() => send({ type: 'master', deck: d.id })}
          >
            {d.master ? 'Master' : 'Définir master'}
          </button>
          <button disabled={!operator} onClick={() => send({ type: 'toggleOnline', deck: d.id })}>
            {d.online ? 'Déconnecter' : 'Reconnecter'}
          </button>
        </div>
      ))}
      <p>La perte d’une platine efface sa boucle et son rôle de master. La reconnexion la laisse en pause.</p>
      <button disabled={!operator} onClick={() => send({ type: 'reset' })}>
        <RotateCcw />
        Réinitialiser la simulation
      </button>
    </section>
  );
}

function App() {
  const { snapshot, send, operator, error, warn, ready } = useSession();
  const [page, navigate] = useState(route);
  const [stage, setStage] = useState(false);
  const [zoom, setZoom] = useState<number>();
  useEffect(() => {
    const onHash = () => {
      setStage(false);
      navigate(route());
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setStage(false);
    };
    window.addEventListener('keydown', escape);
    window.addEventListener('hashchange', onHash);
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('keydown', escape);
    };
  }, []);
  useEffect(() => setZoom(undefined), [snapshot?.state.layout.revision, snapshot?.state.session]);
  if (!snapshot)
    return (
      <div className="noSignal">
        <Radio />
        Connexion à la régie locale…
      </div>
    );
  const { state, received } = snapshot;
  const { layout } = state,
    span = zoom ?? layout.zoom;
  const decks = layout.order
    .filter((id) => !layout.hidden.includes(id))
    .map((id) => state.decks.find((d) => d.id === id)!);
  const master = state.decks.find((d) => d.master);
  return (
    <>
      <header hidden={stage}>
        <div className="brand">
          <AudioLines strokeWidth={2.8} />
          DJ Link <small>V2</small>
        </div>
        <nav>
          {pages.map(([name, label, Icon]) => (
            <a href={'#' + name} key={name} aria-current={page === name ? 'page' : undefined}>
              <Icon />
              {label}
            </a>
          ))}
        </nav>
        <div className="session">
          <span className="mode">
            <i />
            Simulation
          </span>
          <span title="Écrans connectés">
            <Monitor />
            {state.clients}
          </span>
          <button
            className={operator ? '' : 'primary'}
            disabled={!ready || (!!state.operator && !operator)}
            onClick={() => send({ type: operator ? 'release' : 'claim' })}
          >
            {operator ? <CircleStop /> : <SlidersHorizontal />}
            {operator ? 'Libérer la main' : state.operator ? 'Lecture seule' : 'Prendre la main'}
          </button>
        </div>
      </header>
      {!ready ? (
        <div className="alert" role="alert">
          Connexion perdue · Dernier état reçu · Reconnexion en cours…
        </div>
      ) : (
        error && (
          <div className="alert" role="alert">
            {error}
            <button onClick={() => warn('')}>
              <X />
            </button>
          </div>
        )
      )}
      {page === 'mix' && (
        <main className={stage ? 'stage' : ''}>
          <div className="bar">
            <div>
              {stage && (
                <span className="stageMark">
                  DJ LINK <em>SIM</em>
                </span>
              )}
              <b className="masterLabel">Master</b>{' '}
              {master ? 'D' + master.id + '　' + master.bpm.toFixed(1) + ' BPM' : 'Indisponible'}
            </div>
            {stage && (
              <div className="beatmeter" aria-hidden="true">
                {[0, 1, 2, 3].map((beat) => (
                  <b
                    className={
                      master?.playing && Math.floor((master.position * master.bpm) / 60000) % 4 === beat
                        ? 'lit'
                        : ''
                    }
                    key={beat}
                  />
                ))}
              </div>
            )}
            <div className="bands">
              <span>Graves</span>
              <span>Médiums</span>
              <span>Aigus</span>
            </div>
            <div className="zoom">
              <button aria-label="Dézoomer" disabled={span >= 16} onClick={() => setZoom(span * 2)}>
                <Minus />
              </button>
              <span>{span} s</span>
              <button aria-label="Zoomer" disabled={span <= 2} onClick={() => setZoom(span / 2)}>
                <Plus />
              </button>
              <button className="stageButton" aria-pressed={stage} onClick={() => setStage(!stage)}>
                {stage ? <Minimize /> : <Maximize />}
                {stage ? 'Régie' : 'Scène'}
              </button>
            </div>
          </div>
          <div
            className="decks"
            style={{ gridTemplateRows: 'repeat(' + decks.length + ', minmax(142px, 1fr))' }}
          >
            {decks.map((deck) => (
              <Strip key={deck.id} {...{ deck, received, zoom: span, send, operator: operator && !stage }} />
            ))}
          </div>
        </main>
      )}
      <div hidden={page !== 'vue'}>
        <Workspace {...{ state, operator }} save={(layout) => send({ type: 'layout', layout })} />
      </div>
      {page === 'diagnostic' && <Diagnostic {...{ state, operator, send }} />}
      <footer hidden={stage}>
        <span>
          <i className={ready ? '' : 'red'} />
          {ready ? 'Serveur local' : 'Déconnecté'}
        </span>
        <span>{state.event}</span>
        <span>Sorties physiques désactivées</span>
      </footer>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
