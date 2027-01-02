import { useEffect, useRef, useState, type PointerEvent, type KeyboardEvent } from 'react';
import {
  Upload,
  Download,
  AudioLines,
  Disc3,
  GripVertical,
  MoveDiagonal2,
  Radio,
  Settings2,
  Timer,
  SlidersVertical,
  Activity,
  Music2,
  X,
  Undo2,
  Lock,
  Server,
  Monitor,
  RotateCcw,
} from 'lucide-react';
import {
  arrange,
  columns,
  rows,
  limit,
  initialBoard,
  modules,
  parseBoard,
  resolveDecks,
  type Source,
  singleton,
  vacant,
  type Kind,
  type Board,
  type Tile,
} from '../src/board.ts';
import { Air, hasReturn, Console, Player, pad, Remaining, type Feed, type SetFader } from './Cabin.tsx';
import { Wave, Overview, type createZoom } from './Wave.tsx';
import { viewer } from './connection.ts';
import './personal.css';

type Live = { change?: SetFader; feed: Feed; zoom: ReturnType<typeof createZoom> };
const icons = {
  wave: AudioLines,
  player: Disc3,
  mixer: SlidersVertical,
  air: Radio,
  master: Activity,
  time: Timer,
  track: Music2,
};
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
const localKey = 'personal.screen.v1';
function loadLocal() {
  try {
    const copy = localStorage.getItem(localKey);
    return copy ? parseBoard(JSON.parse(copy), true) : null;
  } catch {
    return null;
  }
}

const sourceLabels: Record<Source, string> = {
  pair12: 'Auto · 1–2',
  pair34: 'Auto · 3–4',
  air1: 'ON AIR · principale',
  air2: 'ON AIR · seconde',
  allAir: 'Toutes les ON AIR',
  master: 'Tempo master',
};
function SourceSelect({ tile, update, label }: { tile: Tile; update: (tile: Tile) => void; label: string }) {
  return (
    <select
      aria-label={label}
      value={tile.source ?? tile.deck}
      onChange={(e) => {
        const value = e.target.value;
        update(
          Number(value)
            ? { ...tile, deck: Number(value), source: undefined }
            : { ...tile, source: value as Source }
        );
      }}
    >
      <optgroup label="Suivi automatique">
        {Object.entries(sourceLabels).map(
          ([id, name]) =>
            (id !== 'allAir' || tile.kind === 'air' || tile.kind === 'time') && (
              <option key={id} value={id}>
                {name}
              </option>
            )
        )}
      </optgroup>
      <optgroup label="Platine fixe">
        {[1, 2, 3, 4].map((id) => (
          <option key={id} value={id}>
            {pad(id)}
          </option>
        ))}
      </optgroup>
    </select>
  );
}

function Content({ tile, feed, zoom, change }: Live & { tile: Tile }) {
  const { kind, deck } = tile;
  if (kind === 'mixer') return <Console feed={feed} visible={tile.visible} change={change} />;
  const matches = resolveDecks(tile, feed.decks);
  const d = matches[0];
  if (!d?.online) {
    const unknown = feed.decks.some((d) => !d.online || d.onAir === null);
    const message =
      kind === 'master' || tile.source === 'master'
        ? 'Sans master'
        : !tile.source
          ? 'Platine ' + pad(deck) + ' hors ligne'
          : tile.source === 'pair12' || tile.source === 'pair34'
            ? sourceLabels[tile.source] + ' hors ligne'
            : unknown
              ? 'Diffusion inconnue'
              : tile.source === 'air2'
                ? 'Pas de seconde piste'
                : 'Aucune piste ON AIR';
    return <div className="noSignal">{message}</div>;
  }
  if (tile.source === 'allAir') {
    return (
      <div className="simultaneous" data-count={matches.length}>
        {matches.map((item) => (
          <div key={item.id} className="reading">
            <span>Platine {pad(item.id)}</span>
            {kind === 'time' ? (
              <b>
                <Remaining deck={item} />
              </b>
            ) : (
              <Air deck={item} />
            )}
          </div>
        ))}
      </div>
    );
  }
  if (kind === 'player') return <Player deck={d} palette={feed.palette} zoom={zoom} />;
  if (kind === 'wave')
    return (
      <>
        <div className="waveTitle">
          <b>{pad(d.id)}</b>
          <h2>{d.title}</h2>
          <span>{d.bpm.toFixed(1)} BPM</span>
          <Air deck={d} />
        </div>
        <div className="wave">
          <Wave deck={d} palette={feed.palette} zoom={zoom} />
        </div>
      </>
    );
  if (kind === 'track')
    return (
      <div className="song">
        <strong>
          {pad(d.id)} · {d.title}
        </strong>
        <span>{d.artist}</span>
        <div className="overview">
          <Overview deck={d} palette={feed.palette} />
        </div>
      </div>
    );
  return (
    <div className="reading">
      <span>
        {kind === 'master' ? 'Master' : 'Platine'} {pad(d.id)}
        {kind === 'time' ? ' · Restant' : ''}
      </span>
      {kind === 'air' ? (
        <Air deck={d} />
      ) : (
        <b>
          {kind === 'time' ? <Remaining deck={d} /> : d.bpm.toFixed(1)}
          {kind === 'master' && <small> BPM</small>}
        </b>
      )}
    </div>
  );
}

