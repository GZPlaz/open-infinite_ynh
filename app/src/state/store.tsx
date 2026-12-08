/**
 * Application state: the worksheet (with undo/redo history) and view settings.
 * All generation happens synchronously in the reducer — it is fast and pure.
 */
import { createContext, useContext, useEffect, useMemo, useReducer, type Dispatch, type ReactNode } from 'react';
import { defaultBranding, type Branding } from '../engine/branding';
import { randomSeed } from '../engine/rng';
import { changeType, defaultTestSettings, normalizeQuestion, starterTest } from '../engine/test';
import { getTopic } from '../engine/topics';
import type { Difficulty, OptionValues } from '../engine/types';
import {
  createSection,
  emptyWorksheet,
  generateProblem,
  MAX_PROBLEMS_PER_SECTION,
  moveItem,
  regenerateAll,
  regenerateOne,
  regenerateSection,
  resizeSection,
  syncSection,
  type HeaderFields,
  type Layout,
  type ProblemFormat,
  type ProblemInstance,
  type QuestionType,
  type Section,
  type TestSettings,
  type Worksheet,
} from '../engine/worksheet';
import { siteConfig } from './siteConfig';
import { kindArea, loadArea, loadCurrent, loadDefaultBranding, loadView, saveArea, saveCurrent, saveView, type Area } from './storage';

export type { Area } from './storage';

export type ViewMode = 'student' | 'teacher';

export interface ViewSettings {
  mode: ViewMode;
  showSteps: boolean;
}

export interface SectionPatch {
  count?: number;
  difficulty?: Difficulty;
  format?: ProblemFormat;
  options?: OptionValues;
  instruction?: string;
}

export type Action =
  | { type: 'load'; worksheet: Worksheet }
  | { type: 'meta'; title?: string; subtitle?: string }
  | { type: 'header'; patch: Partial<HeaderFields> }
  | { type: 'layout'; patch: Partial<Layout> }
  | { type: 'addSections'; topicIds: string[]; difficulty: Difficulty; format: ProblemFormat; count?: number }
  | { type: 'removeSection'; id: string }
  | { type: 'moveSection'; id: string; delta: number }
  | { type: 'updateSection'; id: string; patch: SectionPatch }
  | { type: 'regenerateSection'; id: string }
  | { type: 'regenerateAll'; seed?: number }
  | { type: 'regenerateProblem'; sectionId: string; uid: string }
  | { type: 'restoreProblem'; sectionId: string; uid: string }
  | { type: 'moveProblem'; sectionId: string; from: number; to: number }
  | { type: 'deleteProblem'; sectionId: string; uid: string }
  | { type: 'editProblem'; sectionId: string; uid: string; patch: Partial<ProblemInstance> }
  | { type: 'view'; patch: Partial<ViewSettings> }
  | { type: 'undo' }
  | { type: 'redo' }
  // page style (both areas)
  | { type: 'branding'; patch: Partial<Branding> }
  // test builder
  | { type: 'test'; patch: Partial<TestSettings> }
  | { type: 'addTestSection'; section: Section; afterId?: string }
  | { type: 'updateTestSection'; id: string; patch: { title?: string; instruction?: string } }
  | { type: 'addQuestion'; sectionId: string; question: ProblemInstance; afterUid?: string }
  | { type: 'updateQuestion'; sectionId: string; uid: string; patch: Partial<ProblemInstance> }
  | { type: 'setQuestionType'; sectionId: string; uid: string; qtype: QuestionType }
  | { type: 'deleteQuestion'; sectionId: string; uid: string }
  /** Move a question to `index` in section `toSectionId` (default: the same section). */
  | { type: 'moveQuestion'; sectionId: string; uid: string; toSectionId?: string; index: number }
  // areas
  | { type: 'setArea'; area: Area };

export interface State {
  ws: Worksheet;
  view: ViewSettings;
  past: Worksheet[];
  future: Worksheet[];
}

const HISTORY = 60;

function mapSection(ws: Worksheet, id: string, fn: (s: Section) => Section): Worksheet {
  return { ...ws, sections: ws.sections.map((s) => (s.id === id ? fn(s) : s)) };
}

function clampCount(n: number): number {
  return Math.max(1, Math.min(MAX_PROBLEMS_PER_SECTION, Math.round(n) || 1));
}

