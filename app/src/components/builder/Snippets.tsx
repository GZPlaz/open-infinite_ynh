/**
 * Text fields of the test builder and the symbol/snippet palette that types
 * into whichever of them was focused last.
 */
import { createContext, useContext, useEffect, useRef, useState, type ComponentProps, type MutableRefObject, type ReactNode } from 'react';
import { insertSnippet, SNIPPET_GROUPS, SUBJECT_PRESETS, type Snippet } from '../../engine/subjects';
import type { TestSubject } from '../../engine/worksheet';
import { RichText } from '../RichText';

interface ActiveField {
  el: HTMLTextAreaElement | HTMLInputElement;
  set: (value: string) => void;
}

const FieldCtx = createContext<MutableRefObject<ActiveField | null> | null>(null);

export function SnippetProvider({ children }: { children: ReactNode }) {
  const ref = useRef<ActiveField | null>(null);
  return <FieldCtx.Provider value={ref}>{children}</FieldCtx.Provider>;
}

type Common = { value: string; onChange: (value: string) => void };

function useRegister(onChange: (v: string) => void) {
  const active = useContext(FieldCtx);
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  });
  return (el: HTMLTextAreaElement | HTMLInputElement) => {
    if (active) active.current = { el, set: (v) => latest.current(v) };
  };
}

/** A textarea that the snippet palette can type into. */
export function SnippetArea({ value, onChange, ...rest }: Common & Omit<ComponentProps<'textarea'>, 'value' | 'onChange'>) {
  const register = useRegister(onChange);
  return <textarea {...rest} value={value} onChange={(e) => onChange(e.target.value)} onFocus={(e) => register(e.currentTarget)} />;
}

/** A one-line input that the snippet palette can type into. */
export function SnippetInput({ value, onChange, ...rest }: Common & Omit<ComponentProps<'input'>, 'value' | 'onChange'>) {
  const register = useRegister(onChange);
  return <input type="text" {...rest} value={value} onChange={(e) => onChange(e.target.value)} onFocus={(e) => register(e.currentTarget)} />;
}

/** Insert `[[answer]]` (or another snippet) into the last focused field. */
export function useInsert() {
  const active = useContext(FieldCtx);
  return (s: Pick<Snippet, 'insert' | 'math'>): boolean => {
    const f = active?.current;
    if (!f || !f.el.isConnected) return false;
    const { value, caret } = insertSnippet(f.el.value, f.el.selectionStart ?? f.el.value.length, f.el.selectionEnd ?? f.el.value.length, s);
    f.set(value);
    requestAnimationFrame(() => {
      f.el.focus();
      f.el.setSelectionRange(caret, caret);
    });
    return true;
  };
}

/** Symbol palette for the current subject; inserts into the last focused text field. */
export function SnippetPalette({ subject }: { subject: TestSubject }) {
  const preset = SUBJECT_PRESETS[subject];
  const all = Object.keys(SNIPPET_GROUPS);
  const [group, setGroup] = useState(preset.groups[0]!);
  const [hint, setHint] = useState(false);
  const insert = useInsert();
  useEffect(() => setGroup(preset.groups[0]!), [preset]);
  const tabs = [...preset.groups, ...all.filter((g) => !preset.groups.includes(g))];
  const current = SNIPPET_GROUPS[group] ?? SNIPPET_GROUPS[tabs[0]!]!;

  return (
    <div className="palette" role="toolbar" aria-label="Symbols and snippets">
      <div className="palette-tabs" role="tablist" aria-label="Symbol groups">
        {tabs.map((g) => (
          <button
            key={g}
            type="button"
            role="tab"
            aria-selected={g === current.id}
            className={`palette-tab${g === current.id ? ' on' : ''}${preset.groups.includes(g) ? '' : ' palette-tab-more'}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setGroup(g)}
          >
            {SNIPPET_GROUPS[g]!.label}
          </button>
        ))}
      </div>
      <div className="palette-keys">
        {current.snippets.map((s) => (
          <button
            key={s.title}
            type="button"
            className="palette-key"
            title={s.title}
            aria-label={s.title}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setHint(!insert(s))}
          >
            {s.label.includes('$') ? <RichText text={s.label} output="html" /> : s.label}
          </button>
        ))}
      </div>
      <p className="palette-help">
        {hint ? (
          <b>Click into a text box first, then pick a symbol.</b>
        ) : (
          <>
            Math goes between dollar signs: <code>$\frac12$</code> prints ½. {subject === 'science' && <>Chemistry: <code>$\ce{'{H2O}'}$</code>. </>}Blanks: <code>[[answer]]</code>.
          </>
        )}
      </p>
    </div>
  );
}
