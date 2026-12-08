/**
 * The printable worksheet: real, fixed-size pages.
 *
 * Every block (header, section instructions, rows of problems) is first
 * rendered into an invisible measuring column at the page's content width;
 * the measured heights are then packed into pages. Screen preview, browser
 * printing and PDF export all use these same pages, so page breaks match.
 */
import { createContext, memo, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { pageColors, type Branding } from '../../engine/branding';
import { isTestSection, pointsLabel, presentWorksheet, totalPoints } from '../../engine/test';
import { getTopic } from '../../engine/topics';
import { SPACING_PX, choiceLetter, isNumbered, type Layout, type ProblemInstance, type Section, type Worksheet } from '../../engine/worksheet';
import { DiagramSvg } from '../DiagramSvg';
import { RichText, type MathOutput } from '../RichText';
import { InfoBlock, passageChunks, TestQuestionBody } from './TestQuestion';

export const PAPER = {
  letter: { w: 816, h: 1056, css: 'letter', label: 'US Letter' },
  a4: { w: 794, h: 1123, css: 'A4', label: 'A4' },
} as const;
export const MARGIN = 48;
export const FOOTER_H = 26;

export interface ProblemActions {
  /** Generated problems only. */
  regenerate?(section: Section, p: ProblemInstance): void;
  edit(section: Section, p: ProblemInstance): void;
  remove(section: Section, p: ProblemInstance): void;
  move(section: Section, from: number, to: number): void;
  /** Test questions only. */
  duplicate?(section: Section, p: ProblemInstance): void;
}

interface RenderCtx {
  mode: 'student' | 'teacher';
  showSteps: boolean;
  layout: Layout;
  output: MathOutput;
  actions?: ProblemActions;
  cellWidth: number;
  contentWidth: number;
  keyColor: string;
  showPoints: boolean;
  /** False while a shuffled test version is shown (positions don't match the authored order). */
  reorderable: boolean;
}

const Ctx = createContext<RenderCtx | null>(null);

interface Item {
  p: ProblemInstance;
  /** Question number (0 = unnumbered). */
  n: number;
  index: number;
}

type Block =
  | { kind: 'header'; key: string }
  | { kind: 'instruction'; key: string; section: Section }
  | { kind: 'row'; key: string; section: Section; items: Item[]; wide?: boolean }
  | { kind: 'passage'; key: string; section: Section; item: Item; from: number; to: number; first: boolean; last: boolean };

/** Question types that always take the full width of the page. */
const WIDE = new Set(['info', 'essay', 'match']);

function buildBlocks(ws: Worksheet): Block[] {
  const blocks: Block[] = [{ kind: 'header', key: 'header' }];
  let n = 1;
  const cols = ws.layout.columns;
  for (const section of ws.sections) {
    if (!section.problems.length) continue;
    blocks.push({ kind: 'instruction', key: `i:${section.id}`, section });
    if (!isTestSection(section)) {
      for (let r = 0; r * cols < section.problems.length; r++) {
        const items = section.problems.slice(r * cols, r * cols + cols).map((p, j) => ({ p, n: n + r * cols + j, index: r * cols + j }));
        blocks.push({ kind: 'row', key: `r:${section.id}:${r}`, section, items });
      }
      n += section.problems.length;
      continue;
    }
    // Test sections: wide items (passages, essays, matching) get a row of their own; long passages are split.
    let row: Item[] = [];
    const flush = () => {
      if (row.length) blocks.push({ kind: 'row', key: `r:${section.id}:${row[0]!.p.uid}`, section, items: row });
      row = [];
    };
    section.problems.forEach((p, index) => {
      const item: Item = { p, n: isNumbered(p) ? n++ : 0, index };
      if (p.type === 'info' && p.infoStyle === 'passage') {
        flush();
        const chunks = passageChunks(p.question);
        chunks.forEach(([from, to], c) =>
          blocks.push({ kind: 'passage', key: `p:${section.id}:${p.uid}:${c}`, section, item, from, to, first: c === 0, last: c === chunks.length - 1 }),
        );
      } else if (WIDE.has(p.type ?? '') || cols === 1) {
        flush();
        blocks.push({ kind: 'row', key: `r:${section.id}:${p.uid}`, section, items: [item], wide: true });
      } else {
        row.push(item);
        if (row.length === cols) flush();
      }
    });
    flush();
  }
  return blocks;
}

/** Greedy packing; an instruction never ends a page (it moves with its first row). */
export function paginate(blocks: ReadonlyArray<{ key: string; kind: string }>, heights: ReadonlyMap<string, number>, available: number): string[][] {
  const pages: string[][] = [[]];
  let used = 0;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]!;
    const h = heights.get(b.key) ?? 0;
    const next = blocks[i + 1];
    const withNext = h + (next ? heights.get(next.key) ?? 0 : 0);
    const need = b.kind === 'instruction' && (next?.kind === 'row' || next?.kind === 'passage') && withNext <= available ? withNext : h;
    if (used + need > available && pages[pages.length - 1]!.length > 0) {
      pages.push([]);
      used = 0;
    }
    pages[pages.length - 1]!.push(b.key);
    used += h;
  }
  return pages;
}