function ModuleSettings({
  tile,
  feed,
  update,
  remove,
  close,
}: {
  tile: Tile;
  feed: Feed;
  update: (tile: Tile) => void;
  remove: () => void;
  close: () => void;
}) {
  const { kind, x, y, w, h, visible } = tile;
  const spec = modules[kind];
  const choices = Array.isArray(visible) ? visible : feed.decks.map((d) => d.id);
  return (
    <div className="moduleOptions">
      <strong>{spec.label}</strong>
      <label>
        Largeur{' '}
        <select value={w} onChange={(e) => update({ ...tile, w: Number(e.target.value) })}>
          {Array.from({ length: columns - x - spec.minW + 1 }, (_, i) => (
            <option key={i}>{spec.minW + i}</option>
          ))}
        </select>
      </label>
      <label>
        Hauteur{' '}
        <select value={h} onChange={(e) => update({ ...tile, h: Number(e.target.value) })}>
          {Array.from({ length: rows - y - spec.minH + 1 }, (_, i) => (
            <option key={i}>{spec.minH + i}</option>
          ))}
        </select>
      </label>
      <button onClick={() => update({ ...tile, w: spec.minW, h: spec.minH })}>Compact</button>
      {kind === 'mixer' ? (
        <>
          <button
            aria-pressed={visible === 'auto'}
            title="Masquer les voies sans indication de diffusion ni position de fader"
            onClick={() => update({ ...tile, visible: visible === 'auto' ? undefined : 'auto' })}
          >
            Voies reçues
          </button>
          {feed.decks.map((d) => {
            const channel = feed.channels[d.id - 1];
            const selected = visible === 'auto' ? hasReturn(d) : choices.includes(d.id);
            return (
              <button
                key={d.id}
                aria-pressed={selected}
                disabled={visible === 'auto' || (selected && choices.length === 1)}
                title={'Platine ' + pad(d.id)}
                onClick={() =>
                  update({
                    ...tile,
                    visible: selected ? choices.filter((n) => n !== d.id) : [...choices, d.id],
                  })
                }
              >
                {channel && feed.source !== 'XDJ-AZ' ? 'CH ' + channel : 'P ' + pad(d.id)}
              </button>
            );
          })}
        </>
      ) : (
        kind !== 'master' && (
          <label>
            Source <SourceSelect tile={tile} label="Source du module" update={update} />
          </label>
        )
      )}
      {tile.source && tile.source !== 'master' && (
        <small className="sourceHint">
          {tile.source === 'pair12' || tile.source === 'pair34'
            ? 'ON AIR en priorité, puis la platine en lecture.'
            : tile.source === 'allAir'
              ? 'Toutes les platines en diffusion simultanée.'
              : 'En cas de fondu, le master passe en premier, puis le plus petit numéro.'}
        </small>
      )}
      <button className="removeTile" onClick={remove}>
        Retirer
      </button>
      <button className="primary" onClick={close}>
        Terminé
      </button>
    </div>
  );
}

