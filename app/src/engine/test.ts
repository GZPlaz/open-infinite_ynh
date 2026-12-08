/**
 * Test builder model: hand-written questions of several types in the same
 * document model as generated worksheets (a Worksheet of kind 'test').
 *
 * Test sections use the reserved topic id `custom`, so every generator
 * operation (sync, regenerate…) leaves them untouched.
 */
import { defaultBranding, type Branding } from './branding';
import { parseRich, richToPlain } from './richtext';
import { hashSeed, randomSeed, Rng } from './rng';
import {
  choiceLetter,
  emptyWorksheet,
  isNumbered,
  uid,
  type MatchPair,
  type ProblemInstance,
  type QuestionType,
  type Section,
  type TestSettings,
  type TestSubject,
  type Worksheet,
} from './worksheet';

export const CUSTOM_TOPIC = 'custom';
export const MAX_TEST_ITEMS_PER_SECTION = 100;
export const MAX_CHOICES = 6;
export const MIN_CHOICES = 2;
export const MAX_PAIRS = 15;
export const MAX_LINES = 30;
export const TF_CHOICES = ['True', 'False'];

export const QUESTION_TYPES: ReadonlyArray<{ id: QuestionType; label: string; help: string }> = [
  { id: 'mc', label: 'Multiple choice', help: '2–6 choices; mark the correct one.' },
  { id: 'tf', label: 'True / False', help: 'Students circle True or False.' },
  { id: 'short', label: 'Short answer', help: 'Answer line(s) under the question.' },
  { id: 'fill', label: 'Fill in the blank', help: 'Type [[answer]] where a blank goes (or ___ for a blank without a key).' },
  { id: 'match', label: 'Matching', help: 'Numbered prompts on the left, lettered answers on the right.' },
  { id: 'essay', label: 'Essay', help: 'Extended response on ruled lines.' },
  { id: 'info', label: 'Text / passage', help: 'Instructions, a heading or a reading passage. Not numbered.' },
];

export function questionTypeLabel(t: QuestionType | undefined): string {
  return QUESTION_TYPES.find((q) => q.id === t)?.label ?? 'Question';
}

export const TEST_SUBJECTS: ReadonlyArray<{ id: TestSubject; label: string }> = [
  { id: 'math', label: 'Math' },
  { id: 'ela', label: 'English Language Arts' },
  { id: 'science', label: 'Science' },
  { id: 'social', label: 'Social Studies / History' },
];

export function defaultTestSettings(subject: TestSubject = 'math'): TestSettings {
  return { subject, showPoints: true, version: 'A', shuffleQuestions: true };
}

/** Sensible per-subject defaults for new questions. */
export const SUBJECT_DEFAULTS: Record<TestSubject, { shortLines: number; essayLines: number; points: number }> = {
  math: { shortLines: 1, essayLines: 8, points: 1 },
  ela: { shortLines: 2, essayLines: 14, points: 1 },
  science: { shortLines: 2, essayLines: 10, points: 1 },
  social: { shortLines: 2, essayLines: 12, points: 1 },
};

// ---------------------------------------------------------------- construction

/** A new, empty question of `type` with the subject's defaults. */
export function newQuestion(type: QuestionType, subject: TestSubject = 'math', patch: Partial<ProblemInstance> = {}): ProblemInstance {
  const d = SUBJECT_DEFAULTS[subject];
  const base: ProblemInstance = { uid: uid(), seed: randomSeed(), type, question: '', answer: '' };
  switch (type) {
    case 'mc':
      Object.assign(base, { choices: ['', '', '', ''], correct: 0, points: d.points });
      break;
    case 'tf':
      Object.assign(base, { choices: [...TF_CHOICES], correct: 0, points: d.points });
      break;
    case 'short':
      Object.assign(base, { lines: d.shortLines, points: d.points });
      break;
    case 'fill':
      Object.assign(base, { points: d.points });
      break;
    case 'match':
      Object.assign(base, {
        pairs: Array.from({ length: 4 }, () => ({ left: '', right: '' })),
        shuffle: true,
        points: 4,
      });
      break;
    case 'essay':
      Object.assign(base, { lines: d.essayLines, points: 10 });
      break;
    case 'info':
      Object.assign(base, { infoStyle: 'text' });
      break;
  }
  return normalizeQuestion({ ...base, ...patch, type });
}