// ---------------------------------------------------------------- blocks

/** School name, logo and extra header lines above the title. */
function BrandBand({ b }: { b: Branding }) {
  const lines = b.headerLines.split('\n').filter((l) => l.trim());
  if (!b.org.trim() && !b.logo && !lines.length) return null;
  let logo: ReactNode = null;
  if (b.logo) {
    let h = 56;
    let w = (h * b.logo.w) / b.logo.h;
    if (w > 220) {
      h = (h * 220) / w;
      w = 220;
    }
    logo = <img className="ws-logo" src={b.logo.src} alt={b.org ? `${b.org} logo` : 'Logo'} width={Math.round(w)} height={Math.round(h)} style={{ width: Math.round(w), height: Math.round(h) }} />;
  }
  return (
    <div className={`ws-brand ws-brand-${b.logoPlacement}`}>
      {b.logoPlacement !== 'right' && logo}
      <div className="ws-brand-text">
        {b.org.trim() && <div className="ws-org">{b.org}</div>}
        {lines.map((l, i) => (
          <div key={i} className="ws-brand-line">
            {l}
          </div>
        ))}
      </div>
      {b.logoPlacement === 'right' && logo}
    </div>
  );
}

function Header({ ws }: { ws: Worksheet }) {
  const { mode, showPoints } = useContext(Ctx)!;
  const f = ws.header;
  const test = ws.kind === 'test';
  const total = test && showPoints ? totalPoints(ws) : 0;
  const version = test && ws.test && ws.test.version !== 'A' ? ws.test.version : null;
  const center = ws.branding.titleAlign === 'center';
  const parts: ReactNode[] = [];
  if (version) parts.push(<span key="v" className="ws-version">Version {version}</span>);
  if (mode === 'teacher') {
    parts.push(<div key="k" className="ws-key-badge">Answer Key</div>);
    if (total > 0) parts.push(<span key="t" className="ws-total">{pointsLabel(total)}</span>);
  } else if (f.score) {
    parts.push(
      <div key="s" className="ws-score">
        Score <span className="ws-blank ws-blank-sm" />
        {total > 0 && <> / {total}</>}
      </div>,
    );
  } else if (total > 0) parts.push(<span key="t" className="ws-total">{pointsLabel(total)}</span>);
  const meta = parts.length ? parts : null;
  return (
    <header className="ws-header">
      <BrandBand b={ws.branding} />
      {(f.name || f.date || f.period) && (
        <div className="ws-fields">
          {f.name && (
            <span className="ws-field ws-field-name">
              Name <span className="ws-blank" />
            </span>
          )}
          <span className="ws-fields-right">
            {f.date && (
              <span className="ws-field">
                Date <span className="ws-blank ws-blank-md" />
              </span>
            )}
            {f.period && (
              <span className="ws-field">
                Period <span className="ws-blank ws-blank-sm" />
              </span>
            )}
          </span>
        </div>
      )}
      <div className={`ws-title-row${center ? ' ws-title-center' : ''}`}>
        {center && <span className="ws-title-side" />}
        <div className="ws-titles">
          <h1 className="ws-title">{ws.title || (test ? 'Test' : 'Worksheet')}</h1>
          {ws.subtitle && <div className="ws-subtitle">{ws.subtitle}</div>}
        </div>
        {meta ? <div className="ws-title-side ws-title-meta">{meta}</div> : center && <span className="ws-title-side" />}
      </div>
    </header>
  );
}