/** Pure worksheet transitions. */
export function worksheetReducer(ws: Worksheet, action: Action): Worksheet {
  switch (action.type) {
    case 'load':
      return action.worksheet;
    case 'meta':
      return { ...ws, title: action.title ?? ws.title, subtitle: action.subtitle ?? ws.subtitle };
    case 'header':
      return { ...ws, header: { ...ws.header, ...action.patch } };
    case 'layout':
      return { ...ws, layout: { ...ws.layout, ...action.patch } };
    case 'addSections': {
      const added: Section[] = [];
      for (const id of action.topicIds) {
        const topic = getTopic(id);
        if (!topic) continue;
        added.push(
          createSection(topic, ws, {
            difficulty: action.difficulty,
            format: action.format === 'mc' && topic.multipleChoice ? 'mc' : 'free',
            count: clampCount(action.count ?? topic.defaultCount),
          }),
        );
      }
      return { ...ws, sections: [...ws.sections, ...added] };
    }
    case 'removeSection':
      return { ...ws, sections: ws.sections.filter((s) => s.id !== action.id) };
    case 'moveSection': {
      const i = ws.sections.findIndex((s) => s.id === action.id);
      return { ...ws, sections: moveItem(ws.sections, i, i + action.delta) };
    }
    case 'updateSection':
      return mapSection(ws, action.id, (s) => {
        const p = action.patch;
        const next: Section = {
          ...s,
          count: p.count !== undefined ? clampCount(p.count) : s.count,
          difficulty: p.difficulty ?? s.difficulty,
          format: p.format ?? s.format,
          options: p.options ? { ...s.options, ...p.options } : s.options,
          instruction: p.instruction ?? s.instruction,
          customInstruction: p.instruction !== undefined ? true : s.customInstruction,
        };
        // Only settings that change problem content trigger regeneration of the slots.
        const regenerate = p.difficulty !== undefined || p.format !== undefined || p.options !== undefined;
        if (regenerate) return syncSection(next, ws.seed);
        return p.count !== undefined ? resizeSection(next, ws.seed) : next;
      });
    case 'regenerateSection':
      return mapSection(ws, action.id, regenerateSection);
    case 'regenerateAll':
      return regenerateAll(ws, action.seed ?? randomSeed());
    case 'regenerateProblem':
      return mapSection(ws, action.sectionId, (s) => regenerateOne(s, action.uid));
    case 'restoreProblem':
      return mapSection(ws, action.sectionId, (s) => {
        const topic = getTopic(s.topicId);
        if (!topic) return s;
        return {
          ...s,
          problems: s.problems.map((p) =>
            p.uid === action.uid ? generateProblem({ topic, difficulty: s.difficulty, format: s.format, options: s.options }, p.seed, undefined, p.uid) : p,
          ),
        };
      });
    case 'moveProblem':
      return mapSection(ws, action.sectionId, (s) => ({ ...s, problems: moveItem(s.problems, action.from, action.to) }));
    case 'deleteProblem':
      return mapSection(ws, action.sectionId, (s) => {
        const problems = s.problems.filter((p) => p.uid !== action.uid);
        return problems.length ? { ...s, problems, count: problems.length } : s;
      });
    case 'editProblem':
      return mapSection(ws, action.sectionId, (s) => ({
        ...s,
        problems: s.problems.map((p) => (p.uid === action.uid ? { ...p, ...action.patch, edited: true } : p)),
      }));
    case 'branding': {
      const branding = { ...ws.branding, ...action.patch };
      if ('logo' in action.patch && !action.patch.logo) delete branding.logo;
      return { ...ws, branding };
    }
    case 'test':
      return { ...ws, test: { ...(ws.test ?? defaultTestSettings()), ...action.patch } };
    case 'addTestSection': {
      const i = action.afterId ? ws.sections.findIndex((s) => s.id === action.afterId) : -1;
      const sections = ws.sections.slice();
      sections.splice(i >= 0 ? i + 1 : sections.length, 0, action.section);
      return { ...ws, sections };
    }
    case 'updateTestSection':
      return mapSection(ws, action.id, (s) => ({ ...s, ...action.patch }));
    case 'addQuestion':
      return mapSection(ws, action.sectionId, (s) => {
        const problems = s.problems.slice();
        const i = action.afterUid ? problems.findIndex((p) => p.uid === action.afterUid) : -1;
        problems.splice(i >= 0 ? i + 1 : problems.length, 0, normalizeQuestion(action.question));
        return { ...s, problems, count: problems.length };
      });
    case 'updateQuestion':
      return mapSection(ws, action.sectionId, (s) => ({
        ...s,
        problems: s.problems.map((p) => {
          if (p.uid !== action.uid) return p;
          const next = { ...p, ...action.patch };
          for (const k of Object.keys(action.patch) as Array<keyof ProblemInstance>) if (action.patch[k] === undefined) delete next[k];
          return normalizeQuestion(next);
        }),
      }));
    case 'setQuestionType':
      return mapSection(ws, action.sectionId, (s) => ({
        ...s,
        problems: s.problems.map((p) => (p.uid === action.uid ? changeType(p, action.qtype, ws.test?.subject) : p)),
      }));
    case 'deleteQuestion':
      return mapSection(ws, action.sectionId, (s) => {
        const problems = s.problems.filter((p) => p.uid !== action.uid);
        return problems.length === s.problems.length ? s : { ...s, problems, count: problems.length };
      });
    case 'moveQuestion': {
      const from = ws.sections.find((s) => s.id === action.sectionId);
      const q = from?.problems.find((p) => p.uid === action.uid);
      const toId = action.toSectionId ?? action.sectionId;
      if (!from || !q || !ws.sections.some((s) => s.id === toId)) return ws;
      if (toId === from.id) {
        const i = from.problems.indexOf(q);
        if (action.index === i || action.index < 0 || action.index >= from.problems.length) return ws;
        return mapSection(ws, from.id, (s) => ({ ...s, problems: moveItem(s.problems, i, action.index) }));
      }
      const sections = ws.sections.map((s) => {
        if (s.id === from.id) {
          const problems = s.problems.filter((p) => p !== q);
          return { ...s, problems, count: problems.length };
        }
        if (s.id === toId) {
          const problems = s.problems.slice();
          problems.splice(Math.max(0, Math.min(action.index, problems.length)), 0, q);
          return { ...s, problems, count: problems.length };
        }
        return s;
      });
      return { ...ws, sections };
    }
    default:
      return ws;
  }
}

