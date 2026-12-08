/**
 * Test builder: document model, question types, versions, JSON files,
 * LaTeX export, page style (branding) and the protected OpenInfinite mark.
 */
import katex from 'katex';
import 'katex/contrib/mhchem';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { contrastOnWhite, defaultBranding, isClassic, pageColors, readableOnWhite, sanitizeBranding, type Branding } from '../src/engine/branding';
import { worksheetFromJson, worksheetToJson } from '../src/engine/export/json';
import { usesMhchem, worksheetToLatex } from '../src/engine/export/latex';
import { insertSnippet, SNIPPET_GROUPS, SUBJECT_PRESETS } from '../src/engine/subjects';
import {
  answerText,
  blankAnswers,
  changeType,
  createTestSection,
  CUSTOM_TOPIC,
  duplicateQuestion,
  emptyTest,
  mathBlanks,
  matchKey,
  newQuestion,
  parseBlanks,
  presentWorksheet,
  QUESTION_TYPES,
  starterTest,
  totalPoints,
} from '../src/engine/test';
import { emptyWorksheet, numbered, regenerateAll, type ProblemInstance, type Worksheet } from '../src/engine/worksheet';
import { brandingStyle, OPENINFINITE_MARK, PageFooter } from '../src/components/worksheet/Worksheet';
import { appReducer, areaFromHash, reducer, starterWorksheet, worksheetReducer, type AppState, type State } from '../src/state/store';
import { listLibrary, loadCurrent, saveCurrent, saveToLibrary } from '../src/state/storage';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

/** A test with one question of every type in two subjects. */
function fullTest(): Worksheet {
  const ws = emptyTest(4242);
  const math = createTestSection({
    title: 'Part A — Math',
    instruction: 'Answer every question.',
    problems: [
      newQuestion('info', 'math', { question: 'Show all work.' }),
      newQuestion('mc', 'math', { question: 'What is $\\frac{1}{2} + \\frac{1}{4}$?', choices: ['$\\frac{3}{4}$', '$\\frac{2}{6}$', '$1$', 'All of the above'], correct: 0, explanation: 'Common denominators.' }),
      newQuestion('tf', 'math', { question: '$\\pi > 3$', correct: 0 }),
      newQuestion('short', 'math', { question: 'Simplify $\\frac{2}{4}$.', answer: '$\\frac{1}{2}$', lines: 2, points: 2 }),
      newQuestion('fill', 'math', { question: 'Half of $10$ is [[$5$]] and $x + [[3]] = 5$.' }),
      newQuestion('match', 'math', { question: 'Match.', pairs: [{ left: '$2^3$', right: '$8$' }, { left: '$\\sqrt{9}$', right: '$3$' }, { left: '', right: '$7$' }] }),
      newQuestion('essay', 'math', { question: 'Explain.', lines: 6 }),
    ],
  });
  const science = createTestSection({
    title: 'Part B — Science',
    problems: [
      newQuestion('info', 'science', { infoStyle: 'passage', title: 'Reading', lineNumbers: true, question: 'one\ntwo\nthree\nfour\nfive $\\ce{H2O}$\nsix\nseven' }),
      newQuestion('mc', 'science', { question: 'Which is water?', choices: ['$\\ce{H2O}$', '$\\ce{CO2}$'], correct: 0 }),
      newQuestion('tf', 'science', { question: 'Salt is $\\ce{NaCl}$.', correct: 0 }),
      newQuestion('short', 'science', { question: 'Write the reaction.', answer: '$\\ce{2H2 + O2 -> 2H2O}$' }),
      newQuestion('fill', 'science', { question: 'Balance: [[2]] $\\ce{H2}$ + $\\ce{O2}$ $\\ce{->}$ [[2]] $\\ce{H2O}$' }),
      newQuestion('match', 'science', { question: 'Match.', pairs: [{ left: '$\\ce{CO2}$', right: 'carbon dioxide' }, { left: '$\\ce{CH4}$', right: 'methane' }] }),
      newQuestion('essay', 'science', { question: 'Discuss.', answer: 'Mentions energy.', image: { src: PNG, w: 1, h: 1, alt: 'A dot', size: 'small' } }),
      newQuestion('info', 'science', { infoStyle: 'heading', question: 'The end' }),
    ],
  });
  return { ...ws, sections: [math, science] };
}

