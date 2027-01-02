import type { DisplayDeck } from './playback.ts';
import { createRoot } from 'react-dom/client';
import { useEffect, useMemo, useState } from 'react';
import {
  Settings,
  Disc3,
  AudioLines,
  CircleStop,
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
import type { Command, Size, Snapshot } from '../src/protocol.ts';
import { Tablet, ReceptionDetails } from './Tablet.tsx';
import { useSession, viewer } from './connection.ts';
import { Workspace } from './Workspace.tsx';
import { Mixer, useMixer } from './Mixer.tsx';
import { createZoom, Overview, Wave, type Palette } from './Wave.tsx';
import './style.css';
import { Cabin, BeatLights, Air, pad, type Feed, type SetFader } from './Cabin.tsx';
import { Personal } from './Personal.tsx';
import './settings.css';

type Send = (command: Command) => void;

const sizes: [Size, string][] = [
  [0.25, '¼'],
  [1, '1'],
  [4, '4'],
  ['unknown', '?'],
];
const pages = [
  ['mix', 'Mix', AudioLines],
  ['cabine', 'Cabine', Disc3],
  ['ecran', 'Mon écran', LayoutPanelTop],
  ['configuration', 'Configuration', Settings],
] as const;
function route() {
  const name = location.hash.slice(1);
  if (name === 'diagnostic' || name === 'vue') return 'configuration';
  return pages.find(([id]) => id === name)?.[0] ?? 'mix';
}

function Strip({
  deck: d,
  zoom,
  palette,
  send,
  operator,
}: {
  deck: DisplayDeck;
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

            onExit={canPlay ? () => send({ type: 'exit', deck: id }) : undefined}
          />
        ) : (
          <div className="noSignal">
            <Unplug /> Signal perdu · Reconnexion dans Configuration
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
          <Air deck={d} />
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

function Simulation({ state, send, operator }: { state: Snapshot; send: Send; operator: boolean }) {
  return (
    <section className="page">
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
  const { snapshot, send, operator, error, warn, ready, reception, failed, retry } = useSession();
  const [page, navigate] = useState(route);
  const [section, setSection] = useState(!viewer && location.hash === '#diagnostic' ? 'sources' : 'mix');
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
      if (viewer && location.hash.startsWith('#join=')) return location.reload();
      setStage(false);
      if (!viewer && location.hash === '#diagnostic') setSection('sources');
      if (location.hash === '#vue') setSection('mix');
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
      <div className="noSignal reconnect">
        <Radio />
        {viewer
          ? 'Connexion à la régie… Si l’écran reste ici, scanne le code actuel dans Configuration → Tablette sur le PC.'
          : 'Connexion à la régie locale…'}
        {failed && <button onClick={retry}>Réessayer</button>}
      </div>
    );
  const { state, timing } = snapshot;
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
  const simulated = !viewer && ready && !state.mixer && !mixer.source;
  const change: SetFader | undefined =
    simulated && operator ? (deck, value) => send({ type: 'fader', deck, value }) : undefined;
  const feed: Feed = {
    decks: state.decks.map((d) => ({
      ...(ready ? mixer.display(d) : { ...d, online: false, playing: false, onAir: null, fader: null }),
      timing,
    })),
    palette,
    source:
      state.mixer?.model ??
      (mixer.source
        ? mixer.connected
          ? 'DJM-' + mixer.model + ' · MIDI'
          : 'MIDI indisponible'
        : 'Simulation'),
    channels: state.decks.map((d) =>
      state.mixer ? state.mixer.channels[d.id - 1] : mixer.source ? mixer.routing[d.id] : d.id
    ),
  };
  const decks = layout.order
    .filter((id) => !layout.hidden.includes(id))
    .map((id) => feed.decks.find((d) => d.id === id)!);
  const master = feed.decks.find((d) => d.master && d.online);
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
      </header>
      {!ready ? (
        <div className="alert reconnect" role="alert">
          <span>
            {failed
              ? 'Connexion perdue. Reconnexion automatique en cours…'
              : 'Synchronisation avec la régie…'}
            {viewer && failed && ' Si le partage a redémarré, scanne le nouveau QR code.'}
          </span>
          {failed && <button onClick={retry}>Réessayer</button>}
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
          <div className={(above ? 'decks above' : 'decks') + (viewer ? ' observer' : '')}>
            {decks.map((deck) => (
              <Strip
                key={deck.id + '-' + state.session + '-' + layout.revision}
                {...{ deck, zoom, palette, send, operator: operator && !stage }}
              />
            ))}
          </div>
        </main>
      )}
      {page === 'cabine' && (
        <Cabin
          {...{ feed, zoom, change }}
          toggle={
            simulated && (!state.operator || operator)
              ? () => send({ type: operator ? 'release' : 'claim' })
              : undefined
          }
        />
      )}
      <Personal
        active={page === 'ecran'}
        {...{ feed, zoom, operator, change }}
        board={state.board}
        save={(board) => send({ type: 'board', board })}
      />
      <div hidden={page !== 'configuration'} className={viewer ? 'settings viewerSettings' : 'settings'}>
        {!viewer && (
          <aside>
            <h1>Configuration</h1>
            {Object.entries({
              mix: 'Affichage du Mix',
              sources: 'Mixeur et entrées',
              simulation: 'Simulation',
              tablet: 'Tablette',
            }).map(([id, title]) => (
              <button key={id} aria-pressed={section === id} onClick={() => setSection(id)}>
                {title}
              </button>
            ))}
            <div className="access">
              <strong>Commandes de simulation</strong>
              <p>
                {operator
                  ? 'Tu peux piloter les lecteurs et publier tes dispositions.'
                  : state.operator
                    ? 'Un autre écran a les commandes.'
                    : 'Les commandes sont disponibles.'}
              </p>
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

              <small>
                {state.clients} {state.clients > 1 ? 'écrans connectés' : 'écran connecté'}
              </small>
            </div>
          </aside>
        )}
        <div hidden={section !== 'mix'}>
          <section className="page preferences">
            <h2>Sur cet écran</h2>
            <div className="actions">
              <label>Couleurs des ondes {colors}</label>
              <label>Position des infos {position}</label>
            </div>
            <p>
              {palette === '3band'
                ? 'Graves en bleu, médiums en ambre, aigus en blanc.'
                : palette === 'contrast'
                  ? 'Graves en rouge, médiums en jaune, aigus en bleu.'
                  : 'Rouge pour les basses, vert pour les médiums et bleu pour les aigus.'}
            </p>
            {page === 'configuration' && section === 'mix' && (
              <div className="overview">
                <Overview deck={decks[0]} palette={palette} />
              </div>
            )}
          </section>
          {!viewer && (
            <Workspace {...{ state, operator }} save={(layout) => send({ type: 'layout', layout })} />
          )}
          {viewer && <ReceptionDetails reception={reception} ready={ready} />}
          {viewer ? (
            <section className="page keys">
              <h2>Gestes</h2>
              <p>
                Écarte ou rapproche deux doigts sur une onde pour régler le zoom des pistes. Un double toucher
                rétablit le zoom par défaut. Personnalise Mon écran pour garder ta disposition sur cette
                tablette.
              </p>
            </section>
          ) : (
            <section className="page keys">
              <h2>Raccourcis du Mix</h2>
              <p>
                Molette ou + et − sur une onde pour zoomer sur toutes les pistes. Double-clic ou 0 pour
                rétablir le zoom initial.
              </p>
              <p>S masque les commandes et agrandit les numéros des platines. Échap revient au Mix.</p>
            </section>
          )}
        </div>
        {!viewer && page === 'configuration' && section === 'tablet' && <Tablet />}
        {!viewer && section === 'sources' && (
          <section className="page">
            <Mixer link={state.mixer} {...{ mixer, decks: state.decks, operator, send }} />
          </section>
        )}
        {!viewer && section === 'simulation' && <Simulation {...{ state, send, operator }} />}
      </div>
      <footer>
        {page === 'mix' && (
          <div className="clock">
            {master ? (
              <>
                Master {pad(master.id)}
                <span className="beatmeter" aria-hidden="true">
                  <BeatLights deck={master} active="lit" />
                </span>
                {master.bpm.toFixed(1)} BPM
              </>
            ) : (
              'Master indisponible'
            )}
          </div>
        )}
        <span className="sourceLabel">
          <i className={ready ? '' : 'red'} />
          {ready ? (viewer ? mode + ' · Lecture seule' : mode) : 'Déconnecté'}
        </span>
        {page === 'configuration' && <span className="event">{state.event}</span>}
        {stage && <span>Échap</span>}
      </footer>
    </>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
