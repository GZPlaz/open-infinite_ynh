/**
 * Subject presets for the test builder: the snippet palette shown above
 * every text field and a few question templates. Any question type works in
 * any subject; a preset only changes defaults and shortcuts.
 */
import type { ProblemInstance, QuestionType, Spacing, TestSubject } from './worksheet';

/**
 * A palette entry. `insert` may contain `‸` where the cursor goes. With
 * `math: true` the snippet is LaTeX: it is wrapped in `$…$` unless the cursor
 * is already inside math.
 */
export interface Snippet {
  /** Button face (rich text: `$…$` is rendered with KaTeX). */
  label: string;
  title: string;
  insert: string;
  math?: boolean;
}

export interface SnippetGroup {
  id: string;
  label: string;
  snippets: Snippet[];
}

export interface QuestionTemplate {
  id: string;
  label: string;
  type: QuestionType;
  patch: Partial<ProblemInstance>;
}

export interface SubjectPreset {
  id: TestSubject;
  label: string;
  /** Palette groups shown by default; the math group can always be opened. */
  groups: string[];
  /** Work space under each question for a new test in this subject. */
  spacing: Spacing;
  templates: QuestionTemplate[];
  /** Placeholder examples for the question box. */
  placeholder: string;
}

const m = (label: string, title: string, insert: string): Snippet => ({ label: `$${label}$`, title, insert, math: true });
const t = (label: string, title: string, insert = label): Snippet => ({ label, title, insert });

export const SNIPPET_GROUPS: Record<string, SnippetGroup> = {
  math: {
    id: 'math',
    label: 'Math',
    snippets: [
      { label: '$x$', title: 'Math (LaTeX between dollar signs)', insert: '‸', math: true },
      m('\\frac{a}{b}', 'Fraction', '\\frac{‸}{}'),
      m('x^{n}', 'Exponent', '^{‸}'),
      m('x_{n}', 'Subscript', '_{‸}'),
      m('\\sqrt{x}', 'Square root', '\\sqrt{‸}'),
      m('\\sqrt[n]{x}', 'nth root', '\\sqrt[‸]{}'),
      m('\\pi', 'Pi', '\\pi'),
      m('\\le', 'Less than or equal', '\\le '),
      m('\\ge', 'Greater than or equal', '\\ge '),
      m('\\ne', 'Not equal', '\\ne '),
      m('\\approx', 'Approximately', '\\approx '),
      m('\\pm', 'Plus or minus', '\\pm '),
      m('\\times', 'Times', '\\times '),
      m('\\div', 'Divided by', '\\div '),
      m('|x|', 'Absolute value', '\\lvert ‸ \\rvert'),
      m('x^\\circ', 'Degrees', '^\\circ'),
      m('\\infty', 'Infinity', '\\infty'),
      m('\\angle', 'Angle', '\\angle '),
    ],
  },
  greek: {
    id: 'greek',
    label: 'Greek',
    snippets: [
      m('\\alpha', 'alpha', '\\alpha'),
      m('\\beta', 'beta', '\\beta'),
      m('\\gamma', 'gamma', '\\gamma'),
      m('\\theta', 'theta', '\\theta'),
      m('\\lambda', 'lambda', '\\lambda'),
      m('\\mu', 'mu', '\\mu'),
      m('\\sigma', 'sigma', '\\sigma'),
      m('\\Delta', 'Delta', '\\Delta '),
      m('\\Omega', 'Omega', '\\Omega'),
    ],
  },
  science: {
    id: 'science',
    label: 'Science',
    snippets: [
      { label: '$\\ce{H2O}$', title: 'Chemical formula, e.g. \\ce{H2SO4}', insert: '\\ce{‸}', math: true },
      { label: '$\\ce{A -> B}$', title: 'Reaction, e.g. \\ce{2H2 + O2 -> 2H2O}', insert: '\\ce{‸ -> }', math: true },
      { label: '$\\ce{<=>}$', title: 'Equilibrium arrow', insert: '\\ce{<=>}', math: true },
      { label: '$\\ce{Ca^2+}$', title: 'Ion charge, e.g. \\ce{Ca^2+}', insert: '\\ce{‸^{2+}}', math: true },
      m('\\times 10^{n}', 'Scientific notation', '\\times 10^{‸}'),
      { label: '$\\pu{m/s}$', title: 'Units, e.g. \\pu{9.8 m/s^2}', insert: '\\pu{‸}', math: true },
      m('{}^\\circ\\text{C}', 'Degrees Celsius', '^\\circ\\text{C}'),
      m('x_{2}', 'Subscript', '_{‸}'),
      m('x^{2}', 'Superscript', '^{‸}'),
      m('\\Delta', 'Delta (change)', '\\Delta '),
      m('\\lambda', 'Wavelength', '\\lambda'),
      m('\\rightarrow', 'Arrow', '\\rightarrow '),
    ],
  },
  writing: {
    id: 'writing',
    label: 'Text',
    snippets: [
      t('[[ ]]', 'Fill-in blank with its answer: [[answer]]', '[[‸]]'),
      t('“ ”', 'Quotation marks', '“‸”'),
      t('‘ ’', 'Single quotation marks', '‘‸’'),
      t('—', 'Em dash'),
      t('–', 'En dash'),
      t('…', 'Ellipsis'),
      t('¶', 'Paragraph mark'),
      t('é', 'e acute'),
      t('ñ', 'n tilde'),
    ],
  },
  history: {
    id: 'history',
    label: 'Dates & places',
    snippets: [
      t('[[ ]]', 'Fill-in blank with its answer: [[answer]]', '[[‸]]'),
      t('c.', 'circa', 'c. '),
      t('BCE', 'Before Common Era', ' BCE'),
      t('CE', 'Common Era', ' CE'),
      t('°N', 'Latitude north', '°N'),
      t('°W', 'Longitude west', '°W'),
      t('→', 'Arrow'),
      t('“ ”', 'Quotation marks', '“‸”'),
      t('—', 'Em dash'),
      t('…', 'Ellipsis'),
    ],
  },
};