function Instruction({ section }: { section: Section }) {
  const { showPoints, output } = useContext(Ctx)!;
  if (!isTestSection(section)) return <div className="ws-instruction">{section.instruction || getTopic(section.topicId)?.title}</div>;
  const pts = showPoints ? section.problems.reduce((t, p) => t + (p.type !== 'info' ? p.points ?? 0 : 0), 0) : 0;
  if (!section.title?.trim() && !section.instruction.trim()) return <div className="ws-section-gap" />;
  return (
    <div className="ws-section-head">
      {section.title?.trim() && (
        <div className="ws-section-title">
          <span>{section.title}</span>
          {pts > 0 && <span className="ws-section-points">{pointsLabel(pts)}</span>}
        </div>
      )}
      {section.instruction.trim() && (
        <div className="ws-section-instr">
          <RichText text={section.instruction} output={output} />
        </div>
      )}
    </div>
  );
}

const ProblemCell = memo(function ProblemCell({ section, p, n, index, wide, passage }: { section: Section; p: ProblemInstance; n: number; index: number; wide?: boolean; passage?: ReactNode }) {
  const { mode, showSteps, layout, output, actions, cellWidth: gridCell, contentWidth, keyColor, showPoints, reorderable } = useContext(Ctx)!;
  const cellWidth = wide ? contentWidth : gridCell;
  const teacher = mode === 'teacher';
  const isTest = p.type !== undefined;
  const spacing = SPACING_PX[layout.spacing];
  const diagram = teacher && p.answerDiagram ? p.answerDiagram : p.diagram;
  const [dropSide, setDropSide] = useState<'before' | 'after' | null>(null);

  const dnd = actions
    ? {
        onDragOver: (e: React.DragEvent) => {
          if (dragging?.sectionId !== section.id || !reorderable) return;
          e.preventDefault();
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          // single-column rows: top/bottom half; grid cells: left/right half
          const vertical = wide || layout.columns === 1;
          setDropSide((vertical ? e.clientY - r.top < r.height / 2 : e.clientX - r.left < r.width / 2) ? 'before' : 'after');
        },
        onDragLeave: () => setDropSide(null),
        onDrop: (e: React.DragEvent) => {
          setDropSide(null);
          if (!dragging || dragging.sectionId !== section.id) return;
          e.preventDefault();
          const from = dragging.index;
          let to = dropSide === 'after' ? index + 1 : index;
          if (from < to) to -= 1;
          dragging = null;
          if (from !== to) actions.move(section, from, to);
        },
      }
    : {};

  const label = n ? `problem ${n}` : 'text block';
  let content: ReactNode;
  if (passage) content = passage;
  else if (isTest && p.type === 'info') content = <InfoBlock p={p} output={output} cellWidth={cellWidth} />;
  else if (isTest)
    content = (
      <>
        <div className="ws-num">{n})</div>
        <div className="ws-body">
          <TestQuestionBody p={p} teacher={teacher} showSteps={showSteps} output={output} keyColor={keyColor} cellWidth={cellWidth} showPoints={showPoints} />
          {!teacher && spacing > 0 && <div className="ws-work" style={{ height: spacing }} />}
        </div>
      </>
    );
  else
    content = (
      <>
        <div className="ws-num">{n})</div>
        <div className="ws-body">
          <div className="ws-question">
            <RichText text={p.question} output={output} />
          </div>
          {diagram && (
            <div className="ws-figure">
              <DiagramSvg diagram={diagram} maxWidth={cellWidth - 40} />
            </div>
          )}
          {p.choices && (
            <ol className="ws-choices">
              {p.choices.map((c, i) => (
                <li key={i} className={teacher && i === p.correct ? 'ws-choice ws-choice-correct' : 'ws-choice'}>
                  <span className="ws-choice-letter">{choiceLetter(i)})</span> <RichText text={c} output={output} />
                </li>
              ))}
            </ol>
          )}
          {teacher ? (
            <div className="ws-key" style={{ minHeight: spacing }}>
              {!p.choices && (
                <div className="ws-answer">
                  <RichText text={p.answer} output={output} />
                </div>
              )}
              {showSteps && p.steps && p.steps.length > 0 && (
                <ol className="ws-steps">
                  {p.steps.map((s, i) => (
                    <li key={i}>
                      <RichText text={s} output={output} />
                    </li>
                  ))}
                </ol>
              )}
            </div>
          ) : (
            <>
              {p.workspace && (
                <div className="ws-workspace">
                  <RichText text={p.workspace} output={output} />
                </div>
              )}
              {spacing > 0 && <div className="ws-work" style={{ height: spacing }} />}
            </>
          )}
        </div>
      </>
    );

  return (
    <div className={`ws-problem${isTest ? ` ws-q ws-q-${p.type}` : ''}${dropSide ? ` ws-drop-${dropSide}` : ''}${p.edited ? ' ws-edited' : ''}`} {...dnd}>
      {content}
      {actions && (
        <div className="ws-tools" role="toolbar" aria-label={n ? `Problem ${n}` : 'Text block'}>
          {reorderable && (
          <span
            className="ws-tool ws-drag"
            draggable
            title="Drag to reorder"
            aria-hidden="true"
            onDragStart={(e) => {
              dragging = { sectionId: section.id, index };
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', String(n));
              const cell = (e.currentTarget as HTMLElement).closest('.ws-problem');
              if (cell) e.dataTransfer.setDragImage(cell, 12, 12);
            }}
            onDragEnd={() => (dragging = null)}
          >
            ⠿
          </span>
          )}
          {reorderable && (
            <>
              <button type="button" className="ws-tool" title="Move earlier" aria-label={`Move ${label} earlier`} disabled={index === 0} onClick={() => actions.move(section, index, index - 1)}>
                ↑
              </button>
              <button type="button" className="ws-tool" title="Move later" aria-label={`Move ${label} later`} disabled={index === section.problems.length - 1} onClick={() => actions.move(section, index, index + 1)}>
                ↓
              </button>
            </>
          )}
          {actions.regenerate && !isTest && (
            <button type="button" className="ws-tool" title="New problem" aria-label={`Regenerate ${label}`} onClick={() => actions.regenerate!(section, p)}>
              ⟳
            </button>
          )}
          <button type="button" className="ws-tool" title={isTest ? 'Edit in the editor' : 'Edit question and answer'} aria-label={`Edit ${label}`} onClick={() => actions.edit(section, p)}>
            ✎
          </button>
          {actions.duplicate && isTest && (
            <button type="button" className="ws-tool" title="Duplicate" aria-label={`Duplicate ${label}`} onClick={() => actions.duplicate!(section, p)}>
              ⧉
            </button>
          )}
          <button type="button" className="ws-tool ws-tool-danger" title="Remove" aria-label={`Remove ${label}`} disabled={!isTest && section.problems.length <= 1} onClick={() => actions.remove(section, p)}>
            ✕
          </button>
        </div>
      )}
    </div>
  );
});