const q = (ws: Worksheet, s: number, i: number) => ws.sections[s]!.problems[i]!;

describe('test model', () => {
  it('creates consistent questions of every type', () => {
    for (const { id } of QUESTION_TYPES) {
      const p = newQuestion(id);
      expect(p.type).toBe(id);
      if (id === 'mc') expect(p.choices).toHaveLength(4);
      if (id === 'tf') expect(p.choices).toEqual(['True', 'False']);
      if (id === 'match') expect(p.pairs!.length).toBeGreaterThan(0);
      if (id === 'info') expect(p.points).toBeUndefined();
      else expect(p.points).toBeGreaterThan(0);
    }
  });

  it('keeps the text, image and points when the type changes', () => {
    const p = newQuestion('mc', 'math', { question: 'Q', points: 3, explanation: 'E' });
    const s = changeType(p, 'short');
    expect(s).toMatchObject({ uid: p.uid, type: 'short', question: 'Q', points: 3, explanation: 'E' });
    expect(s.choices).toBeUndefined();
    expect(changeType(s, 'info').points).toBeUndefined();
  });

  it('numbers questions but not info blocks, and totals the points', () => {
    const ws = fullTest();
    const nums = numbered(ws).map((x) => x.number);
    expect(nums.slice(0, 3)).toEqual([0, 1, 2]);
    expect(Math.max(...nums)).toBe(12);
    expect(totalPoints(ws)).toBe(ws.sections.flatMap((s) => s.problems).reduce((t, p) => t + (p.points ?? 0), 0));
  });

  it('adds, edits, duplicates, moves and deletes questions', () => {
    let ws = fullTest();
    const [a, b] = ws.sections;
    const added = newQuestion('short', 'math');
    ws = worksheetReducer(ws, { type: 'addQuestion', sectionId: a!.id, question: added, afterUid: q(ws, 0, 0).uid });
    expect(q(ws, 0, 1).uid).toBe(added.uid);
    ws = worksheetReducer(ws, { type: 'updateQuestion', sectionId: a!.id, uid: added.uid, patch: { question: 'New', lines: 99 } });
    expect(q(ws, 0, 1)).toMatchObject({ question: 'New', lines: 30 });
    ws = worksheetReducer(ws, { type: 'addQuestion', sectionId: a!.id, question: duplicateQuestion(q(ws, 0, 1)), afterUid: added.uid });
    expect(q(ws, 0, 2).question).toBe('New');
    expect(q(ws, 0, 2).uid).not.toBe(added.uid);
    // move within the section and into the next one
    ws = worksheetReducer(ws, { type: 'moveQuestion', sectionId: a!.id, uid: added.uid, index: 0 });
    expect(q(ws, 0, 0).uid).toBe(added.uid);
    ws = worksheetReducer(ws, { type: 'moveQuestion', sectionId: a!.id, uid: added.uid, toSectionId: b!.id, index: 1 });
    expect(q(ws, 1, 1).uid).toBe(added.uid);
    expect(ws.sections[1]!.count).toBe(ws.sections[1]!.problems.length);
    ws = worksheetReducer(ws, { type: 'deleteQuestion', sectionId: b!.id, uid: added.uid });
    expect(ws.sections[1]!.problems.some((p) => p.uid === added.uid)).toBe(false);
    // a section may become empty
    for (const p of ws.sections[1]!.problems) ws = worksheetReducer(ws, { type: 'deleteQuestion', sectionId: b!.id, uid: p.uid });
    expect(ws.sections[1]!.problems).toEqual([]);
  });

  it('keeps multiple-choice answers in range when choices are removed', () => {
    let ws = fullTest();
    const s = ws.sections[0]!;
    const mc = q(ws, 0, 1);
    ws = worksheetReducer(ws, { type: 'updateQuestion', sectionId: s.id, uid: mc.uid, patch: { choices: ['x'], correct: 5 } });
    expect(q(ws, 0, 1).choices).toEqual(['x', '']);
    expect(q(ws, 0, 1).correct).toBe(0);
  });

  it('is untouched by generator operations', () => {
    const ws = fullTest();
    const r = regenerateAll(ws, 7);
    expect(r.sections).toEqual(ws.sections);
    expect(ws.sections.every((s) => s.topicId === CUSTOM_TOPIC)).toBe(true);
  });

  it('coalesces typing into one undo step', () => {
    const ws = fullTest();
    const s = ws.sections[0]!;
    const p = q(ws, 0, 3);
    let st: State = { ws, view: { mode: 'student', showSteps: true }, past: [], future: [] };
    for (const text of ['S', 'So', 'Sol', 'Solv']) st = reducer(st, { type: 'updateQuestion', sectionId: s.id, uid: p.uid, patch: { question: text } });
    expect(st.past).toHaveLength(1);
    st = reducer(st, { type: 'updateQuestion', sectionId: s.id, uid: p.uid, patch: { answer: '1' } });
    expect(st.past).toHaveLength(2);
    st = reducer(reducer(st, { type: 'undo' }), { type: 'undo' });
    expect(st.ws).toBe(ws);
  });
});