const VOCAB: QuestionTemplate = {
  id: 'vocab',
  label: 'Vocabulary matching',
  type: 'match',
  patch: { question: 'Match each word with its definition.', pairs: Array.from({ length: 5 }, () => ({ left: '', right: '' })), points: 5 },
};

export const SUBJECT_PRESETS: Record<TestSubject, SubjectPreset> = {
  math: {
    id: 'math',
    label: 'Math',
    groups: ['math', 'greek'],
    spacing: 'none',
    placeholder: 'e.g. Solve for $x$: $2x + 3 = 11$',
    templates: [
      { id: 'work', label: 'Show your work', type: 'short', patch: { question: 'Simplify. Show your work.', lines: 0, points: 3 } },
      { id: 'word', label: 'Word problem', type: 'short', patch: { lines: 2, points: 2 } },
      { id: 'graph', label: 'Graph / figure question', type: 'short', patch: { question: 'Use the graph to answer the question.', lines: 2, points: 2 } },
    ],
  },
  ela: {
    id: 'ela',
    label: 'English Language Arts',
    groups: ['writing'],
    spacing: 'none',
    placeholder: 'e.g. What is the main idea of the passage?',
    templates: [
      { id: 'passage', label: 'Reading passage', type: 'info', patch: { infoStyle: 'passage', title: 'Read the passage below.', lineNumbers: true } },
      VOCAB,
      { id: 'essay', label: 'Essay prompt', type: 'essay', patch: { question: 'Write a well-organized essay that answers the prompt. Use evidence from the text.', lines: 16, points: 10 } },
      { id: 'grammar', label: 'Grammar fill-in', type: 'fill', patch: { question: 'Complete the sentence with the correct verb: Yesterday, she [[walked]] to school.' } },
    ],
  },
  science: {
    id: 'science',
    label: 'Science',
    groups: ['science', 'math'],
    spacing: 'none',
    placeholder: 'e.g. What is the chemical formula of water? ($\\ce{H2O}$)',
    templates: [
      { id: 'balance', label: 'Balance an equation', type: 'fill', patch: { question: 'Balance the equation: [[2]] $\\ce{H2}$ + [[1]] $\\ce{O2}$ $\\ce{->}$ [[2]] $\\ce{H2O}$', points: 2 } },
      { id: 'units', label: 'Unit conversion', type: 'short', patch: { question: 'Convert $\\pu{3.5 km}$ to meters.', answer: '$\\pu{3500 m}$', lines: 1 } },
      { id: 'table', label: 'Data table', type: 'info', patch: { infoStyle: 'text', question: 'Use the data table to answer the next questions.\n| Trial | Mass (g) | Volume (mL) |\n| 1 | | |\n| 2 | | |' } },
      { id: 'lab', label: 'Lab diagram question', type: 'short', patch: { question: 'Label the diagram.', lines: 3, points: 3 } },
    ],
  },
  social: {
    id: 'social',
    label: 'Social Studies / History',
    groups: ['history'],
    spacing: 'none',
    placeholder: 'e.g. Why did the colonists object to the Stamp Act?',
    templates: [
      { id: 'source', label: 'Primary source', type: 'info', patch: { infoStyle: 'passage', title: 'Document A', lineNumbers: true } },
      { id: 'timeline', label: 'Timeline matching', type: 'match', patch: { question: 'Match each event with the year it happened.', pairs: Array.from({ length: 5 }, () => ({ left: '', right: '' })), points: 5 } },
      { id: 'map', label: 'Map question', type: 'short', patch: { question: 'Use the map to answer the question.', lines: 2, points: 2 } },
      { ...VOCAB, id: 'terms', label: 'Key terms matching', patch: { ...VOCAB.patch, question: 'Match each term with its description.' } },
    ],
  },
};

/** Insert a snippet into `value` at the selection; returns the new value and caret position. */
export function insertSnippet(value: string, start: number, end: number, s: Pick<Snippet, 'insert' | 'math'>): { value: string; caret: number } {
  const before = value.slice(0, start);
  const after = value.slice(end);
  const selected = value.slice(start, end);
  // inside math when an odd number of unescaped `$` precede the caret
  const dollars = (before.match(/(?<!\\)\$/g) ?? []).length;
  const inMath = dollars % 2 === 1;
  let text = s.insert;
  if (s.math && !inMath) text = `$${text}$`;
  let caret = text.indexOf('‸');
  if (caret < 0) caret = text.length;
  text = text.replace('‸', selected);
  return { value: before + text + after, caret: start + caret + selected.length };
}