/** The problem being dragged (module scope: HTML5 drag data is not readable during dragover). */
let dragging: { sectionId: string; index: number } | null = null;

function BlockView({ block, ws }: { block: Block; ws: Worksheet }) {
  const { output, contentWidth } = useContext(Ctx)!;
  if (block.kind === 'header') return <Header ws={ws} />;
  if (block.kind === 'instruction') return <Instruction section={block.section} />;
  if (block.kind === 'passage') {
    const { item, from, to, first, last } = block;
    const chunk = <InfoBlock p={item.p} output={output} from={from} to={to} first={first} last={last} cellWidth={contentWidth} />;
    // only the first chunk carries the editing tools
    return (
      <div className={`ws-row ws-row-passage${last ? '' : ' ws-row-cont'}`} style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
        {first ? <ProblemCell section={block.section} p={item.p} n={0} index={item.index} wide passage={chunk} /> : chunk}
      </div>
    );
  }
  const cols = block.wide ? 1 : ws.layout.columns;
  return (
    <div className="ws-row" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      {block.items.map(({ p, n, index }) => (
        <ProblemCell key={p.uid} section={block.section} p={p} n={n} index={index} wide={block.wide} />
      ))}
    </div>
  );
}

/** Classes and CSS variables that apply a page style to `.ws-doc`. */
export function brandingStyle(b: Branding): { className: string; style: CSSProperties } {
  const c = pageColors(b);
  return {
    className: `ws-ff-${b.font} ws-title-${b.titleSize}`,
    style: { '--answer': c.key, '--answer-soft': c.keySoft, '--ws-rule': c.rule, '--ws-heading': c.heading } as CSSProperties,
  };
}