describe('areas', () => {
  const app = (): AppState => ({
    area: 'generator',
    view: { mode: 'student', showSteps: true },
    docs: { generator: { ws: starterWorksheet(), past: [], future: [] }, builder: { ws: starterTest(), past: [], future: [] } },
  });

  it('keeps a document and history per area', () => {
    let a = app();
    const gen = a.docs.generator.ws;
    a = appReducer(a, { type: 'setArea', area: 'builder' });
    a = appReducer(a, { type: 'meta', title: 'Quiz 1' });
    expect(a.docs.builder.ws.title).toBe('Quiz 1');
    expect(a.docs.generator.ws).toBe(gen);
    a = appReducer(a, { type: 'setArea', area: 'generator' });
    a = appReducer(a, { type: 'undo' });
    expect(a.docs.builder.ws.title).toBe('Quiz 1');
  });

  it('opens a saved test in the test builder', () => {
    let a = app();
    a = appReducer(a, { type: 'load', worksheet: fullTest() });
    expect(a.area).toBe('builder');
    expect(a.docs.builder.ws.sections).toHaveLength(2);
    a = appReducer(a, { type: 'load', worksheet: emptyWorksheet() });
    expect(a.area).toBe('generator');
  });

  it('reads deep links', () => {
    expect(areaFromHash('#/builder')).toBe('builder');
    expect(areaFromHash('#/generator')).toBe('generator');
    expect(areaFromHash('#builder')).toBe('builder');
    expect(areaFromHash('')).toBeNull();
    expect(areaFromHash('#/nope')).toBeNull();
  });
});

describe('fill in the blank', () => {
  it('finds keyed blanks and plain blanks outside math', () => {
    expect(parseBlanks('A [[cat]] sat on ____ mat $[[x]]$.')).toEqual([
      { kind: 'text', value: 'A ' },
      { kind: 'blank', answer: 'cat', size: expect.any(Number) },
      { kind: 'text', value: ' sat on ' },
      { kind: 'blank', answer: null, size: expect.any(Number) },
      { kind: 'text', value: ' mat $[[x]]$.' },
    ]);
    expect(blankAnswers('A [[cat]] and $y = [[2x]]$')).toEqual(['cat', '$2x$']);
  });

  it('turns math blanks into gaps or coloured answers that KaTeX can render', () => {
    const student = mathBlanks('x + [[3]] = 5', false, '#c62828');
    const key = mathBlanks('x + [[3]] = 5', true, '#c62828');
    expect(student).toBe('x + \\underline{\\hphantom{3}\\hspace{1.2em}} = 5');
    expect(key).toContain('\\textcolor{#c62828}{3}');
    for (const tex of [student, key]) expect(katex.renderToString(tex, { throwOnError: true })).toContain('katex');
  });
});

