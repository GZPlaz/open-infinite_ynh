/** Saving and loading worksheets as JSON (also the format of the local template library). */
import { IMAGE_MAX_CHARS, sanitizeBranding, sanitizeImage } from '../branding';
import { getTopic } from '../topics';
import { DIFFICULTIES } from '../types';
import type { Diagram } from '../diagram';
import { clampPoints, createTestSection, CUSTOM_TOPIC, defaultTestSettings, MAX_LINES, MAX_PAIRS, MAX_TEST_ITEMS_PER_SECTION, normalizeQuestion } from '../test';
import {
  emptyWorksheet,
  MAX_PROBLEMS_PER_SECTION,
  type ImageSize,
  type InfoStyle,
  type ProblemInstance,
  type QuestionType,
  type Section,
  type TestSettings,
  type Worksheet,
} from '../worksheet';

export function worksheetToJson(ws: Worksheet): string {
  return JSON.stringify(ws, (k, v) => (k === 'matchOrder' ? undefined : v), 2);
}

/** Longest rich-text field accepted from a file (a long reading passage fits easily). */
const MAX_TEXT = 20_000;

export class WorksheetFormatError extends Error {}

const strings = (x: unknown): string[] | undefined =>
  Array.isArray(x) && x.every((v) => typeof v === 'string') ? (x as string[]) : undefined;

const ITEM_KINDS = new Set(['path', 'circle', 'ellipse', 'arc', 'dot', 'arrow', 'label']);

function sanitizeDiagram(d: unknown): Diagram | undefined {
  if (!isObj(d) || !isObj(d.box) || !Array.isArray(d.items)) return undefined;
  const nums = [d.box.x0, d.box.y0, d.box.x1, d.box.y1, d.scale];
  if (!nums.every((n) => typeof n === 'number' && Number.isFinite(n)) || (d.scale as number) <= 0) return undefined;
  if (!d.items.every((it) => isObj(it) && ITEM_KINDS.has(it.t as string))) return undefined;
  if (d.items.length > 5000) return undefined;
  return d as unknown as Diagram;
}

function sanitizeProblem(p: Record<string, unknown>): ProblemInstance {
  const out: ProblemInstance = {
    uid: str(p.uid) || Math.random().toString(36).slice(2),
    seed: typeof p.seed === 'number' ? p.seed >>> 0 : 0,
    question: str(p.question),
    answer: str(p.answer),
  };
  const steps = strings(p.steps);
  if (steps) out.steps = steps;
  const choices = strings(p.choices);
  if (choices && typeof p.correct === 'number' && Number.isInteger(p.correct) && p.correct >= 0 && p.correct < choices.length) {
    out.choices = choices;
    out.correct = p.correct;
  }
  const diagram = sanitizeDiagram(p.diagram);
  if (diagram) out.diagram = diagram;
  const answerDiagram = sanitizeDiagram(p.answerDiagram);
  if (answerDiagram) out.answerDiagram = answerDiagram;
  if (typeof p.workspace === 'string' && p.workspace) out.workspace = p.workspace;
  if (p.edited === true) out.edited = true;
  return out;
}

const QUESTION_TYPES: readonly QuestionType[] = ['mc', 'tf', 'short', 'fill', 'match', 'essay', 'info'];
const INFO_STYLES: readonly InfoStyle[] = ['text', 'heading', 'passage'];
const IMAGE_SIZES: readonly ImageSize[] = ['small', 'medium', 'large', 'full'];

/** A hand-written test question: only known fields, bounded sizes, consistent per type. */
function sanitizeQuestion(p: Record<string, unknown>): ProblemInstance {
  const type = QUESTION_TYPES.find((t) => t === p.type) ?? 'short';
  const text = (x: unknown) => str(x).slice(0, MAX_TEXT);
  const out: ProblemInstance = {
    uid: str(p.uid).slice(0, 40) || Math.random().toString(36).slice(2),
    seed: typeof p.seed === 'number' && Number.isFinite(p.seed) ? p.seed >>> 0 : 0,
    type,
    question: text(p.question),
    answer: text(p.answer),
  };
  const choices = strings(p.choices);
  if (choices) out.choices = choices.slice(0, 6).map((c) => c.slice(0, 2000));
  if (typeof p.correct === 'number' && Number.isInteger(p.correct)) out.correct = p.correct;
  if (typeof p.points === 'number') out.points = clampPoints(p.points);
  if (typeof p.lines === 'number' && Number.isFinite(p.lines)) out.lines = Math.max(0, Math.min(MAX_LINES, Math.round(p.lines)));
  if (typeof p.explanation === 'string' && p.explanation) out.explanation = text(p.explanation);
  if (Array.isArray(p.pairs))
    out.pairs = p.pairs
      .filter(isObj)
      .slice(0, MAX_PAIRS)
      .map((x) => ({ left: str(x.left).slice(0, 2000), right: str(x.right).slice(0, 2000) }));
  if (typeof p.shuffle === 'boolean') out.shuffle = p.shuffle;
  const infoStyle = INFO_STYLES.find((s) => s === p.infoStyle);
  if (infoStyle) out.infoStyle = infoStyle;
  if (typeof p.title === 'string' && p.title) out.title = p.title.slice(0, 300);
  if (p.lineNumbers === true) out.lineNumbers = true;
  const image = sanitizeImage(p.image, IMAGE_MAX_CHARS);
  if (image && isObj(p.image)) out.image = { ...image, alt: str(p.image.alt).slice(0, 300), size: IMAGE_SIZES.find((s) => s === (p.image as Record<string, unknown>).size) ?? 'medium' };
  return normalizeQuestion(out);
}