/** The mark at the bottom right of every page. Its text and style never depend on the document or its branding. */
export const OPENINFINITE_MARK = 'Made with OpenInfinite';

export function OpenInfiniteMark() {
  return <span className="ws-footer-brand">{OPENINFINITE_MARK}</span>;
}

/** Page footer: custom text (or the title) on the left, page numbers, and the OpenInfinite mark on the right. */
export function PageFooter({ left, page, pages }: { left: string; page: number; pages: number }) {
  return (
    <footer className="ws-footer" style={{ height: FOOTER_H }}>
      <span className="ws-footer-left">{left}</span>
      <span>
        Page {page} of {pages}
      </span>
      <OpenInfiniteMark />
    </footer>
  );
}

// ---------------------------------------------------------------- document

/** Off-screen host for measuring layers, outside any zoom/transform and hidden in print. */
function measureHost(): HTMLElement {
  let el = document.getElementById('ws-measure-host');
  if (!el) {
    el = document.createElement('div');
    el.id = 'ws-measure-host';
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
  }
  return el;
}

export interface WorksheetDocumentProps {
  ws: Worksheet;
  mode: 'student' | 'teacher';
  showSteps: boolean;
  output?: MathOutput;
  actions?: ProblemActions;
  /** Called after every (re)pagination with the number of pages. */
  onPaginated?: (pages: number) => void;
  /** Extra class on each page (e.g. for export). */
  pageClassName?: string;
}