describe('versions and shuffling', () => {
  it('prints version A in the authored order', () => {
    const ws = fullTest();
    expect(presentWorksheet(ws).sections.map((s) => s.problems.map((p) => p.uid))).toEqual(ws.sections.map((s) => s.problems.map((p) => p.uid)));
    expect(presentWorksheet(ws).sections[0]!.problems[1]!.choices).toEqual(q(ws, 0, 1).choices);
  });

  it('shuffles choices deterministically and keeps the key right', () => {
    let ws = fullTest();
    ws = worksheetReducer(ws, { type: 'test', patch: { version: 'B' } });
    const a = presentWorksheet(ws);
    const b = presentWorksheet(ws);
    expect(a).toEqual(b);
    const orig = q(ws, 0, 1);
    const shown = a.sections.flatMap((s) => s.problems).find((p) => p.uid === orig.uid)!;
    expect(shown.choices![shown.correct!]).toBe(orig.choices![orig.correct!]);
    expect([...shown.choices!].sort()).toEqual([...orig.choices!].sort());
    // "All of the above" stays last
    expect(shown.choices![3]).toBe('All of the above');
  });

  it('shuffles question order in versions B–D but keeps passages and headings in place', () => {
    let ws = fullTest();
    ws = worksheetReducer(ws, { type: 'test', patch: { version: 'C', shuffleQuestions: true } });
    const shown = presentWorksheet(ws);
    for (let s = 0; s < ws.sections.length; s++) {
      const before = ws.sections[s]!.problems;
      const after = shown.sections[s]!.problems;
      expect(after.map((p) => p.uid).sort()).toEqual(before.map((p) => p.uid).sort());
      before.forEach((p, i) => p.type === 'info' && expect(after[i]!.uid).toBe(p.uid));
    }
    const off = presentWorksheet(worksheetReducer(ws, { type: 'test', patch: { shuffleQuestions: false } }));
    expect(off.sections[0]!.problems.map((p) => p.uid)).toEqual(ws.sections[0]!.problems.map((p) => p.uid));
  });

  it('builds a matching key that follows the printed order', () => {
    const ws = fullTest();
    const m = presentWorksheet(ws).sections[0]!.problems[5]!;
    const key = matchKey(m);
    const order = m.matchOrder!;
    for (const [pairIndex, letter] of key) expect(order[letter.charCodeAt(0) - 65]).toBe(pairIndex);
    expect(answerText(m)).toMatch(/^1–[A-C], 2–[A-C]$/);
  });
});

describe('test files (JSON)', () => {
  it('round-trips a test with every question type, an image and branding', () => {
    const ws: Worksheet = { ...fullTest(), branding: { ...defaultBranding(), org: 'Lincoln High', accent: '#0b6e4f', logo: { src: PNG, w: 1, h: 1 }, footerText: '© Lincoln' } };
    const { worksheet, warnings } = worksheetFromJson(worksheetToJson(ws));
    expect(warnings).toEqual([]);
    expect(worksheet).toEqual(JSON.parse(worksheetToJson(ws)));
    expect(worksheet.kind).toBe('test');
    expect(worksheetToJson(presentWorksheet(ws))).not.toContain('matchOrder');
  });

  it('sanitises the new fields', () => {
    const raw = JSON.parse(worksheetToJson(fullTest()));
    const p0 = raw.sections[0].problems;
    p0[1].choices = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    p0[1].correct = 7;
    p0[1].onclick = 'alert(1)';
    p0[2].type = 'bogus';
    p0[3].points = 1e9;
    p0[3].lines = -4;
    p0[6].image = { src: 'data:image/svg+xml;base64,PHN2Zz4=', w: 10, h: 10, alt: 'x' };
    p0[5].pairs = 'nope';
    raw.sections[0].topicId = 'alg1.factoring';
    raw.test = { subject: 'alchemy', version: 'Z', showPoints: 'yes' };
    raw.branding = { org: 'x'.repeat(500), accent: 'red', font: 'comic', headerLines: 'a\nb\nc\nd\ne', logo: { src: 'https://example.com/logo.png', w: 10, h: 10 }, border: 'neon' };
    const { worksheet: ws } = worksheetFromJson(JSON.stringify(raw));
    const s0 = ws.sections[0]!;
    expect(s0.topicId).toBe(CUSTOM_TOPIC);
    expect(s0.problems[1]!.choices).toHaveLength(6);
    expect(s0.problems[1]!.correct).toBe(0);
    expect(s0.problems[1]).not.toHaveProperty('onclick');
    expect(s0.problems[2]!.type).toBe('short');
    expect(s0.problems[3]!.points).toBe(1000);
    expect(s0.problems[3]!.lines).toBe(0);
    expect(s0.problems[6]!.image).toBeUndefined();
    expect(s0.problems[5]!.pairs).toHaveLength(1);
    expect(ws.test).toEqual({ subject: 'math', version: 'A', showPoints: true, shuffleQuestions: true });
    expect(ws.branding.org).toHaveLength(120);
    expect(ws.branding.accent).toBe('');
    expect(ws.branding.font).toBe('sans');
    expect(ws.branding.border).toBe('none');
    expect(ws.branding.headerLines.split('\n')).toHaveLength(3);
    expect(ws.branding.logo).toBeUndefined();
  });

  it('migrates worksheets saved before the test builder', () => {
    const old = JSON.parse(worksheetToJson(starterWorksheet()));
    delete old.kind;
    delete old.branding;
    const { worksheet, warnings } = worksheetFromJson(JSON.stringify(old));
    expect(warnings).toEqual([]);
    expect(worksheet.kind).toBe('generator');
    expect(worksheet.branding).toEqual(defaultBranding());
    expect(worksheet.test).toBeUndefined();
    expect(worksheet.sections.map((s) => s.problems.length)).toEqual([8, 6]);
  });
});

