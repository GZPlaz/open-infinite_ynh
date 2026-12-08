/**
 * Test builder editor: test settings, sections with their questions,
 * page style, layout and versions.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SUBJECT_PRESETS } from '../../engine/subjects';
import { createTestSection, duplicateQuestion, newQuestion, pointsLabel, QUESTION_TYPES, TEST_SUBJECTS, totalPoints } from '../../engine/test';
import { isNumbered, type ProblemInstance, type QuestionType, type Section, type TestSubject, type TestVersion } from '../../engine/worksheet';
import { useDispatch, useStore } from '../../state/store';
import { BrandingPanel } from '../BrandingPanel';
import { LayoutPanel } from '../Sidebar';
import { Panel, Segmented } from '../ui';
import { QuestionCard, type DragHandlers } from './QuestionCard';
import { SnippetPalette, SnippetProvider } from './Snippets';

const SHORT_LABEL: Record<QuestionType, string> = {
  mc: 'Multiple choice',
  tf: 'True/False',
  short: 'Short answer',
  fill: 'Fill in blank',
  match: 'Matching',
  essay: 'Essay',
  info: 'Text / passage',
};

export interface FocusRequest {
  uid: string;
  nonce: number;
}

interface Props {
  focus: FocusRequest | null;
  notify: (text: string, undo?: boolean) => void;
}

export function BuilderSidebar({ focus, notify }: Props) {
  const { ws } = useStore();
  const dispatch = useDispatch();
  const settings = ws.test!;
  const subject = settings.subject;
  const preset = SUBJECT_PRESETS[subject];
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [localFocus, setLocalFocus] = useState<FocusRequest | null>(null);
  const [dragTarget, setDragTarget] = useState<{ sectionId: string; index: number } | null>(null);
  const dragging = useRef<{ sectionId: string; uid: string } | null>(null);
  const total = totalPoints(ws);
  const count = ws.sections.reduce((n, s) => n + s.problems.filter(isNumbered).length, 0);

  const request = useCallback((uid: string) => {
    setOpen((o) => new Set(o).add(uid));
    setLocalFocus({ uid, nonce: Date.now() + Math.random() });
  }, []);

  useEffect(() => {
    if (focus) request(focus.uid);
  }, [focus, request]);

  const toggle = useCallback((uid: string) => {
    setOpen((o) => {
      const n = new Set(o);
      if (n.has(uid)) n.delete(uid);
      else n.add(uid);
      return n;
    });
  }, []);

  const add = (section: Section, type: QuestionType, patch: Partial<ProblemInstance> = {}) => {
    const q = newQuestion(type, subject, patch);
    dispatch({ type: 'addQuestion', sectionId: section.id, question: q });
    request(q.uid);
  };

  const onDuplicate = useCallback(
    (section: Section, p: ProblemInstance) => {
      const copy = duplicateQuestion(p);
      dispatch({ type: 'addQuestion', sectionId: section.id, question: copy, afterUid: p.uid });
      request(copy.uid);
    },
    [dispatch, request],
  );

  const onDelete = useCallback(
    (section: Section, p: ProblemInstance) => {
      dispatch({ type: 'deleteQuestion', sectionId: section.id, uid: p.uid });
      notify('Deleted.', true);
    },
    [dispatch, notify],
  );

  const drag = useMemo<DragHandlers>(
    () => ({
      start: (sectionId, uid) => (dragging.current = { sectionId, uid }),
      over: (sectionId, index) => dragging.current && setDragTarget((t) => (t?.sectionId === sectionId && t.index === index ? t : { sectionId, index })),
      drop: (sectionId, index) => {
        const d = dragging.current;
        dragging.current = null;
        setDragTarget(null);
        if (!d) return;
        const from = ws.sections.find((s) => s.id === d.sectionId);
        const i = from?.problems.findIndex((p) => p.uid === d.uid) ?? -1;
        // within a section, dropping below the dragged card shifts the target by one
        const to = d.sectionId === sectionId && i >= 0 && i < index ? index - 1 : index;
        dispatch({ type: 'moveQuestion', sectionId: d.sectionId, uid: d.uid, toSectionId: sectionId, index: to });
      },
      end: () => {
        dragging.current = null;
        setDragTarget(null);
      },
      target: dragTarget,
    }),
    [dispatch, dragTarget, ws.sections],
  );

  let number = 1;
  return (
    <SnippetProvider>
      <div className="sidebar-inner builder">
        <Panel title="Test">
          <label className="field">
            <span>Title</span>
            <input type="text" value={ws.title} maxLength={200} onChange={(e) => dispatch({ type: 'meta', title: e.target.value })} />
          </label>
          <label className="field">
            <span>Subtitle (optional)</span>
            <input type="text" value={ws.subtitle} maxLength={200} placeholder="Teacher, class, unit…" onChange={(e) => dispatch({ type: 'meta', subtitle: e.target.value })} />
          </label>
          <label className="field">
            <span>Subject</span>
            <select value={subject} onChange={(e) => dispatch({ type: 'test', patch: { subject: e.target.value as TestSubject } })}>
              {TEST_SUBJECTS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <div className="field">
            <span>Header fields</span>
            <div className="check-row">
              {(
                [
                  ['name', 'Name'],
                  ['date', 'Date'],
                  ['period', 'Period'],
                  ['score', 'Score'],
                ] as const
              ).map(([k, label]) => (
                <label key={k} className="check">
                  <input type="checkbox" checked={ws.header[k]} onChange={(e) => dispatch({ type: 'header', patch: { [k]: e.target.checked } })} />
                  {label}
                </label>
              ))}
            </div>
          </div>
          <label className="check">
            <input type="checkbox" checked={settings.showPoints} onChange={(e) => dispatch({ type: 'test', patch: { showPoints: e.target.checked } })} />
            Print points ({count} question{count === 1 ? '' : 's'}, {pointsLabel(total)} in total)
          </label>
        </Panel>

        <Panel title={`Questions · ${count}`}>
          <div className="palette-sticky">
            <SnippetPalette subject={subject} />
          </div>
          <div className="t-sections">
            {ws.sections.map((s, si) => {
              const first = number;
              const cards = s.problems.map((p, i) => {
                const n = isNumbered(p) ? number++ : 0;
                return (
                  <QuestionCard
                    key={p.uid}
                    section={s}
                    p={p}
                    number={n}
                    pos={{ index: i, count: s.problems.length, prev: ws.sections[si - 1], next: ws.sections[si + 1] }}
                    subject={subject}
                    expanded={open.has(p.uid)}
                    onToggle={toggle}
                    focusNonce={localFocus?.uid === p.uid ? localFocus.nonce : undefined}
                    onDuplicate={onDuplicate}
                    onDelete={onDelete}
                    drag={drag}
                  />
                );
              });
              return (
                <section key={s.id} className="t-section" aria-label={s.title || `Section ${si + 1}`}>
                  <header className="t-section-head">
                    <label className="field grow">
                      <span>
                        Section {si + 1}
                        {number > first ? ` · questions ${first}–${number - 1}` : ''}
                      </span>
                      <input type="text" value={s.title ?? ''} maxLength={200} placeholder="Heading, e.g. Part A — Vocabulary" onChange={(e) => dispatch({ type: 'updateTestSection', id: s.id, patch: { title: e.target.value } })} />
                    </label>
                    <div className="section-actions">
                      <button type="button" className="icon-btn" aria-label={`Move section ${si + 1} up`} title="Move section up" disabled={si === 0} onClick={() => dispatch({ type: 'moveSection', id: s.id, delta: -1 })}>
                        ↑
                      </button>
                      <button type="button" className="icon-btn" aria-label={`Move section ${si + 1} down`} title="Move section down" disabled={si === ws.sections.length - 1} onClick={() => dispatch({ type: 'moveSection', id: s.id, delta: 1 })}>
                        ↓
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-danger"
                        aria-label={`Delete section ${si + 1}`}
                        title="Delete section"
                        onClick={() => {
                          dispatch({ type: 'removeSection', id: s.id });
                          if (s.problems.length) notify('Section deleted.', true);
                        }}
                      >
                        ✕
                      </button>
                    </div>
                  </header>
                  <label className="field">
                    <span>Instructions (optional)</span>
                    <input type="text" value={s.instruction} maxLength={1000} placeholder="e.g. Choose the best answer." onChange={(e) => dispatch({ type: 'updateTestSection', id: s.id, patch: { instruction: e.target.value } })} />
                  </label>
                  <div
                    className={`q-list${dragTarget?.sectionId === s.id && !s.problems.length ? ' q-list-drop' : ''}`}
                    onDragOver={(e) => {
                      if (!s.problems.length) {
                        e.preventDefault();
                        drag.over(s.id, 0);
                      }
                    }}
                    onDrop={(e) => {
                      if (!s.problems.length) {
                        e.preventDefault();
                        drag.drop(s.id, 0);
                      }
                    }}
                  >
                    {cards}
                    {!s.problems.length && <p className="muted q-empty">No questions yet. Add one below.</p>}
                  </div>
                  <div className="add-q" role="group" aria-label={`Add a question to section ${si + 1}`}>
                    {QUESTION_TYPES.map((t) => (
                      <button key={t.id} type="button" className="btn btn-small add-q-btn" title={t.help} onClick={() => add(s, t.id)}>
                        + {SHORT_LABEL[t.id]}
                      </button>
                    ))}
                    <select
                      className="add-q-template"
                      aria-label={`Add a ${preset.label} template to section ${si + 1}`}
                      value=""
                      onChange={(e) => {
                        const t = preset.templates.find((x) => x.id === e.target.value);
                        if (t) add(s, t.type, structuredClone(t.patch));
                      }}
                    >
                      <option value="">{preset.label} templates…</option>
                      {preset.templates.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </section>
              );
            })}
          </div>
          <button type="button" className="btn btn-block" onClick={() => dispatch({ type: 'addTestSection', section: createTestSection({ title: `Part ${String.fromCharCode(65 + ws.sections.length)}` }) })}>
            + Add section
          </button>
        </Panel>

        <BrandingPanel />
        <LayoutPanel defaultOpen={false} />

        <Panel title="Versions" defaultOpen={false}>
          <p className="hint">Version A prints questions in your order. Versions B–D shuffle the answer choices{settings.shuffleQuestions ? ' and the question order (passages keep their questions)' : ''}; each has its own answer key.</p>
          <Segmented<TestVersion>
            label="Version"
            value={settings.version}
            options={[
              ['A', 'A'],
              ['B', 'B'],
              ['C', 'C'],
              ['D', 'D'],
            ]}
            onChange={(version) => dispatch({ type: 'test', patch: { version } })}
          />
          <label className="check">
            <input type="checkbox" checked={settings.shuffleQuestions} onChange={(e) => dispatch({ type: 'test', patch: { shuffleQuestions: e.target.checked } })} />
            Shuffle question order in versions B–D
          </label>
        </Panel>
      </div>
    </SnippetProvider>
  );
}
