/**
 * LaTeX export: a standalone .tex document (amsmath, multicol, TikZ) that
 * mirrors the worksheet, optionally followed by an answer key.
 */
import { isClassic, pageColors, type Branding } from '../branding';
import type { Diagram, DiagramItem, Ink, LabelPos } from '../diagram';
import { getTopic } from '../topics';
import { parseBlocks, parseRich, richToPlain } from '../richtext';
import { answerText, isTestSection, mathBlanks, matchKey, matchOrder, matchPrompts, parseBlanks, pointsLabel, presentWorksheet, totalPoints } from '../test';
import { choiceLetter, SPACING_PX, type ProblemInstance, type Section, type Worksheet } from '../worksheet';

export interface LatexOptions {
  /** Include the student worksheet. */
  worksheet: boolean;
  /** Include an answer key (after the worksheet, if both). */
  answerKey: boolean;
  /** Include worked steps in the answer key. */
  steps: boolean;
}

const TEXT_ESCAPES: Record<string, string> = {
  '\\': '\\textbackslash{}',
  '#': '\\#',
  $: '\\$',
  '%': '\\%',
  '&': '\\&',
  _: '\\_',
  '{': '\\{',
  '}': '\\}',
  '~': '\\textasciitilde{}',
  '^': '\\textasciicircum{}',
  '°': '\\ensuremath{^\\circ}',
  π: '\\ensuremath{\\pi}',
  '×': '\\ensuremath{\\times}',
  '−': '-',
  '≈': '\\ensuremath{\\approx}',
};