describe('browser storage', () => {
  beforeEach(() => {
    const data = new Map<string, string>();
    (globalThis as { localStorage?: Storage }).localStorage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
      clear: () => data.clear(),
      key: () => null,
      length: 0,
    };
  });

  it('autosaves each area separately and lists both kinds in the library', () => {
    const test = fullTest();
    const gen = starterWorksheet();
    saveCurrent(test);
    saveCurrent(gen);
    expect(loadCurrent('builder')?.title).toBe(test.title);
    expect(loadCurrent('generator')?.kind).toBe('generator');
    saveToLibrary('Quiz', test);
    saveToLibrary('Practice', gen);
    // an entry saved by an older version (no kind)
    const list = JSON.parse(localStorage.getItem('openinfinite:v1:library')!);
    delete list[1].kind;
    localStorage.setItem('openinfinite:v1:library', JSON.stringify(list));
    expect(listLibrary().map((e) => [e.name, e.kind, e.problemCount])).toEqual([
      ['Practice', 'generator', 14],
      ['Quiz', 'test', 12],
    ]);
  });
});

describe('LaTeX export of tests', () => {
  const tex = worksheetToLatex(fullTest(), { worksheet: true, answerKey: true, steps: true });

  it('is a complete document with mhchem when chemistry is used', () => {
    expect(tex).toMatch(/^% Generated by OpenInfinite \(client-side test builder\)/);
    expect(tex).toContain('\\usepackage[version=4]{mhchem}');
    expect(tex.trim().endsWith('\\end{document}')).toBe(true);
    expect((tex.match(/\\begin\{minipage\}/g) ?? []).length).toBe((tex.match(/\\end\{minipage\}/g) ?? []).length);
    expect((tex.match(/\\begin\{enumerate\}/g) ?? []).length).toBe((tex.match(/\\end\{enumerate\}/g) ?? []).length);
    const plain = emptyTest();
    plain.sections[0]!.problems.push(newQuestion('short', 'math', { question: '$x^2$' }));
    expect(usesMhchem(plain)).toBe(false);
    expect(worksheetToLatex(plain, { worksheet: true, answerKey: false, steps: false })).not.toContain('mhchem');
  });

  it('exports every question type', () => {
    expect(tex).toContain('A)~$\\frac{3}{4}$\\quad B)~$\\frac{2}{6}$'); // multiple choice
    expect(tex).toContain('True \\qquad False'); // true / false
    expect(tex).toContain('\\answerlines{2}'); // short answer
    expect(tex).toContain('\\answerlines{6}'); // essay
    expect(tex).toMatch(/Half of \$10\$ is \\underline\{\\hspace\{[\d.]+em\}\}/); // fill in the blank
    expect(tex).toContain('$x + \\underline{\\hphantom{3}\\hspace{1.2em}} = 5$');
    expect(tex).toContain('\\rule{2em}{0.4pt}~1.~$2^3$'); // matching
    expect(tex).toContain('\\item[] Show all work.'); // instructions
    expect(tex).toContain('\\textbf{Reading}'); // passage
    expect(tex).toContain('\\llap{\\scriptsize 5\\quad}five $\\ce{H2O}$');
    expect(tex).toContain('{\\large\\bfseries\\color{oirule} The end}'); // heading
    expect(tex).toContain('[Image: A dot]');
    expect(tex).toContain('\\hfill{\\small(2 pts)}');
    // answer key
    expect(tex).toContain('\\item {\\color{oikey}A)~$\\frac{3}{4}$\\par{\\footnotesize\\itshape Common denominators.}}');
    expect(tex).toContain('\\underline{\\textcolor{oikey}{$5$}}');
    expect(tex).toContain('\\underline{\\textcolor{oikey}{3}}');
    expect(tex).toContain('\\item {\\color{oikey}$\\ce{2H2 + O2 -> 2H2O}$}');
    expect(tex).toMatch(/\\item \{\\color\{oikey\}1–[AB], 2–[AB]\}/);
    expect(tex).toContain('Answers will vary.');
    expect(tex).toContain('Mentions energy.');
  });

  it('keeps the classic generator export unchanged', () => {
    const t = worksheetToLatex(starterWorksheet(), { worksheet: true, answerKey: true, steps: false });
    expect(t).toMatch(/^% Generated by OpenInfinite \(client-side math worksheet generator\)/);
    expect(t).not.toContain('xcolor');
    expect(t).not.toContain('fancyhdr');
    expect(t).toContain('\\begin{center}\n{\\Large\\bfseries Algebra Practice}');
    expect(t).toContain('\\pagestyle{plain}');
  });

  it('applies branding as far as LaTeX allows', () => {
    const b: Branding = { ...defaultBranding(), org: 'Lincoln High', headerLines: 'Room 214', accent: '#0b6e4f', font: 'serif', titleSize: 'xlarge', titleAlign: 'left', border: 'double', footerText: '© Lincoln — Unit 3' };
    const t = worksheetToLatex({ ...starterWorksheet(), branding: b }, { worksheet: true, answerKey: false, steps: false });
    expect(t).toContain('{\\large\\bfseries Lincoln High}\\\\\n{\\small Room 214}');
    expect(t).toContain(`\\definecolor{oirule}{HTML}{${pageColors(b).rule.slice(1).toUpperCase()}}`);
    expect(t).toContain('\\usepackage{mathptmx}');
    expect(t).toContain('\\begin{flushleft}\n{\\huge\\bfseries Algebra Practice}');
    expect(t).toContain('\\AddToShipoutPictureBG');
    expect(t).toContain('\\fancyfoot[L]{\\small © Lincoln --- Unit 3}'.replace(' --- ', ' — '));
    expect(t).toContain('\\pagestyle{fancy}');
  });
});