/** Consecutive edits of the same text field are coalesced into one history entry. */
function coalesceKey(action: Action): string | null {
  const keys = (o: object) => Object.keys(o).sort().join(',');
  switch (action.type) {
    case 'meta':
      return `meta:${action.title !== undefined ? 't' : ''}${action.subtitle !== undefined ? 's' : ''}`;
    case 'updateQuestion':
      return `q:${action.uid}:${keys(action.patch)}`;
    case 'updateTestSection':
      return `s:${action.id}:${keys(action.patch)}`;
    case 'branding':
      return ['org', 'headerLines', 'footerText', 'accent'].some((k) => k in action.patch) ? `b:${keys(action.patch)}` : null;
    default:
      return null;
  }
}

let lastAction: string | null = null;

export function reducer(state: State, action: Action): State {
  if (action.type === 'view') return { ...state, view: { ...state.view, ...action.patch } };
  if (action.type === 'undo') {
    const prev = state.past[state.past.length - 1];
    if (!prev) return state;
    lastAction = null;
    return { ...state, ws: prev, past: state.past.slice(0, -1), future: [state.ws, ...state.future].slice(0, HISTORY) };
  }
  if (action.type === 'redo') {
    const next = state.future[0];
    if (!next) return state;
    lastAction = null;
    return { ...state, ws: next, past: [...state.past, state.ws].slice(-HISTORY), future: state.future.slice(1) };
  }
  const ws = worksheetReducer(state.ws, action);
  if (ws === state.ws) return state;
  const key = coalesceKey(action);
  const coalesce = key !== null && lastAction === key;
  lastAction = key;
  return {
    ...state,
    ws,
    past: coalesce ? state.past : [...state.past, state.ws].slice(-HISTORY),
    future: [],
  };
}

/** The worksheet shown on first launch: one section for each of the two flagship generators. */
export function starterWorksheet(branding: Branding = defaultBranding()): Worksheet {
  let ws = emptyWorksheet();
  ws = { ...ws, title: 'Algebra Practice', branding, layout: { ...ws.layout, paper: siteConfig.defaultPaper } };
  return worksheetReducer(
    worksheetReducer(ws, { type: 'addSections', topicIds: ['alg1.linear.multistep'], difficulty: 'medium', format: 'free', count: 8 }),
    { type: 'addSections', topicIds: ['alg2.quadratic.formula'], difficulty: 'medium', format: 'free', count: 6 },
  );
}