export function escapeText(s: string): string {
  return s.replace(/[\\#$%&_{}~^°π×−≈]/g, (c) => TEXT_ESCAPES[c] ?? c);
}

/** Text line breaks (test questions keep them): a blank line starts a paragraph. */
function breaks(tex: string): string {
  return tex.replace(/\n\s*\n+/g, '\\par ').replace(/\n/g, '\\newline ');
}

function inlineToLatex(src: string, keepBreaks = false): string {
  return parseRich(src)
    .map((s) => (s.kind === 'text' ? (keepBreaks ? breaks(escapeText(s.value)) : escapeText(s.value)) : `$${s.value}$`))
    .join('');
}

/** Rich text (text + $math$, `| a | b |` table lines) to LaTeX source. */
export function richToLatex(src: string, keepBreaks = false): string {
  return parseBlocks(src)
    .map((b) => {
      if (b.kind === 'inline') return inlineToLatex(b.text, keepBreaks);
      const n = Math.max(b.header.length, ...b.rows.map((r) => r.length));
      const col = `p{${(0.94 / n).toFixed(3)}\\linewidth}`;
      const row = (cells: string[], bold = false) =>
        `${Array.from({ length: n }, (_, i) => {
          const t = inlineToLatex(cells[i] ?? '');
          return bold && t ? `\\textbf{${t}}` : t;
        }).join(' & ')} \\\\ \\hline`;
      return `{\\small\\renewcommand{\\arraystretch}{1.5}\\begin{tabular}{|${Array(n).fill(col).join('|')}|}\\hline\n${[row(b.header, true), ...b.rows.map((r) => row(r))].join('\n')}\n\\end{tabular}}`;
    })
    .join('\\par ');
}

// ---------------------------------------------------------------- TikZ

const INK: Record<Ink, string> = {
  ink: 'black',
  grid: 'black!22',
  axis: 'black!70',
  accent: 'red!80!black',
  muted: 'black!55',
};

const POS: Record<LabelPos, string> = {
  c: '',
  n: 'above',
  s: 'below',
  e: 'right',
  w: 'left',
  ne: 'above right',
  nw: 'above left',
  se: 'below right',
  sw: 'below left',
};

const f = (x: number) => (Math.abs(x) < 5e-4 ? '0' : x.toFixed(3).replace(/\.?0+$/, ''));
const pt = (p: readonly [number, number]) => `(${f(p[0])},${f(p[1])})`;

function style(it: { ink?: Ink; dash?: boolean; weight?: number }, extra: string[] = []): string {
  const opts = [...extra];
  if (it.ink && it.ink !== 'ink') opts.push(INK[it.ink]);
  if (it.dash) opts.push('dashed');
  opts.push(`line width=${f((it.weight ?? 1) * 0.6)}pt`);
  return `[${opts.join(', ')}]`;
}

function itemToTikz(it: DiagramItem): string {
  switch (it.t) {
    case 'path': {
      const coords = `${it.pts.map(pt).join(' -- ')}${it.closed ? ' -- cycle' : ''}`;
      if (it.fill && it.noStroke) return `\\fill[${INK[it.fill]}, opacity=0.18] ${coords};`;
      if (it.fill) return `\\filldraw${style(it, [`fill=${INK[it.fill]}`, 'fill opacity=0.18'])} ${coords};`;
      return `\\draw${style(it)} ${coords};`;
    }
    case 'circle':
      return `\\draw${style(it)} ${pt(it.c)} circle (${f(it.r)});`;
    case 'ellipse': {
      if (!it.part || it.part === 'full') return `\\draw${style(it)} ${pt(it.c)} ellipse (${f(it.rx)} and ${f(it.ry)});`;
      const [start, end] = it.part === 'upper' ? [0, 180] : [180, 360];
      const from: [number, number] = [it.c[0] + it.rx * Math.cos((start * Math.PI) / 180), it.c[1]];
      return `\\draw${style(it)} ${pt(from)} arc[start angle=${start}, end angle=${end}, x radius=${f(it.rx)}, y radius=${f(it.ry)}];`;
    }
    case 'arc': {
      const from: [number, number] = [it.c[0] + it.r * Math.cos((it.from * Math.PI) / 180), it.c[1] + it.r * Math.sin((it.from * Math.PI) / 180)];
      return `\\draw${style(it)} ${pt(from)} arc[start angle=${f(it.from)}, end angle=${f(it.to)}, radius=${f(it.r)}];`;
    }
    case 'dot':
      return it.open
        ? `\\filldraw[fill=white, draw=${INK[it.ink ?? 'ink']}] ${pt(it.p)} circle (1.8pt);`
        : `\\fill[${INK[it.ink ?? 'ink']}] ${pt(it.p)} circle (1.8pt);`;
    case 'arrow':
      return `\\draw${style(it, [it.both ? '<->' : '->', '>=stealth'])} ${pt(it.from)} -- ${pt(it.to)};`;
    case 'label': {
      const opts = [POS[it.pos], it.small ? 'font=\\scriptsize' : 'font=\\small', it.ink && it.ink !== 'ink' ? INK[it.ink] : '', 'inner sep=1.5pt'].filter(Boolean);
      return `\\node[${opts.join(', ')}] at ${pt(it.p)} {$${it.tex}$};`;
    }
  }
}

export function diagramToTikz(d: Diagram): string {
  const cm = (d.scale * 2.54) / 96;
  const body = d.items.map(itemToTikz).join('\n  ');
  return `\\begin{tikzpicture}[x=${f(cm)}cm, y=${f(cm)}cm, baseline=(current bounding box.north)]\n  ${body}\n\\end{tikzpicture}`;
}

// ---------------------------------------------------------------- document

function problemLatex(p: ProblemInstance, spacingCm: number): string {
  const parts = [richToLatex(p.question)];
  if (p.diagram) parts.push(`\\par\\smallskip ${diagramToTikz(p.diagram)}`);
  if (p.workspace) parts.push(`\\par\\smallskip ${richToLatex(p.workspace)}`);
  if (p.choices) parts.push(`\\par\\smallskip ${p.choices.map((c, i) => `${choiceLetter(i)})~${richToLatex(c)}`).join('\\quad ')}`);
  if (spacingCm > 0) parts.push(`\\par\\vspace{${f(spacingCm)}cm}`);
  return `\\item \\begin{minipage}[t]{\\linewidth}\n${parts.join('\n')}\n\\end{minipage}`;
}

function answerLatex(p: ProblemInstance, steps: boolean): string {
  let s = p.choices && p.correct !== undefined ? `${choiceLetter(p.correct)})~${richToLatex(p.answer)}` : richToLatex(p.answer);
  if (p.answerDiagram) s += `\\par\\smallskip ${diagramToTikz(p.answerDiagram)}`;
  if (steps && p.steps?.length) s += `\n\\begin{itemize}[leftmargin=1.2em, itemsep=0pt, label={}]\\footnotesize\n${p.steps.map((st) => `  \\item ${richToLatex(st)}`).join('\n')}\n\\end{itemize}`;
  return `\\item ${s}`;
}

// ---------------------------------------------------------------- tests

/** Colour names defined in the preamble of documents that use them. */
const KEY = 'oikey';
const RULE = 'oirule';

const tr = (src: string) => richToLatex(src, true);

/** Fill-in-the-blank text: underlined gaps, or the answers on them in the key. */
function fillLatex(src: string, key: boolean): string {
  return parseBlanks(src)
    .map((seg) => {
      if (seg.kind === 'blank') {
        if (key && seg.answer) return `\\underline{\\textcolor{${KEY}}{${inlineToLatex(seg.answer)}}}`;
        return `\\underline{\\hspace{${f(seg.size * 0.9)}em}}`;
      }
      return parseRich(seg.value)
        .map((r) => (r.kind === 'text' ? breaks(escapeText(r.value)) : `$${mathBlanks(r.value, key, KEY)}$`))
        .join('');
    })
    .join('');
}

function imageLatex(p: ProblemInstance): string {
  if (!p.image) return '';
  const alt = p.image.alt.trim() ? escapeText(p.image.alt.trim()) : 'image';
  return `\\par\\smallskip\\fbox{\\parbox[c][2.2cm][c]{0.45\\linewidth}{\\centering\\small [Image: ${alt}]}}`;
}

function linesLatex(n: number): string {
  return n > 0 ? `\\par\\answerlines{${n}}` : '';
}

/** A test question for the student sheet (or, with `key`, the same layout with answers filled in). */
function testQuestionLatex(p: ProblemInstance, showPoints: boolean, spacingCm: number): string {
  const pts = showPoints && p.points ? `\\hfill{\\small(${escapeText(pointsLabel(p.points))})}` : '';
  const q = p.type === 'fill' ? fillLatex(p.question, false) : tr(p.question);
  const parts = [`${q}${pts}`];
  if (p.image) parts.push(imageLatex(p));
  switch (p.type) {
    case 'mc': {
      const long = (p.choices ?? []).some((c) => richToPlain(c).length > 28);
      parts.push(`\\par\\smallskip ${(p.choices ?? []).map((c, i) => `${choiceLetter(i)})~${tr(c)}`).join(long ? '\\\\\n' : '\\quad ')}`);
      break;
    }
    case 'tf':
      parts.push('\\par\\smallskip True \\qquad False');
      break;
    case 'short':
    case 'essay':
      parts.push(linesLatex(p.lines ?? (p.type === 'essay' ? 8 : 1)));
      break;
    case 'match': {
      const prompts = matchPrompts(p);
      const right = matchOrder(p).filter((i) => p.pairs?.[i]?.right.trim());
      const key = matchKey(p);
      const rows = Array.from({ length: Math.max(prompts.length, right.length) }, (_, r) => {
        const l = prompts[r] ? `\\rule{2em}{0.4pt}~${r + 1}.~${tr(prompts[r]!.pair.left)}` : '';
        const rr = right[r] !== undefined ? `${key.get(right[r]!)}.~${tr(p.pairs![right[r]!]!.right)}` : '';
        return `${l} & ${rr} \\\\[3pt]`;
      });
      parts.push(`\\par\\smallskip\\begin{tabular}{@{}p{0.5\\linewidth}p{0.44\\linewidth}@{}}\n${rows.join('\n')}\n\\end{tabular}`);
      break;
    }
  }
  if (spacingCm > 0) parts.push(`\\par\\vspace{${f(spacingCm)}cm}`);
  return `\\item \\begin{minipage}[t]{\\linewidth}\n${parts.filter(Boolean).join('\n')}\n\\end{minipage}`;
}