type Drag = {
  action: 'add' | 'move' | 'resize';
  tile: Tile;
  startX: number;
  startY: number;
  pointer: number;
  base: Board;
  preview?: Tile[];
  moved: boolean;
};
type Props = Live & { active: boolean; board: Board; operator: boolean; save: (b: Board) => void };

export function Personal({ active, board = initialBoard, operator, save, ...live }: Props) {
  const [local, setLocal] = useState(loadLocal);
  const [draft, setDraft] = useState<Board | null>(null);
  const [selected, select] = useState<number | null>(null);
  const [history, setHistory] = useState<Board[]>([]);
  const [notice, setNotice] = useState('');
  const [drag, setDrag] = useState<Drag | null>(null);
  const [pending, setPending] = useState<Board | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const view = draft ?? local ?? board;
  const tiles = drag?.preview ?? view.tiles;
  const options = tiles.find((t) => t.id === selected);
  const stale = view.revision !== board.revision;
  const clear = () => {
    select(null);
    setDraft(null);
    setHistory([]);
    setDrag(null);
  };
  const follow = () => {
    try {
      localStorage.removeItem(localKey);
    } catch {
      setNotice('Suppression locale impossible.');
      return;
    }
    setLocal(null);
    clear();
    setNotice('Écran du serveur');
  };
  useEffect(() => {
    if (!pending || pending.revision === board.revision) return;
    if (
      board.revision === pending.revision + 1 &&
      JSON.stringify(board.tiles) === JSON.stringify(pending.tiles)
    )
      follow();
    setPending(null);
  }, [pending, board]);
  useEffect(() => {
    if (!active) setDrag(null);
  }, [active]);
  if (!active) return null;
  function edit(next: Tile[] | null) {
    if (selected && next && !next.some((t) => t.id === selected)) select(null);
    if (!next) return setNotice('Pas assez de place. Réduis ou retire un module.');
    if (!next.length) return setNotice('Conserve au moins un module.');
    setHistory((h) => [...h.slice(-29), view]);
    setDraft({ ...view, tiles: next });
    setPending(null);
    setNotice('');
  }
  function exportFile() {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify({ version: 1, board: view }, null, 2)], { type: 'application/json' })
    );
    link.download = 'djlink-ecran.json';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  async function importFile(file: File) {
    try {
      if (file.size > 16384) throw Error();
      const data = JSON.parse(await file.text());
      if (data.version !== 1) throw Error();
      edit(parseBoard(data.board, true).tiles);
      setNotice('Écran importé. Vérifie les modules avant d’enregistrer.');
    } catch {
      setNotice('Fichier d’écran invalide.');
    }
  }
  function keep() {
    try {
      localStorage.setItem(localKey, JSON.stringify(view));
      setLocal(view);
      clear();
      setNotice('Enregistré sur ce navigateur');
    } catch {
      setNotice('Stockage local indisponible.');
    }
  }
  function newTile(kind: Kind): Tile {
    let id = 1;
    while (view.tiles.some((t) => t.id === id)) id++;
    const deck =
      live.feed.decks.find((d) => !view.tiles.some((t) => t.kind === kind && t.deck === d.id))?.id ?? 1;
    const { w, h } = modules[kind];
    const source = kind === 'time' ? 'air1' : kind === 'air' ? 'allAir' : undefined;
    return { id, kind, deck, source, x: 0, y: 0, w, h };
  }
  function add(kind: Kind) {
    const tile = vacant(view.tiles, newTile(kind));
    edit(tile ? [...view.tiles, tile] : null);
    if (tile)
      requestAnimationFrame(() =>
        grid.current?.lastElementChild?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      );
  }
  function start(e: PointerEvent<HTMLButtonElement>, tile: Tile, action: Drag['action']) {
    if (!grid.current || e.button !== 0 || !e.isPrimary || drag) return;
    const rect = grid.current.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({
      tile,
      action,
      startX: e.clientX - rect.left,
      startY: e.clientY - rect.top,
      pointer: e.pointerId,
      base: view,
      moved: false,
    });
  }
  function adjust(tile: Tile, resize: boolean, dx: number, dy: number) {
    const spec = modules[tile.kind];
    return resize
      ? {
          ...tile,
          w: clamp(tile.w + dx, spec.minW, columns - tile.x),
          h: clamp(tile.h + dy, spec.minH, rows - tile.y),
        }
      : { ...tile, x: clamp(tile.x + dx, 0, columns - tile.w), y: clamp(tile.y + dy, 0, rows - tile.h) };
  }
  function move(e: PointerEvent) {
    if (!grid.current || !drag || e.pointerId !== drag.pointer) return;
    const { tile, action, startX, startY } = drag;
    const rect = grid.current.getBoundingClientRect();
    const dx = e.clientX - rect.left - startX,
      dy = e.clientY - rect.top - startY;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    const scroller = grid.current.parentElement!;
    const edge = scroller.getBoundingClientRect();
    scroller.scrollBy(
      e.clientX < edge.left + 25 ? -16 : e.clientX > edge.right - 25 ? 16 : 0,
      e.clientY < edge.top + 20 ? -14 : e.clientY > edge.bottom - 20 ? 14 : 0
    );
    const style = getComputedStyle(grid.current);
    const gap = parseFloat(style.gap);
    const unitX = (rect.width + gap) / columns,
      unitY = parseFloat(style.gridAutoRows) + gap;
    const insert = action === 'add';
    const outside =
      insert &&
      (e.clientY < rect.top || e.clientX < rect.left || e.clientX > rect.right || e.clientY > rect.bottom);
    const next = adjust(
      tile,
      action === 'resize',
      Math.round(insert ? (e.clientX - rect.left) / unitX - tile.w / 2 : dx / unitX),
      Math.round(insert ? (e.clientY - rect.top) / unitY - tile.h / 2 : dy / unitY)
    );
    setDrag({
      ...drag,
      moved: true,
      preview: outside ? undefined : (arrange(drag.base.tiles, next) ?? undefined),
    });
  }
  function finish(e: PointerEvent) {
    if (!drag || drag.pointer !== e.pointerId) return;
    if (drag.preview) edit(drag.preview);
    else if (!drag.moved && drag.action === 'add') add(drag.tile.kind);
    setDrag(null);
  }
  function keys(e: KeyboardEvent, tile: Tile, resize = false) {
    const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft');
    const dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp');
    if (!dx && !dy) return;
    e.preventDefault();
    edit(arrange(view.tiles, adjust(tile, resize, dx, dy)));
  }
  const editing = !!draft;
  return (
    <main
      className={'personal' + (editing ? ' editing' : '')}
      onPointerMove={move}
      onPointerUp={finish}
      onPointerCancel={() => setDrag(null)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          if (drag) setDrag(null);
          else select(null);
        }
      }}
    >
      <div className="boardTools">
        {editing ? (
          <>
            <button
              onClick={() => {
                clear();
                setNotice('');
              }}
            >
              <X />
              Annuler
            </button>
            <button
              title="Annuler la dernière modification"
              aria-label="Annuler la dernière modification"
              disabled={!history.length}
              onClick={() => {
                setDraft(history.at(-1)!);
                setHistory(history.slice(0, -1));
              }}
            >
              <Undo2 />
            </button>
            <button onClick={() => edit(initialBoard.tiles)}>
              <RotateCcw />
              Modèle initial
            </button>
            <button onClick={exportFile} aria-label="Exporter l’écran" title="Exporter l’écran sur le PC">
              <Download />
            </button>
            <label className="button" title="Importer un écran">
              <Upload />
              <input
                aria-label="Importer un écran"
                type="file"
                accept=".json"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void importFile(file);
                  e.target.value = '';
                }}
              />
            </label>
            <span role="status">
              {notice ||
                (stale
                  ? 'Le serveur a changé. Recharge ou garde une copie locale.'
                  : viewer
                    ? 'Les changements restent sur cette tablette.'
                    : !operator
                      ? 'Pour publier, prends la main dans Configuration.'
                      : 'Glisse les modules et ajuste leur taille par le coin.')}
            </span>
            <button onClick={keep} className="primary">
              <Monitor />
              Garder ici
            </button>
            {!viewer &&
              (stale ? (
                <button onClick={follow}>Recharger le serveur</button>
              ) : (
                <button
                  disabled={!operator}
                  onClick={() => {
                    setPending(view);
                    save(view);
                  }}
                >
                  <Server />
                  Publier
                </button>
              ))}
          </>
        ) : (
          <>
            <span role="status">
              <Lock />
              {notice || (local ? 'Écran local' : 'Écran du serveur')}
            </span>
            {local && <button onClick={follow}>Suivre le serveur</button>}
            <button
              className="primary"
              onClick={() => {
                setDraft({ ...view, revision: board.revision });
                setNotice('');
              }}
            >
              <Settings2 />
              Personnaliser
            </button>
          </>
        )}
      </div>
      {editing && options && (
        <ModuleSettings
          tile={options}
          feed={live.feed}
          update={(next) => edit(arrange(view.tiles, next))}
          remove={() => {
            edit(view.tiles.filter((t) => t.id !== selected));
            select(null);
          }}
          close={() => select(null)}
        />
      )}
      {editing && !options && (
        <div className="library" aria-label="Ajouter un module">
          {(Object.keys(modules) as Kind[]).map((kind) => {
            const Icon = icons[kind];
            const present = singleton(kind) && view.tiles.some((t) => t.kind === kind);
            return (
              <button
                key={kind}
                disabled={present || view.tiles.length >= limit}
                title={present ? 'Déjà présent sur cet écran' : undefined}
                aria-label={'Ajouter ' + modules[kind].label}
                onPointerDown={(e) => start(e, newTile(kind), 'add')}
                onClick={(e) => {
                  if (!e.detail) add(kind);
                }}
              >
                <Icon />
                {modules[kind].label}
              </button>
            );
          })}
        </div>
      )}
      <div className="boardScroll">
        <div className="boardGrid" ref={grid}>
          {tiles.map((tile) => {
            const { kind, id, x, y, w, h } = tile;
            const name = modules[kind].label + ' ' + id;
            return (
              <section
                key={id}
                className={'tile ' + (drag?.tile.id === id || selected === id ? 'moving' : '')}
                data-kind={kind}
                style={{
                  gridColumn: x + 1 + ' / span ' + w,
                  gridRow: y + 1 + ' / span ' + h,
                  order: y * columns + x,
                }}
              >
                {editing && (
                  <div className="tools">
                    <button
                      className="grip"
                      aria-label={'Déplacer ' + name}
                      title="Glisser ou utiliser les flèches"
                      onPointerDown={(e) => start(e, tile, 'move')}
                      onKeyDown={(e) => keys(e, tile)}
                    >
                      <GripVertical />
                      <span>{modules[kind].label}</span>
                    </button>
                    {kind !== 'master' && kind !== 'mixer' && (
                      <SourceSelect
                        tile={tile}
                        label={'Platine pour ' + name}
                        update={(next) => edit(view.tiles.map((t) => (t.id === id ? next : t)))}
                      />
                    )}
                    <button
                      aria-label={'Réglages ' + name}
                      title="Taille et affichage"
                      aria-pressed={selected === id}
                      onClick={() => select(selected === id ? null : id)}
                    >
                      <Settings2 />
                    </button>
                    <button
                      className="closeTile"
                      aria-label={'Retirer ' + name}
                      onClick={() => {
                        select(null);
                        edit(view.tiles.filter((t) => t.id !== id));
                      }}
                    >
                      <X />
                    </button>
                  </div>
                )}
                <Content tile={tile} {...live} change={editing ? undefined : live.change} />
                {editing && (
                  <button
                    className="resize"
                    title="Glisser ou utiliser les flèches"
                    aria-label={'Redimensionner ' + name}
                    onPointerDown={(e) => start(e, tile, 'resize')}
                    onKeyDown={(e) => keys(e, tile, true)}
                  >
                    <MoveDiagonal2 />
                  </button>
                )}
              </section>
            );
          })}
        </div>
      </div>
    </main>
  );
}