/** The test shown the first time someone opens the test builder. */
export function starterTestDoc(branding: Branding = defaultBranding()): Worksheet {
  const ws = starterTest(branding);
  return { ...ws, layout: { ...ws.layout, paper: siteConfig.defaultPaper } };
}

const DEFAULT_VIEW: ViewSettings = { mode: 'student', showSteps: true };

// ---------------------------------------------------------------- areas

interface DocState {
  ws: Worksheet;
  past: Worksheet[];
  future: Worksheet[];
}

/** Both areas, each with its own document and undo history, and the shared view settings. */
export interface AppState {
  area: Area;
  view: ViewSettings;
  docs: Record<Area, DocState>;
}

/** Route an action to the active area's document; opening a document switches to its area. */
export function appReducer(app: AppState, action: Action): AppState {
  if (action.type === 'setArea') return app.area === action.area ? app : { ...app, area: action.area };
  if (action.type === 'view') return { ...app, view: { ...app.view, ...action.patch } };
  const area = action.type === 'load' ? kindArea(action.worksheet.kind) : app.area;
  const doc = app.docs[area];
  const next = reducer({ ...doc, view: app.view }, action);
  if (next.ws === doc.ws && next.past === doc.past && area === app.area) return app;
  return { ...app, area, docs: { ...app.docs, [area]: { ws: next.ws, past: next.past, future: next.future } } };
}

/** `#/builder` or `#/generator` (deep links; hash routing needs no server support). */
export function areaFromHash(hash: string): Area | null {
  const h = hash.replace(/^#\/?/, '').toLowerCase();
  if (h === 'builder' || h === 'test' || h === 'test-builder') return 'builder';
  if (h === 'generator' || h === 'worksheet') return 'generator';
  return null;
}

export const areaHash = (area: Area): string => `#/${area}`;

function init(): AppState {
  const branding = loadDefaultBranding() ?? defaultBranding();
  const area = (typeof location !== 'undefined' ? areaFromHash(location.hash) : null) ?? loadArea() ?? 'generator';
  return {
    area,
    view: loadView(DEFAULT_VIEW),
    docs: {
      generator: { ws: loadCurrent('generator') ?? starterWorksheet(branding), past: [], future: [] },
      builder: { ws: loadCurrent('builder') ?? starterTestDoc(branding), past: [], future: [] },
    },
  };
}

/** What components read: the active area's document plus the shared view. */
export interface StoreView extends State {
  area: Area;
}

const StateCtx = createContext<StoreView | null>(null);
const DispatchCtx = createContext<Dispatch<Action> | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [app, dispatch] = useReducer(appReducer, undefined, init);
  const gen = app.docs.generator.ws;
  const test = app.docs.builder.ws;

  // Autosave (debounced) so a refresh never loses work; each area has its own slot.
  useEffect(() => {
    const t = setTimeout(() => saveCurrent(gen, 'generator'), 400);
    return () => clearTimeout(t);
  }, [gen]);
  useEffect(() => {
    const t = setTimeout(() => saveCurrent(test, 'builder'), 400);
    return () => clearTimeout(t);
  }, [test]);
  useEffect(() => saveView(app.view), [app.view]);
  useEffect(() => saveArea(app.area), [app.area]);

  const doc = app.docs[app.area];
  const value = useMemo<StoreView>(() => ({ area: app.area, view: app.view, ws: doc.ws, past: doc.past, future: doc.future }), [app.area, app.view, doc]);

  return (
    <DispatchCtx.Provider value={dispatch}>
      <StateCtx.Provider value={value}>{children}</StateCtx.Provider>
    </DispatchCtx.Provider>
  );
}

export function useStore(): StoreView {
  const s = useContext(StateCtx);
  if (!s) throw new Error('useStore outside StoreProvider');
  return s;
}

export function useDispatch(): Dispatch<Action> {
  const d = useContext(DispatchCtx);
  if (!d) throw new Error('useDispatch outside StoreProvider');
  return d;
}

/** Convenience: section + topic by id. */
export function useSection(id: string) {
  const { ws } = useStore();
  return useMemo(() => {
    const section = ws.sections.find((s) => s.id === id);
    return { section, topic: section ? getTopic(section.topicId) : undefined };
  }, [ws, id]);
}