/** Instructions, headings and passages: unnumbered, and passages may break across pages. */
function infoLatex(p: ProblemInstance): string {
  const style = p.infoStyle ?? 'text';
  if (style === 'heading') return `\\item[] {\\large\\bfseries\\color{${RULE}} ${tr(p.question)}}`;
  if (style === 'text') return `\\item[] ${tr(p.question)}${imageLatex(p)}`;
  const out: string[] = ['\\item[] \\noindent\\rule{\\linewidth}{0.4pt}\\par'];
  if (p.title?.trim()) out.push(`\\textbf{${tr(p.title)}}\\par\\smallskip`);
  if (p.image) out.push(imageLatex(p));
  if (p.lineNumbers) {
    let n = 0;
    for (const line of p.question.split('\n')) {
      if (!line.trim()) {
        out.push('\\smallskip');
        continue;
      }
      n++;
      out.push(`\\noindent${n % 5 === 0 ? `\\llap{\\scriptsize ${n}\\quad}` : ''}${inlineToLatex(line)}\\par`);
    }
  } else out.push(`${tr(p.question)}\\par`);
  out.push('\\noindent\\rule{\\linewidth}{0.4pt}');
  return out.join('\n');
}

function testAnswerLatex(p: ProblemInstance, steps: boolean): string {
  let s: string;
  if ((p.type === 'mc' || p.type === 'tf') && p.correct !== undefined) s = `${choiceLetter(p.correct)})~${tr(p.choices?.[p.correct] ?? '')}`;
  else if (p.type === 'fill') s = fillLatex(p.question, true) + (p.answer.trim() ? `\\par ${tr(p.answer)}` : '');
  else if (p.type === 'match') s = escapeText(answerText(p));
  else s = tr(answerText(p));
  if (steps && p.explanation?.trim()) s += `\\par{\\footnotesize\\itshape ${tr(p.explanation)}}`;
  return `\\item {\\color{${KEY}}${s}}`;
}

