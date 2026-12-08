import { useEffect, useRef, useState } from 'react';
import { defaultBranding } from '../engine/branding';
import { worksheetFromJson, WorksheetFormatError } from '../engine/export/json';
import { emptyTest } from '../engine/test';
import { emptyWorksheet, type DocKind } from '../engine/worksheet';
import { siteConfig } from '../state/siteConfig';
import { deleteFromLibrary, listLibrary, loadDefaultBranding, saveToLibrary, type LibraryEntry } from '../state/storage';
import { useDispatch, useStore } from '../state/store';
import { Dialog } from './Dialog';

type Filter = 'all' | DocKind;

const KIND_LABEL: Record<DocKind, string> = { generator: 'Worksheet', test: 'Test' };

/** Saved worksheets and tests, kept in this browser (localStorage). */
export function LibraryDialog({ open, onClose, notify }: { open: boolean; onClose: () => void; notify: (msg: string) => void }) {
  const { ws, area } = useStore();
  const dispatch = useDispatch();
  const [entries, setEntries] = useState<LibraryEntry[]>([]);
  const [name, setName] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const fileRef = useRef<HTMLInputElement>(null);
  const test = area === 'builder';
  const noun = test ? 'test' : 'worksheet';

  useEffect(() => {
    if (open) {
      setEntries(listLibrary());
      setName(ws.title);
    }
  }, [open, ws.title]);

  const load = (data: string, label: string) => {
    try {
      const { worksheet, warnings } = worksheetFromJson(data);
      dispatch({ type: 'load', worksheet });
      const where = worksheet.kind === 'test' && !test ? ' in the Test Builder' : worksheet.kind !== 'test' && test ? ' in the Worksheet Generator' : '';
      notify(warnings.length ? `Opened “${label}”${where}. ${warnings.join(' ')}` : `Opened “${label}”${where}.`);
      onClose();
    } catch (e) {
      notify(e instanceof WorksheetFormatError ? e.message : 'Could not open this worksheet.');
    }
  };

  const save = () => {
    const existing = entries.find((e) => e.name === name.trim() && (e.kind ?? 'generator') === ws.kind);
    const entry = saveToLibrary(name, ws, existing?.id);
    if (!entry) notify('Could not save: browser storage is full or disabled.');
    else {
      setEntries(listLibrary());
      notify(`Saved “${entry.name}” in this browser.`);
    }
  };

  return (
    <Dialog open={open} title={test ? 'My tests' : 'My worksheets'} onClose={onClose} wide>
      <div className="library-save">
        <label className="field grow">
          <span>Save the current {noun} as</span>
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
        </label>
        <button type="button" className="btn btn-primary" onClick={save}>
          {entries.some((e) => e.name === name.trim() && (e.kind ?? 'generator') === ws.kind) ? 'Replace' : 'Save'}
        </button>
      </div>
      <p className="hint">Saved worksheets and tests stay in this browser only. Use “Export → {test ? 'Test' : 'Worksheet'} file (.json)” to move them between devices.</p>
      <div className="library-filter" role="radiogroup" aria-label="Show">
        {(
          [
            ['all', 'All'],
            ['generator', 'Worksheets'],
            ['test', 'Tests'],
          ] as const
        ).map(([f, label]) => (
          <button key={f} type="button" role="radio" aria-checked={filter === f} className={`picker-tab${filter === f ? ' is-active' : ''}`} onClick={() => setFilter(f)}>
            {label} <span className="picker-count">{f === 'all' ? entries.length : entries.filter((e) => (e.kind ?? 'generator') === f).length}</span>
          </button>
        ))}
      </div>
      {entries.some((e) => filter === 'all' || (e.kind ?? 'generator') === filter) ? (
        <ul className="library-list">
          {entries.filter((e) => filter === 'all' || (e.kind ?? 'generator') === filter).map((e) => (
            <li key={e.id}>
              <span className={`kind-badge kind-${e.kind ?? 'generator'}`}>{KIND_LABEL[e.kind ?? 'generator']}</span>
              <div className="library-meta">
                <span className="library-name">{e.name}</span>
                <span className="muted">
                  {e.problemCount} {e.kind === 'test' ? 'questions' : 'problems'} · {new Date(e.savedAt).toLocaleString()}
                </span>
              </div>
              <button type="button" className="btn" onClick={() => load(e.data, e.name)}>
                Open
              </button>
              <button
                type="button"
                className="icon-btn icon-danger"
                aria-label={`Delete ${e.name}`}
                onClick={() => {
                  deleteFromLibrary(e.id);
                  setEntries(listLibrary());
                }}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Nothing saved yet.</p>
      )}
      <div className="library-import">
        <button
          type="button"
          className="btn"
          onClick={() => {
            const branding = loadDefaultBranding() ?? defaultBranding();
            const fresh = test ? emptyTest(undefined, branding, ws.test?.subject) : { ...emptyWorksheet(), branding };
            dispatch({ type: 'load', worksheet: { ...fresh, layout: { ...fresh.layout, paper: siteConfig.defaultPaper } } });
            notify(`Started a new blank ${noun}. Undo brings the previous one back.`);
            onClose();
          }}
        >
          New blank {noun}
        </button>
        <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
          Open a worksheet file (.json)…
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) load(await f.text(), f.name);
          }}
        />
      </div>
    </Dialog>
  );
}
