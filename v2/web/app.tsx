import { createRoot } from 'react-dom/client';
import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AudioLines,
  CircleStop,
  Monitor,
  LayoutPanelTop,
  Pause,
  Play,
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
import { Mixer, useMixer } from './Mixer.tsx';
import { createZoom, Overview, Wave, type Palette } from './Wave.tsx';
import './style.css';

type Send = (command: Command) => void;
const pad = (n: number) => String(Math.floor(n)).padStart(2, '0');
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
  palette,
  send,
  operator,
}: {
  deck: Deck;
  received: number;
  zoom: ReturnType<typeof createZoom>;
  palette: Palette;
  send: Send;
  operator: boolean;
}) {
  const { id, loop } = d;
  const canPlay = operator && d.online;
  return (
    <article
      aria-label={'Platine ' + id}
      data-on-air={d.onAir}
      className={(!d.online ? 'lost ' : loop ? 'looping ' : '') + 'strip'}
    >
      <div className="wave">
        {d.online ? (
          <Wave
            palette={palette}
            deck={d}
            zoom={zoom}
            received={received}
            onExit={canPlay ? () => send({ type: 'exit', deck: id }) : undefined}
          />
        ) : (
          <div className="noSignal">
            <Unplug /> Signal perdu · Reconnexion dans Diagnostic
          </div>
        )}
        {d.online && d.fader != null && (
          <div
            className="fader"
            role="meter"
            aria-label={'Fader de voie ' + id}
            aria-valuemin={0}
            aria-valuemax={127}
            aria-valuenow={d.fader}
          >
            <span style={{ height: (d.fader / 127) * 100 + '%' }} />
          </div>
        )}
      </div>
      <div className="identity">
        <div className="track">
          <b className="number">{pad(id)}</b>
          <div className="names">
            <h2 title={d.title}>{d.title}</h2>
            <span>{d.artist}</span>
          </div>
          <div className="tempo">
            {d.online ? (
              <>
                <strong>{d.bpm.toFixed(1)}</strong>
                <small>BPM</small>
                {d.master && <b className="master">Master</b>}
              </>
            ) : (
              <small>Hors ligne</small>
            )}
          </div>
        </div>
        <div className="signal">
          <strong
            className={'air ' + (d.onAir == null ? 'unreported' : d.onAir ? 'live' : 'off')}
            role="status"
          >
            {d.onAir == null ? 'AIR ?' : d.onAir ? 'ON AIR' : 'OFF AIR'}
          </strong>
        </div>
        <div className="overview">
          {d.online && (
            <Overview
              palette={palette}
              deck={d}
              onSeek={canPlay ? (position) => send({ type: 'seek', deck: id, position }) : undefined}
            />
          )}
        </div>
        <div className="controls">
          <button
            className={'transport' + (d.playing ? ' playing' : '')}
            aria-label={(d.playing ? 'Pause ' : 'Lecture ') + id}
            disabled={!canPlay}
            onClick={() => send({ type: d.playing ? 'pause' : 'play', deck: id })}
          >
            {d.playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
          </button>
          <div className="group">
            {d.cues.map((_, index) => (
              <button
                key={index}
                disabled={!canPlay}
                title={'Cue ' + String.fromCharCode(index + 65)}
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
    </article>
  );
}

function Diagnostic({
  state,
  send,
  operator,
  mixer,
}: {
  state: Snapshot;
  send: Send;
  operator: boolean;
  mixer: ReturnType<typeof useMixer>;
}) {
  return (
    <section className="page">
      <h1>Diagnostic</h1>
      <p>
        Session {state.session.slice(0, 8)} · Trame {state.seq} · {state.clients} écran(s) · WebSocket local
      </p>
      <Mixer link={state.mixer} {...{ mixer, decks: state.decks, operator, send }} />
      <h2>Lecteurs simulés</h2>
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

function preference(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function App() {
  const { snapshot, send, operator, error, warn, ready } = useSession();
  const [page, navigate] = useState(route);
  const [stage, setStage] = useState(false);
  const mixer = useMixer(snapshot?.state.mixer);
  const baseZoom = snapshot?.state.layout.zoom ?? 8;
  const zoom = useMemo(
    () => createZoom(baseZoom),
    [baseZoom, snapshot?.state.session, snapshot?.state.layout.revision]
  );
  const [palette, setPalette] = useState<Palette>(() => {
    const saved = preference('mix.palette');
    return saved === 'contrast' || saved === 'rgb' ? saved : '3band';
  });
  const [above, setAbove] = useState(() => preference('mix.position') !== 'below');
  useEffect(() => {
    try {
      localStorage.setItem('mix.palette', palette);
      localStorage.setItem('mix.position', above ? 'above' : 'below');
    } catch {
      /* Storage is optional for a live display. */
    }
  }, [palette, above]);
  useEffect(() => {
    const onHash = () => {
      setStage(false);
      navigate(route());
    };
    const shortcut = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setStage(false);
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.isComposing || route() !== 'mix') return;
      if (
        e.target instanceof HTMLElement &&
        (e.target.isContentEditable || e.target.matches('input:not([type=range]), textarea, select'))
      )
        return;
      if (e.key.toLowerCase() === 's') setStage((active) => !active);
    };
    window.addEventListener('keydown', shortcut);
    window.addEventListener('hashchange', onHash);
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('keydown', shortcut);
    };
  }, []);

  if (!snapshot)
    return (
      <div className="noSignal">
        <Radio />
        Connexion à la régie locale…
      </div>
    );
  const { state, received } = snapshot;
  const { layout } = state;
  const mode = state.mixer ? 'Sim + LINK' : mixer.source ? 'Sim + MIDI' : 'Simulation';
  const colors = (
    <select
      aria-label="Couleurs des ondes"
      value={palette}
      onChange={(event) => setPalette(event.target.value as Palette)}
    >
      <option value="3band">3Band</option>
      <option value="rgb">RGB</option>
      <option value="contrast">Contraste</option>
    </select>
  );
  const position = (
    <select
      aria-label="Position des infos"
      value={above ? 'above' : 'below'}
      onChange={(event) => setAbove(event.target.value === 'above')}
    >
      <option value="above">Infos en haut</option>
      <option value="below">Infos en bas</option>
    </select>
  );
  const decks = layout.order
    .filter((id) => !layout.hidden.includes(id))
    .map((id) => {
      const d = state.decks.find((d) => d.id === id)!;
      return ready ? mixer.display(d) : { ...d, onAir: null, fader: null };
    });
  const master = state.decks.find((d) => d.master);
  return (
    <>
      <header hidden={stage}>
        <div className="brand">
          <svg viewBox="0 0 34 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
            <path d="M7 3H2v18h5M27 3h5v18h-5M9 8v8m5-15v22m5-18v14m5-11v8" />
          </svg>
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
        {page === 'mix' && (
          <div className="shortcuts">
            {colors}
            {position}
            <span>Molette · Zoom</span>
            <span>S · Scène</span>
          </div>
        )}
        <div className="session">
          <span className="mode">
            <i />
            {mode}
          </span>
          <span title="Écrans connectés">
            <Monitor />
            {state.clients}
          </span>
          <button
            className={operator ? '' : 'primary'}
            title={
              operator
                ? 'Libérer les commandes pour un autre écran et continuer à suivre la simulation.'
                : state.operator
                  ? 'Un autre écran pilote la simulation. Les commandes sont en lecture seule.'
                  : 'Activer les commandes de simulation sur cet écran. Les autres écrans restent en lecture seule.'
            }
            disabled={!ready || (!!state.operator && !operator)}
            onClick={() => send({ type: operator ? 'release' : 'claim' })}
          >
            {operator ? <CircleStop /> : <SlidersHorizontal />}
            {operator
              ? 'Passer en lecture seule'
              : state.operator
                ? 'Lecture seule'
                : 'Piloter la simulation'}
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
          <div className={above ? 'decks above' : 'decks'}>
            {decks.map((deck) => (
              <Strip
                key={deck.id + '-' + state.session + '-' + layout.revision}
                {...{ deck, received, zoom, palette, send, operator: operator && !stage }}
              />
            ))}
          </div>
        </main>
      )}
      <div hidden={page !== 'vue'}>
        <section className="page preferences">
          <h2>Affichage local</h2>
          <div className="actions">
            {colors}
            {position}
          </div>
          <p>
            {palette === '3band'
              ? 'Graves en bleu, médiums en ambre, aigus en blanc.'
              : palette === 'contrast'
                ? 'Graves en rouge, médiums en jaune, aigus en bleu.'
                : 'Rouge pour les basses, vert pour les médiums et bleu pour les aigus. Les couleurs se mélangent selon le signal.'}{' '}
            La molette sur une onde zoome toutes les pistes de cet écran. Double-clique pour rétablir leur
            zoom initial. La touche S ouvre la vue Scène.
          </p>
        </section>
        <Workspace {...{ state, operator }} save={(layout) => send({ type: 'layout', layout })} />
      </div>
      {page === 'diagnostic' && <Diagnostic {...{ state, operator, send, mixer }} />}
      <footer>
        {page === 'mix' && (
          <div className="clock">
            {master ? (
              <>
                Master {pad(master.id)}
                <span className="beatmeter" aria-hidden="true">
                  {[0, 1, 2, 3].map((beat) => (
                    <b
                      key={beat}
                      className={
                        master.playing && Math.floor((master.position * master.bpm) / 60000) % 4 === beat
                          ? 'lit'
                          : ''
                      }
                    />
                  ))}
                </span>
                {master.bpm.toFixed(1)} BPM
              </>
            ) : (
              'Master indisponible'
            )}
          </div>
        )}
        <span className="server">
          <i className={ready ? '' : 'red'} />
          {ready ? 'Serveur local' : 'Déconnecté'}
        </span>
        <span className="event">{state.event}</span>
        <span className="physical">Sorties physiques désactivées</span>
        {stage && <span className="stageKey">{mode} · Échap</span>}
      </footer>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