export function WorksheetDocument({ ws: authored, mode, showSteps, output = 'htmlAndMathml', actions, onPaginated, pageClassName }: WorksheetDocumentProps) {
  const ws = useMemo(() => presentWorksheet(authored), [authored]);
  const paper = PAPER[ws.layout.paper];
  const contentW = paper.w - 2 * MARGIN;
  const footer = ws.layout.footer ? FOOTER_H : 0;
  const available = paper.h - 2 * MARGIN - footer;
  const blocks = useMemo(() => buildBlocks(ws), [ws]);
  const byKey = useMemo(() => new Map(blocks.map((b) => [b.key, b])), [blocks]);
  const measureRef = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState<string[][]>([]);
  const [fontsEpoch, setFontsEpoch] = useState(0);

  useEffect(() => {
    const fonts = document.fonts;
    if (!fonts) return;
    let alive = true;
    const bump = () => alive && setFontsEpoch((e) => e + 1);
    fonts.ready.then(bump);
    fonts.addEventListener?.('loadingdone', bump);
    return () => {
      alive = false;
      fonts.removeEventListener?.('loadingdone', bump);
    };
  }, []);

  useLayoutEffect(() => {
    const el = measureRef.current;
    // The measuring layer is display:none while printing; never paginate from zero heights.
    if (!el || el.getClientRects().length === 0 || window.matchMedia?.('print').matches) return;
    const heights = new Map<string, number>();
    for (const child of Array.from(el.children) as HTMLElement[]) {
      const key = child.dataset.key;
      if (key) heights.set(key, child.getBoundingClientRect().height);
    }
    const next = paginate(blocks, heights, available);
    setPages((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
  }, [blocks, available, mode, showSteps, fontsEpoch, contentW, ws.layout.spacing, ws.layout.fontSize, ws.branding, output]);

  useEffect(() => {
    if (pages.length) onPaginated?.(pages.length);
  }, [pages, onPaginated]);

  const cellWidth = (contentW - (ws.layout.columns - 1) * 16) / ws.layout.columns;
  const test = ws.kind === 'test';
  const reorderable = !(test && ws.test && ws.test.version !== 'A' && ws.test.shuffleQuestions);
  const brand = brandingStyle(ws.branding);
  const ctx: RenderCtx = {
    mode,
    showSteps,
    layout: ws.layout,
    output,
    actions,
    cellWidth,
    contentWidth: contentW,
    keyColor: pageColors(ws.branding).key,
    showPoints: test && (ws.test?.showPoints ?? true),
    reorderable,
  };
  const docClass = `ws-doc ws-font-${ws.layout.fontSize} ws-mode-${mode} ${brand.className}${test ? ' ws-test' : ''}`;
  const version = test && ws.test && ws.test.version !== 'A' ? ` (Version ${ws.test.version})` : '';
  const footerLeft = ws.branding.footerText.trim() || `${ws.title}${version}${mode === 'teacher' ? ' — Answer Key' : ''}`;

  return (
    <Ctx.Provider value={ctx}>
      {createPortal(
        <div className={`${docClass} ws-measure`} ref={measureRef} style={{ ...brand.style, width: contentW }}>
          <Ctx.Provider value={{ ...ctx, actions: undefined }}>
            {blocks.map((b) => (
              <div key={b.key} className="ws-block" data-key={b.key}>
                <BlockView block={b} ws={ws} />
              </div>
            ))}
          </Ctx.Provider>
        </div>,
        measureHost(),
      )}
      {pages.map((keys, i) => (
        <section key={i} className={`ws-page ${pageClassName ?? ''}`} style={{ width: paper.w, height: paper.h }} aria-label={`Page ${i + 1} of ${pages.length}`}>
          {ws.branding.border !== 'none' && <div className={`ws-page-border ws-page-border-${ws.branding.border}`} style={{ borderColor: pageColors(ws.branding).rule }} aria-hidden="true" />}
          <div className={docClass} style={{ ...brand.style, padding: MARGIN, paddingBottom: MARGIN }}>
            <div className="ws-page-content" style={{ height: available }}>
              {keys.map((k) => {
                const b = byKey.get(k);
                return b ? (
                  <div key={k} className="ws-block">
                    <BlockView block={b} ws={ws} />
                  </div>
                ) : null;
              })}
            </div>
            {ws.layout.footer && <PageFooter left={footerLeft} page={i + 1} pages={pages.length} />}
          </div>
        </section>
      ))}
    </Ctx.Provider>
  );
}

export function PagesFrame({ children }: { children: ReactNode }) {
  return <div className="ws-pages">{children}</div>;
}
