/**
 * Browser-local persistence (localStorage). Every access is guarded: storage
 * can be disabled, full, or unavailable in private windows.
 */
import { sanitizeBranding, type Branding } from '../engine/branding';
import { worksheetFromJson, worksheetToJson } from '../engine/export/json';
import { countQuestions } from '../engine/test';
import type { DocKind, Worksheet } from '../engine/worksheet';

/** The two areas of the app; each keeps its own current document. */
export type Area = 'generator' | 'builder';

export const AREA_KIND: Record<Area, DocKind> = { generator: 'generator', builder: 'test' };
export const kindArea = (kind: DocKind): Area => (kind === 'test' ? 'builder' : 'generator');

/** The generator keeps the original key, so worksheets autosaved by older versions still open. */
const CURRENT_KEY: Record<Area, string> = { generator: 'openinfinite:v1:current', builder: 'openinfinite:v1:current-test' };
const VIEW_KEY = 'openinfinite:v1:view';
const AREA_KEY = 'openinfinite:v1:area';
const LIBRARY_KEY = 'openinfinite:v1:library';
const BRANDING_KEY = 'openinfinite:v1:branding-default';

export interface LibraryEntry {
  id: string;
  name: string;
  savedAt: string;
  problemCount: number;
  /** Missing on entries saved before the test builder existed (= generator). */
  kind?: DocKind;
  /** Serialised worksheet JSON. */
  data: string;
}

function read(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function write(key: string, value: string): boolean {
  try {
    globalThis.localStorage?.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function loadCurrent(area: Area = 'generator'): Worksheet | null {
  const raw = read(CURRENT_KEY[area]);
  if (!raw) return null;
  try {
    const ws = worksheetFromJson(raw).worksheet;
    return ws.kind === AREA_KIND[area] ? ws : null;
  } catch {
    return null;
  }
}

export function saveCurrent(ws: Worksheet, area: Area = kindArea(ws.kind)): boolean {
  return write(CURRENT_KEY[area], worksheetToJson(ws));
}

export function loadArea(): Area | null {
  const v = read(AREA_KEY);
  return v === 'builder' || v === 'generator' ? v : null;
}

export function saveArea(area: Area): void {
  write(AREA_KEY, area);
}

/** The page style a teacher saved as their default for new documents. */
export function loadDefaultBranding(): Branding | null {
  const raw = read(BRANDING_KEY);
  if (!raw) return null;
  try {
    return sanitizeBranding(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveDefaultBranding(b: Branding): boolean {
  return write(BRANDING_KEY, JSON.stringify(b));
}

export function loadView<T extends object>(fallback: T): T {
  const raw = read(VIEW_KEY);
  if (!raw) return fallback;
  try {
    const v = JSON.parse(raw) as Partial<T>;
    return { ...fallback, ...v };
  } catch {
    return fallback;
  }
}

export function saveView(view: object): void {
  write(VIEW_KEY, JSON.stringify(view));
}

export function listLibrary(): LibraryEntry[] {
  const raw = read(LIBRARY_KEY);
  if (!raw) return [];
  try {
    const list = JSON.parse(raw) as unknown;
    if (!Array.isArray(list)) return [];
    return (list.filter((e) => e && typeof e.id === 'string' && typeof e.data === 'string') as LibraryEntry[]).map((e) =>
      e.kind === 'test' || e.kind === 'generator' ? e : { ...e, kind: entryKind(e.data) },
    );
  } catch {
    return [];
  }
}

/** Kind of a saved document (entries from older versions don't record it). */
function entryKind(data: string): DocKind {
  return /"kind":\s*"test"/.test(data.slice(0, 400)) ? 'test' : 'generator';
}

function writeLibrary(entries: LibraryEntry[]): boolean {
  return write(LIBRARY_KEY, JSON.stringify(entries));
}

export function saveToLibrary(name: string, ws: Worksheet, replaceId?: string): LibraryEntry | null {
  const entries = listLibrary();
  const entry: LibraryEntry = {
    id: replaceId ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name: name.trim() || ws.title,
    savedAt: new Date().toISOString(),
    problemCount: countQuestions(ws),
    kind: ws.kind,
    data: worksheetToJson(ws),
  };
  const next = replaceId ? entries.map((e) => (e.id === replaceId ? entry : e)) : [entry, ...entries];
  return writeLibrary(next) ? entry : null;
}

export function deleteFromLibrary(id: string): void {
  writeLibrary(listLibrary().filter((e) => e.id !== id));
}

export function renameInLibrary(id: string, name: string): void {
  writeLibrary(listLibrary().map((e) => (e.id === id ? { ...e, name } : e)));
}