/** Repair a question so its type-specific fields are consistent. */
export function normalizeQuestion(p: ProblemInstance): ProblemInstance {
  const q: ProblemInstance = { ...p };
  const clampLines = (n: number | undefined, fallback: number, min = 0) => Math.max(min, Math.min(MAX_LINES, Math.round(n ?? fallback)));
  if (q.type === 'mc') {
    let choices = (q.choices ?? []).slice(0, MAX_CHOICES);
    while (choices.length < MIN_CHOICES) choices = [...choices, ''];
    q.choices = choices;
    q.correct = q.correct !== undefined && q.correct >= 0 && q.correct < choices.length ? q.correct : 0;
  } else if (q.type === 'tf') {
    q.choices = [...TF_CHOICES];
    q.correct = q.correct === 1 ? 1 : 0;
    delete q.shuffle;
  } else {
    delete q.choices;
    delete q.correct;
  }
  if (q.type === 'match') {
    let pairs = (q.pairs ?? []).slice(0, MAX_PAIRS);
    if (!pairs.length) pairs = [{ left: '', right: '' }];
    q.pairs = pairs;
  } else delete q.pairs;
  if (q.type === 'short') q.lines = clampLines(q.lines, 1);
  else if (q.type === 'essay') q.lines = clampLines(q.lines, 8, 1);
  else delete q.lines;
  if (q.type === 'info') {
    q.infoStyle = q.infoStyle ?? 'text';
    delete q.points;
    delete q.explanation;
  } else {
    delete q.infoStyle;
    delete q.lineNumbers;
    delete q.title;
  }
  if (q.type !== 'mc' && q.type !== 'match') delete q.shuffle;
  if (q.points !== undefined) q.points = clampPoints(q.points);
  if (q.type === 'mc' || q.type === 'tf') q.answer = q.choices![q.correct!] ?? '';
  return q;
}

export function clampPoints(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1000, Math.round(n * 4) / 4));
}

/** Change a question's type, keeping what carries over (text, points, image, explanation). */
export function changeType(p: ProblemInstance, type: QuestionType, subject: TestSubject = 'math'): ProblemInstance {
  if (p.type === type) return p;
  const fresh = newQuestion(type, subject);
  const keep: Partial<ProblemInstance> = { uid: p.uid, seed: p.seed, question: p.question, image: p.image, explanation: p.explanation };
  if (p.points !== undefined && type !== 'info') keep.points = p.points;
  if ((type === 'short' || type === 'essay') && (p.type === 'short' || p.type === 'essay')) keep.answer = p.answer;
  return normalizeQuestion({ ...fresh, ...Object.fromEntries(Object.entries(keep).filter(([, v]) => v !== undefined)) });
}

export function duplicateQuestion(p: ProblemInstance): ProblemInstance {
  return { ...structuredClone(p), uid: uid(), seed: randomSeed() };
}

export function createTestSection(partial: Partial<Section> = {}): Section {
  return {
    id: uid(),
    topicId: CUSTOM_TOPIC,
    difficulty: 'medium',
    format: 'free',
    options: {},
    instruction: '',
    customInstruction: true,
    title: '',
    ...partial,
    problems: partial.problems ?? [],
    count: partial.problems?.length ?? 0,
  };
}

export function isTestSection(s: Section): boolean {
  return s.topicId === CUSTOM_TOPIC;
}

/** A blank test: one empty section. */
export function emptyTest(seed = randomSeed(), branding: Branding = defaultBranding(), subject: TestSubject = 'math'): Worksheet {
  const ws = emptyWorksheet(seed);
  return {
    ...ws,
    kind: 'test',
    title: 'Unit Test',
    branding,
    header: { name: true, date: true, period: true, score: true },
    layout: { ...ws.layout, columns: 1, spacing: 'none' },
    test: defaultTestSettings(subject),
    sections: [createTestSection({ title: 'Part A', instruction: 'Choose the best answer.' })],
  };
}