function sanitizeTestSettings(x: unknown): TestSettings {
  const d = defaultTestSettings();
  if (!isObj(x)) return d;
  return {
    subject: (['math', 'ela', 'science', 'social'] as const).find((s) => s === x.subject) ?? d.subject,
    showPoints: x.showPoints !== false,
    version: (['A', 'B', 'C', 'D'] as const).find((v) => v === x.version) ?? 'A',
    shuffleQuestions: x.shuffleQuestions !== false,
  };
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const str = (x: unknown, fallback = ''): string => (typeof x === 'string' ? x : fallback);

/**
 * Parse and sanitise a worksheet file. Unknown topics are dropped with a
 * warning instead of failing the whole import.
 */
export function worksheetFromJson(text: string): { worksheet: Worksheet; warnings: string[] } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new WorksheetFormatError('This file is not valid JSON.');
  }
  if (!isObj(raw) || raw.format !== 'openinfinite-worksheet') throw new WorksheetFormatError('This is not an OpenInfinite worksheet file.');
  if (raw.version !== 1) throw new WorksheetFormatError(`Unsupported worksheet version: ${String(raw.version)}.`);
  const warnings: string[] = [];
  const base = emptyWorksheet(typeof raw.seed === 'number' ? raw.seed >>> 0 : undefined);
  const header = isObj(raw.header) ? raw.header : {};
  const layout = isObj(raw.layout) ? raw.layout : {};
  const kind = raw.kind === 'test' ? 'test' : 'generator';
  const ws: Worksheet = {
    ...base,
    kind,
    title: str(raw.title, base.title).slice(0, 200),
    subtitle: str(raw.subtitle).slice(0, 200),
    header: {
      name: header.name !== false,
      date: header.date !== false,
      period: header.period !== false,
      score: header.score === true,
    },
    layout: {
      columns: layout.columns === 1 || layout.columns === 3 ? layout.columns : 2,
      spacing: (['none', 'small', 'medium', 'large', 'xlarge'] as const).find((s) => s === layout.spacing) ?? 'medium',
      paper: layout.paper === 'a4' ? 'a4' : 'letter',
      fontSize: (['small', 'normal', 'large'] as const).find((s) => s === layout.fontSize) ?? 'normal',
      footer: layout.footer !== false,
    },
    // Files from before page styles existed get the classic look.
    branding: sanitizeBranding(raw.branding),
    sections: [],
  };
  if (kind === 'test') ws.test = sanitizeTestSettings(raw.test);
  const sections = Array.isArray(raw.sections) ? raw.sections : [];
  for (const s of sections) {
    if (!isObj(s)) continue;
    if (kind === 'test') {
      const problems = (Array.isArray(s.problems) ? s.problems : []).filter(isObj).slice(0, MAX_TEST_ITEMS_PER_SECTION).map(sanitizeQuestion);
      ws.sections.push(
        createTestSection({
          id: str(s.id).slice(0, 40) || Math.random().toString(36).slice(2),
          topicId: CUSTOM_TOPIC,
          title: str(s.title).slice(0, 200),
          instruction: str(s.instruction).slice(0, 1000),
          count: problems.length,
          problems,
        }),
      );
      continue;
    }
    const topic = getTopic(str(s.topicId));
    if (!topic) {
      warnings.push(`Skipped a section with an unknown topic (“${str(s.topicId, '?')}”).`);
      continue;
    }
    const problems = (Array.isArray(s.problems) ? s.problems : [])
      .filter(isObj)
      .slice(0, MAX_PROBLEMS_PER_SECTION)
      .map((p) => sanitizeProblem(p));
    const section: Section = {
      id: str(s.id) || Math.random().toString(36).slice(2),
      topicId: topic.id,
      count: problems.length,
      difficulty: DIFFICULTIES.find((d) => d === s.difficulty) ?? 'medium',
      format: s.format === 'mc' && topic.multipleChoice ? 'mc' : 'free',
      options: isObj(s.options) ? (s.options as Section['options']) : {},
      instruction: str(s.instruction, topic.title),
      problems,
    };
    if (s.customInstruction === true) section.customInstruction = true;
    ws.sections.push(section);
  }
  return { worksheet: ws, warnings };
}