function sectionHeadLatex(s: Section, showPoints: boolean): string {
  const out: string[] = [];
  const pts = showPoints ? s.problems.reduce((t, p) => t + (p.type !== 'info' ? p.points ?? 0 : 0), 0) : 0;
  if (s.title?.trim()) out.push(`\n\\medskip{\\large\\bfseries\\color{${RULE}} ${escapeText(s.title)}}${pts ? `\\hfill{\\small ${escapeText(pointsLabel(pts))}}` : ''}\\par`);
  if (s.instruction.trim()) out.push(`{\\itshape ${tr(s.instruction)}}\\par`);
  out.push('\\smallskip');
  return out.join('\n');
}

// ---------------------------------------------------------------- document

const TITLE_SIZE: Record<Branding['titleSize'], string> = { small: '\\large', normal: '\\Large', large: '\\LARGE', xlarge: '\\huge' };

/** True when any text of the document uses mhchem (`\ce{…}` / `\pu{…}`). */
export function usesMhchem(ws: Worksheet): boolean {
  return /\\(ce|pu)\s*\{/.test(JSON.stringify(ws.sections));
}

export function worksheetToLatex(authored: Worksheet, opts: LatexOptions): string {
  const ws = presentWorksheet(authored);
  const b = ws.branding;
  const classic = isClassic(b);
  const test = ws.kind === 'test';
  const showPoints = test && (ws.test?.showPoints ?? true);
  const total = showPoints ? totalPoints(ws) : 0;
  const version = test && ws.test && ws.test.version !== 'A' ? ` (Version ${ws.test.version})` : '';
  const colors = pageColors(b);
  const cols = ws.layout.columns;
  const spacingCm = (SPACING_PX[ws.layout.spacing] * 2.54) / 96;
  const fieldLine = [
    ws.header.name ? 'Name: \\rule{2.6in}{0.4pt}' : '',
    ws.header.date ? 'Date: \\rule{1.1in}{0.4pt}' : '',
    ws.header.period ? 'Period: \\rule{0.5in}{0.4pt}' : '',
  ].filter(Boolean);
  const out: string[] = [];
  out.push(`% Generated by OpenInfinite (client-side ${test ? 'test builder' : 'math worksheet generator'})`);
  out.push(`\\documentclass[${ws.layout.fontSize === 'large' ? '12pt' : ws.layout.fontSize === 'small' ? '10pt' : '11pt'}]{article}`);
  out.push(`\\usepackage[${ws.layout.paper === 'a4' ? 'a4paper' : 'letterpaper'}, margin=0.6in]{geometry}`);
  out.push('\\usepackage{amsmath, amssymb}');
  out.push('\\usepackage{multicol}');
  out.push('\\usepackage{enumitem}');
  out.push('\\usepackage{tikz}');
  if (usesMhchem(ws)) out.push('\\usepackage[version=4]{mhchem}');
  const colored = test || !classic;
  if (colored) {
    out.push('\\usepackage{xcolor}');
    out.push(`\\definecolor{${KEY}}{HTML}{${colors.key.slice(1).toUpperCase()}}`);
    out.push(`\\definecolor{${RULE}}{HTML}{${colors.rule.slice(1).toUpperCase()}}`);
  }
  if (b.font === 'serif') out.push('\\usepackage{mathptmx}');
  if (b.font === 'rounded' || b.font === 'dyslexic') out.push('\\renewcommand{\\familydefault}{\\sfdefault}');
  if (b.font === 'dyslexic') out.push('\\linespread{1.3}');
  if (test) out.push('\\newcommand{\\answerlines}[1]{\\par\\vspace{2pt}\\foreach \\oiline in {1,...,#1}{\\vspace{0.7cm}\\hrule}\\par}');
  if (b.border !== 'none') {
    const w = b.border === 'thin' ? '0.5pt' : b.border === 'thick' ? '1.5pt' : '0.5pt, double, double distance=1.2pt';
    out.push('\\usepackage{eso-pic}');
    out.push(`\\AddToShipoutPictureBG{\\begin{tikzpicture}[overlay]\\draw[${RULE}, line width=${w}] (0.3in,0.3in) rectangle (\\paperwidth-0.3in,\\paperheight-0.3in);\\end{tikzpicture}}`);
  }
  if (ws.layout.footer && b.footerText.trim()) {
    out.push('\\usepackage{fancyhdr}');
    out.push('\\fancyhf{}\\renewcommand{\\headrulewidth}{0pt}');
    out.push(`\\fancyfoot[L]{\\small ${escapeText(b.footerText.trim())}}\\fancyfoot[C]{\\thepage}`);
  }
  out.push('\\setlength{\\parindent}{0pt}');
  out.push('\\setlength{\\columnsep}{1.5em}');
  out.push(ws.layout.footer ? (b.footerText.trim() ? '\\pagestyle{fancy}' : '\\pagestyle{plain}') : '\\pagestyle{empty}');
  if (b.logo) out.push('% The logo is not embedded in the .tex file; add it with \\includegraphics if needed.');
  if (ws.sections.some((s) => s.problems.some((p) => p.image))) out.push('% Images are shown as placeholders; add them with \\includegraphics if needed.');
  out.push('\\begin{document}');

  const align = classic ? 'center' : b.titleAlign;
  const brandLines = [b.org.trim() ? `{\\large\\bfseries ${escapeText(b.org.trim())}}` : '', ...b.headerLines.split('\n').filter((l) => l.trim()).map((l) => `{\\small ${escapeText(l.trim())}}`)].filter(Boolean);
  const header = (key: boolean) => {
    if (brandLines.length) {
      const env = b.logoPlacement === 'center' ? 'center' : b.logoPlacement === 'right' ? 'flushright' : 'flushleft';
      out.push(`\\begin{${env}}\n${brandLines.join('\\\\\n')}\n\\end{${env}}`);
    }
    if (fieldLine.length && !key) out.push(`\\noindent ${fieldLine.join(' \\hfill ')}`);
    const env = align === 'center' ? 'center' : 'flushleft';
    out.push(`\\begin{${env}}`);
    out.push(`{${TITLE_SIZE[b.titleSize]}\\bfseries ${escapeText(ws.title)}${escapeText(version)}${key ? ' --- Answer Key' : ''}}`);
    if (ws.subtitle) out.push(`\\\\[2pt] ${escapeText(ws.subtitle)}`);
    out.push(`\\end{${env}}`);
    if (!classic) out.push(`\\vspace{-8pt}{\\color{${RULE}}\\rule{\\linewidth}{1.2pt}}\\par`);
    if (ws.header.score && !key) out.push(`\\hfill Score: \\rule{0.8in}{0.4pt}${total ? ` / ${total}` : ''}\\par`);
    else if (total) out.push(`\\hfill ${escapeText(pointsLabel(total))}\\par`);
  };

  if (opts.worksheet) {
    header(false);
    let n = 1;
    for (const s of ws.sections) {
      if (!s.problems.length) continue;
      if (isTestSection(s)) {
        out.push(sectionHeadLatex(s, showPoints));
        const numbered = s.problems.filter((p) => p.type !== 'info').length;
        if (cols > 1) out.push(`\\begin{multicols}{${cols}}`);
        out.push(`\\begin{enumerate}[label=\\arabic*), start=${n}, leftmargin=*, itemsep=1em]`);
        s.problems.forEach((p) => out.push(p.type === 'info' ? infoLatex(p) : testQuestionLatex(p, showPoints, spacingCm)));
        out.push('\\end{enumerate}');
        if (cols > 1) out.push('\\end{multicols}');
        n += numbered;
        continue;
      }
      out.push(`\n\\medskip\\textbf{${escapeText(s.instruction || getTopic(s.topicId)?.title || '')}}\\par\\smallskip`);
      if (cols > 1) out.push(`\\begin{multicols}{${cols}}`);
      out.push(`\\begin{enumerate}[label=\\arabic*), start=${n}, leftmargin=*, itemsep=1em]`);
      s.problems.forEach((p) => out.push(problemLatex(p, spacingCm)));
      out.push('\\end{enumerate}');
      if (cols > 1) out.push('\\end{multicols}');
      n += s.problems.length;
    }
  }

  if (opts.answerKey) {
    if (opts.worksheet) out.push('\n\\newpage');
    header(true);
    const items = ws.sections.flatMap((s) => s.problems).filter((p) => p.type !== 'info');
    if (items.length) {
      out.push('\\begin{multicols}{2}');
      out.push('\\begin{enumerate}[label=\\arabic*), leftmargin=*]');
      for (const p of items) out.push(p.type ? testAnswerLatex(p, opts.steps) : answerLatex(p, opts.steps));
      out.push('\\end{enumerate}');
      out.push('\\end{multicols}');
    }
  }
  out.push('\\end{document}');
  return `${out.join('\n')}\n`;
}