/** The test shown the first time someone opens the builder: a short sample of each kind of question. */
export function starterTest(branding: Branding = defaultBranding()): Worksheet {
  const ws = emptyTest(undefined, branding);
  const a = ws.sections[0]!;
  const partA: Section = {
    ...a,
    title: 'Part A — Multiple choice',
    count: 2,
    problems: [
      newQuestion('mc', 'math', { question: 'What is $\\frac{1}{2} + \\frac{1}{4}$?', choices: ['$\\frac{2}{6}$', '$\\frac{3}{4}$', '$\\frac{1}{8}$', '$\\frac{2}{4}$'], correct: 1, explanation: 'Rewrite $\\frac{1}{2}$ as $\\frac{2}{4}$, then add: $\\frac{2}{4} + \\frac{1}{4} = \\frac{3}{4}$.' }),
      newQuestion('tf', 'math', { question: 'The square root of $49$ is $7$.', correct: 0 }),
    ],
  };
  const partB = createTestSection({
    title: 'Part B — Short answer',
    instruction: 'Show your work.',
    problems: [
      newQuestion('short', 'math', { question: 'Solve for $x$: $3x - 5 = 16$', answer: '$x = 7$', lines: 2, points: 2 }),
      newQuestion('fill', 'math', { question: 'The area of a circle with radius $r$ is [[$\\pi r^2$]].' }),
    ],
  });
  return { ...ws, title: 'Unit Test', sections: [partA, partB] };
}

// ---------------------------------------------------------------- reading

export function totalPoints(ws: Worksheet): number {
  let t = 0;
  for (const s of ws.sections) for (const p of s.problems) if (p.type && p.type !== 'info') t += p.points ?? 0;
  return Math.round(t * 100) / 100;
}

export function pointsLabel(n: number): string {
  const v = Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
  return `${v} ${n === 1 ? 'pt' : 'pts'}`;
}

export function countQuestions(ws: Worksheet): number {
  return ws.sections.reduce((n, s) => n + s.problems.filter(isNumbered).length, 0);
}

/** Fill-in-the-blank text: `[[answer]]` (keyed blank) or `___` (blank without key), outside `$…$`. */
export type BlankSegment = { kind: 'text'; value: string } | { kind: 'blank'; answer: string | null; size: number };

export function parseBlanks(src: string): BlankSegment[] {
  const out: BlankSegment[] = [];
  let buf = '';
  let inMath = false;
  let i = 0;
  const flush = () => {
    if (buf) out.push({ kind: 'text', value: buf });
    buf = '';
  };
  while (i < src.length) {
    const ch = src[i]!;
    if (ch === '\\' && src[i + 1] === '$') {
      buf += '\\$';
      i += 2;
      continue;
    }
    if (ch === '$') {
      inMath = !inMath;
      buf += ch;
      i++;
      continue;
    }
    if (!inMath && ch === '[' && src[i + 1] === '[') {
      const end = src.indexOf(']]', i + 2);
      if (end >= i + 2 && !src.slice(i + 2, end).includes('\n')) {
        flush();
        const answer = src.slice(i + 2, end).trim();
        out.push({ kind: 'blank', answer: answer || null, size: blankSize(answer) });
        i = end + 2;
        continue;
      }
    }
    if (!inMath && ch === '_' && src[i + 1] === '_' && src[i + 2] === '_') {
      let j = i;
      while (src[j] === '_') j++;
      flush();
      out.push({ kind: 'blank', answer: null, size: Math.max(3, Math.min(20, (j - i) * 0.6)) });
      i = j;
      continue;
    }
    buf += ch;
    i++;
  }
  flush();
  return out;
}

/** Blank width in em: roomy enough for the answer (handwriting is wider than type). */
export function blankSize(answer: string): number {
  const len = richToPlain(answer).length;
  return Math.max(4, Math.min(22, len * 0.62 + 2));
}

/** `[[x]]` inside math: an underlined gap (student) or the answer in the key colour. */
export function mathBlanks(tex: string, key: boolean, color: string): string {
  return tex.replace(/\[\[(.*?)\]\]/g, (_, a: string) => (key ? `\\underline{\\textcolor{${color}}{${a}}}` : `\\underline{\\hphantom{${a}}\\hspace{1.2em}}`));
}

/** Apply `mathBlanks` to every `$…$` segment of rich text. */
export function richMathBlanks(src: string, key: boolean, color: string): string {
  if (!src.includes('[[')) return src;
  return parseRich(src)
    .map((s) => (s.kind === 'math' ? `$${mathBlanks(s.value, key, color)}$` : s.value.replace(/\$/g, '\\$')))
    .join('');
}

/** Keyed blanks of a fill-in question, in order (text and math blanks). */
export function blankAnswers(src: string): string[] {
  const out: string[] = [];
  for (const seg of parseBlanks(src)) {
    if (seg.kind === 'blank') {
      if (seg.answer) out.push(seg.answer);
    } else {
      for (const r of parseRich(seg.value)) if (r.kind === 'math') for (const m of r.value.matchAll(/\[\[(.*?)\]\]/g)) out.push(`$${m[1]}$`);
    }
  }
  return out;
}