describe('page style (branding)', () => {
  it('defaults to the classic look', () => {
    expect(isClassic(defaultBranding())).toBe(true);
    expect(pageColors(defaultBranding())).toMatchObject({ rule: '#000000', key: '#c62828' });
    expect(emptyWorksheet().branding).toEqual(defaultBranding());
  });

  it('darkens light accents until answers are readable', () => {
    for (const c of ['#ffff00', '#9be7ff', '#ffffff', '#0b6e4f', '#ff7f50']) {
      const { key, rule } = pageColors({ ...defaultBranding(), accent: c });
      expect(contrastOnWhite(key)).toBeGreaterThanOrEqual(4.5);
      expect(contrastOnWhite(rule)).toBeGreaterThanOrEqual(3);
    }
    expect(readableOnWhite('#0b6e4f')).toBe('#0b6e4f');
  });

  it('sanitises stored defaults', () => {
    expect(sanitizeBranding(null)).toEqual(defaultBranding());
    expect(sanitizeBranding({ accent: '#ABCDEF', logo: { src: PNG, w: 3, h: 2 } })).toMatchObject({ accent: '#abcdef', logo: { src: PNG, w: 3, h: 2 } });
  });
});

describe('the OpenInfinite mark', () => {
  const MARK = '<span class="ws-footer-brand">Made with OpenInfinite</span>';
  const footer = (left: string) => renderToStaticMarkup(createElement(PageFooter, { left, page: 1, pages: 2 }));
  const css = readFileSync(new URL('../src/styles/worksheet.css', import.meta.url), 'utf8');
  const allCss = ['worksheet.css', 'app.css', 'print.css'].map((f) => readFileSync(new URL(`../src/styles/${f}`, import.meta.url), 'utf8')).join('\n');

  it('is the last item of every page footer, whatever the footer text', () => {
    expect(OPENINFINITE_MARK).toBe('Made with OpenInfinite');
    for (const left of ['Algebra Practice', '© Lincoln High — Unit 3 Test', 'x'.repeat(300), '<b>Made with something else</b>', '']) {
      const html = footer(left);
      expect(html.endsWith(`${MARK}</footer>`)).toBe(true);
      expect(html.split('ws-footer-brand')).toHaveLength(2);
      expect(html.indexOf(MARK)).toBeGreaterThan(html.indexOf('Page 1 of 2'));
    }
  });

  it('has a fixed style that page styles cannot reach', () => {
    const rules = [...allCss.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter(([, sel]) => sel!.includes('ws-footer-brand'));
    expect(rules).toHaveLength(1);
    const body = rules[0]![2]!;
    expect(body).toMatch(/color:\s*#888;/);
    expect(body).toMatch(/font-size:\s*10px;/);
    expect(body).toMatch(/font-family:\s*'Helvetica Neue', Helvetica, Arial/);
    expect(body).toMatch(/white-space:\s*nowrap/);
    expect(body).not.toContain('var(');
    // the footer itself does not inherit the page style's font or spacing
    const footerRule = [...css.matchAll(/(^|\n)\.ws-footer \{([^}]*)\}/g)][0]![2]!;
    expect(footerRule).toMatch(/font-family:\s*var\(--ws-sans\)/);
    expect(footerRule).toMatch(/letter-spacing:\s*normal/);
    // --ws-sans is only defined once, on .ws-doc
    expect((allCss.match(/--ws-sans:/g) ?? []).length).toBe(1);
    // branding only sets custom properties and classes that never mention the footer
    for (const accent of ['', '#ff0000']) {
      const { className, style } = brandingStyle({ ...defaultBranding(), accent, font: 'dyslexic' });
      expect(Object.keys(style).every((k) => k.startsWith('--'))).toBe(true);
      for (const cls of className.split(' ')) {
        const sel = [...allCss.matchAll(/([^{}]+)\{/g)].map((m) => m[1]!).filter((s) => s.includes(`.${cls}`));
        expect(sel.every((s) => !s.includes('footer'))).toBe(true);
      }
    }
  });

  it('is shown by the same component in preview, print and PDF', () => {
    // Preview (App), print and PDF (RenderStage) all render WorksheetDocument, whose pages end in PageFooter.
    const doc = readFileSync(new URL('../src/components/worksheet/Worksheet.tsx', import.meta.url), 'utf8');
    expect(doc).toContain('{ws.layout.footer && <PageFooter left={footerLeft} page={i + 1} pages={pages.length} />}');
    const stage = readFileSync(new URL('../src/components/RenderStage.tsx', import.meta.url), 'utf8');
    const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
    expect(stage).toContain('<WorksheetDocument');
    expect(app).toContain('<WorksheetDocument');
  });
});

describe('subjects', () => {
  it('renders every palette symbol with KaTeX (including mhchem)', () => {
    for (const g of Object.values(SNIPPET_GROUPS))
      for (const s of g.snippets)
        if (s.label.startsWith('$')) expect(katex.renderToString(s.label.slice(1, -1), { throwOnError: true, strict: 'ignore' }), s.title).not.toContain('katex-error');
    expect(katex.renderToString('\\ce{2H2 + O2 -> 2H2O}', { throwOnError: true })).toContain('katex');
  });

  it('inserts snippets in or out of math', () => {
    expect(insertSnippet('Find ', 5, 5, { insert: '\\frac{‸}{}', math: true })).toEqual({ value: 'Find $\\frac{}{}$', caret: 12 });
    expect(insertSnippet('$x$ and $y', 10, 10, { insert: '^{‸}', math: true })).toEqual({ value: '$x$ and $y^{}', caret: 12 });
    expect(insertSnippet('The cat', 4, 7, { insert: '[[‸]]' })).toEqual({ value: 'The [[cat]]', caret: 9 });
  });

  it('has templates that build valid questions in all four subjects', () => {
    expect(Object.keys(SUBJECT_PRESETS)).toEqual(['math', 'ela', 'science', 'social']);
    for (const preset of Object.values(SUBJECT_PRESETS)) {
      expect(preset.templates.length).toBeGreaterThan(1);
      for (const t of preset.templates) {
        const p: ProblemInstance = newQuestion(t.type, preset.id, structuredClone(t.patch));
        expect(p.type).toBe(t.type);
        for (const text of [p.question, ...(p.choices ?? [])])
          for (const m of text.matchAll(/\$([^$]+)\$/g)) expect(katex.renderToString(mathBlanks(m[1]!, true, '#000'), { throwOnError: true, strict: 'ignore' })).toContain('katex');
      }
    }
  });
});
