import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Download, Eye, EyeOff, GripVertical, Upload } from 'lucide-react';
import { parseLayout, type Layout, type Snapshot } from '../src/protocol.ts';

export function Workspace({
  state,
  operator,
  save,
}: {
  state: Snapshot;
  operator: boolean;
  save: (l: Layout) => void;
}) {
  const [draft, setDraft] = useState<Layout | null>(null);
  const [message, setMessage] = useState('');
  const layout = draft ?? state.layout;
  const changed = layout.revision !== state.layout.revision;
  useEffect(() => {
    // A lost acknowledgement must not erase the local edit.
    if (
      draft &&
      state.layout.revision === draft.revision + 1 &&
      JSON.stringify({ ...draft, revision: state.layout.revision }) === JSON.stringify(state.layout)
    ) {
      setDraft(null);
      setMessage('Disposition enregistrée sur le serveur.');
    }
  }, [draft, state.layout]);
  const move = (id: number, to: number) => {
    const order = layout.order.filter((n) => n !== id);
    order.splice(to, 0, id);
    setDraft({ ...layout, order });
  };
  const exportFile = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify({ version: 1, layout }, null, 2)], { type: 'application/json' })
    );
    link.download = 'djlink-mix.json';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  const importFile = async (file: File) => {
    try {
      if (file.size > 4096) throw Error();
      const data = JSON.parse(await file.text());
      if (data.version !== 1) throw Error();
      setDraft({ ...parseLayout(data.layout), revision: state.layout.revision });
      setMessage('Copie importée. Vérifie la disposition avant de la publier.');
    } catch {
      setMessage('Ce fichier ne contient pas une disposition DJ Link valide.');
    }
  };
  return (
    <section className="page">
      <h2>Disposition du Mix</h2>
      <p>
        Déplace les platines ou masque celles que tu ne veux pas afficher. Enregistre pour mettre à jour tous
        les écrans.
      </p>
      {layout.order.map((id, i) => {
        const d = state.decks.find((d) => d.id === id)!;
        const hidden = layout.hidden.includes(id);
        return (
          <div
            key={id}
            className={'line sortable' + (hidden ? ' muted' : '')}
            draggable
            onDragStart={(e) => e.dataTransfer.setData('text/plain', String(id))}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const source = Number(e.dataTransfer.getData('text/plain'));
              if (layout.order.includes(source)) move(source, i);
            }}
          >
            <GripVertical size={18} />
            <b>0{id}</b>
            <strong>{d.title}</strong>
            <button aria-label={'Monter ' + id} disabled={!i} onClick={() => move(id, i - 1)}>
              <ArrowUp />
            </button>
            <button aria-label={'Descendre ' + id} disabled={i === 3} onClick={() => move(id, i + 1)}>
              <ArrowDown />
            </button>
            <button
              aria-label={(hidden ? 'Afficher ' : 'Masquer ') + id}
              disabled={!hidden && layout.hidden.length === 3}
              onClick={() =>
                setDraft({
                  ...layout,
                  hidden: hidden ? layout.hidden.filter((n) => n !== id) : [...layout.hidden, id],
                })
              }
            >
              {hidden ? <EyeOff /> : <Eye />}
            </button>
          </div>
        );
      })}
      <div className="actions">
        <label>
          Zoom par défaut{' '}
          <select value={layout.zoom} onChange={(e) => setDraft({ ...layout, zoom: Number(e.target.value) })}>
            {[2, 4, 8, 16].map((n) => (
              <option key={n} value={n}>
                {n} s
              </option>
            ))}
          </select>
        </label>
        <button onClick={exportFile}>
          <Download />
          Exporter
        </button>
        <label className="button">
          <Upload />
          Importer
          <input
            type="file"
            accept=".json"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void importFile(file);
              e.target.value = '';
            }}
          />
        </label>
      </div>
      <div className="actions">
        <button
          className="primary"
          disabled={!operator || !draft || changed}
          onClick={() => {
            save(layout);
            setMessage('');
          }}
        >
          <Check />
          Enregistrer
        </button>
        <button
          disabled={!draft}
          onClick={() => {
            setDraft(null);
            setMessage('');
          }}
        >
          Recharger
        </button>
        <span>Révision {state.layout.revision}</span>
      </div>
      <p role="status">
        {changed ? 'Une autre disposition a été enregistrée. Exporte ta copie ou recharge la vue.' : message}
      </p>
    </section>
  );
}