/** Left-hand prompts of a matching question (pairs with an empty left side are extra answers). */
export function matchPrompts(p: ProblemInstance): Array<{ pair: MatchPair; index: number }> {
  return (p.pairs ?? []).map((pair, index) => ({ pair, index })).filter(({ pair }) => pair.left.trim() !== '');
}

/** Display order of the right-hand column (indices into `pairs`). */
export function matchOrder(p: ProblemInstance): number[] {
  return p.matchOrder ?? (p.pairs ?? []).map((_, i) => i);
}

/** Correct letter for each left-hand prompt: pairs index → letter. */
export function matchKey(p: ProblemInstance): Map<number, string> {
  const order = matchOrder(p);
  return new Map(order.map((pairIndex, pos) => [pairIndex, choiceLetter(pos)]));
}

/** One-line key for any question type (LaTeX key, summaries). */
export function answerText(p: ProblemInstance): string {
  switch (p.type) {
    case 'mc':
    case 'tf':
      return p.choices && p.correct !== undefined ? p.choices[p.correct] ?? '' : p.answer;
    case 'fill': {
      const blanks = blankAnswers(p.question);
      return blanks.length ? blanks.join('; ') : p.answer;
    }
    case 'match': {
      const key = matchKey(p);
      return matchPrompts(p)
        .map(({ index }, i) => `${i + 1}–${key.get(index)}`)
        .join(', ');
    }
    case 'essay':
      return p.answer.trim() ? p.answer : 'Answers will vary.';
    case 'info':
      return '';
    default:
      return p.answer;
  }
}

// ---------------------------------------------------------------- versions

/** "All of the above"-style last choices keep their place when shuffled. */
const LOCKED_LAST = /^(all|none|both|neither) of (the )?(above|these)\b/i;

function shuffledOrder(n: number, seed: number, lockLast: boolean): number[] {
  const idx = Array.from({ length: n }, (_, i) => i);
  if (n < 2) return idx;
  const rng = new Rng(seed);
  if (lockLast) return [...rng.shuffle(idx.slice(0, -1)), n - 1];
  return rng.shuffle(idx);
}

/**
 * The test as printed: choice order (per-question shuffle, or every multiple-choice
 * question in versions B–D), matching column order, and question order in versions
 * B–D when enabled (shuffled within runs between unnumbered blocks, so a passage
 * stays above its questions). Generator worksheets are returned unchanged.
 */
export function presentWorksheet(ws: Worksheet): Worksheet {
  if (ws.kind !== 'test') return ws;
  const version = ws.test?.version ?? 'A';
  const alt = version !== 'A';
  const sections = ws.sections.map((s) => {
    let problems = s.problems.map((p) => presentQuestion(p, version, alt));
    if (alt && ws.test?.shuffleQuestions) {
      const out: ProblemInstance[] = [];
      let run: ProblemInstance[] = [];
      let r = 0;
      const flush = () => {
        out.push(...new Rng(hashSeed(ws.seed, s.id, version, r++)).shuffle(run));
        run = [];
      };
      for (const p of problems) {
        if (p.type === 'info') {
          flush();
          out.push(p);
        } else run.push(p);
      }
      flush();
      problems = out;
    }
    return problems === s.problems ? s : { ...s, problems };
  });
  return { ...ws, sections };
}

function presentQuestion(p: ProblemInstance, version: string, alt: boolean): ProblemInstance {
  if (p.type === 'mc' && p.choices && p.correct !== undefined && (p.shuffle || alt)) {
    const last = p.choices[p.choices.length - 1] ?? '';
    const order = shuffledOrder(p.choices.length, hashSeed(p.seed, 'choices', version), LOCKED_LAST.test(richToPlain(last).trim()));
    const choices = order.map((i) => p.choices![i]!);
    return { ...p, choices, correct: order.indexOf(p.correct), answer: p.choices[p.correct] ?? '' };
  }
  if (p.type === 'match' && p.pairs) {
    const n = p.pairs.length;
    const order = p.shuffle ? shuffledOrder(n, hashSeed(p.seed, 'match', version), false) : Array.from({ length: n }, (_, i) => i);
    return { ...p, matchOrder: order };
  }
  return p;
}
