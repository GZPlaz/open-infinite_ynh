/**
 * Printed form of hand-written test questions (student sheet and answer key).
 * Used by the paginated worksheet document, so tests and worksheets share
 * pagination, print and PDF export.
 */
import { memo } from 'react';
import { richToPlain } from '../../engine/richtext';
import { matchKey, matchOrder, matchPrompts, parseBlanks, pointsLabel, richMathBlanks } from '../../engine/test';
import { choiceLetter, type ImageSize, type ProblemInstance, type QuestionImage } from '../../engine/worksheet';
import { RichText, type MathOutput } from '../RichText';

export interface TestRenderProps {
  p: ProblemInstance;
  teacher: boolean;
  showSteps: boolean;
  output: MathOutput;
  keyColor: string;
  cellWidth: number;
  showPoints: boolean;
}

const IMAGE_FRACTION: Record<ImageSize, number> = { small: 0.3, medium: 0.5, large: 0.75, full: 1 };
const IMAGE_MAX_H = 460;

/** Image with explicit pixel size, so pagination never waits for it to decode. */
export function QuestionImageView({ image, width }: { image: QuestionImage; width: number }) {
  let w = Math.max(40, Math.min(width, width * IMAGE_FRACTION[image.size]));
  let h = (w * image.h) / image.w;
  if (h > IMAGE_MAX_H) {
    w = (w * IMAGE_MAX_H) / h;
    h = IMAGE_MAX_H;
  }
  return (
    <figure className="ws-image">
      <img src={image.src} alt={image.alt} width={Math.round(w)} height={Math.round(h)} style={{ width: Math.round(w), height: Math.round(h) }} />
    </figure>
  );
}

/** Fill-in-the-blank text: blanks become lines; the key writes the answers on them. */
export const FillText = memo(function FillText({ text, teacher, output, keyColor }: { text: string; teacher: boolean; output: MathOutput; keyColor: string }) {
  return (
    <>
      {parseBlanks(text).map((seg, i) =>
        seg.kind === 'text' ? (
          <RichText key={i} text={richMathBlanks(seg.value, teacher, keyColor)} output={output} />
        ) : (
          <span key={i} className="ws-fill" style={{ minWidth: `${seg.size}em` }}>
            {teacher && seg.answer ? <RichText text={seg.answer} output={output} /> : ' '}
          </span>
        ),
      )}
    </>
  );
});

function Lines({ n, children }: { n: number; children?: React.ReactNode }) {
  if (n <= 0 && !children) return null;
  return (
    <div className={`ws-lines${children ? ' ws-lines-key' : ''}`} style={{ minHeight: `${Math.max(n, 1) * 2}em` }}>
      {children ?? Array.from({ length: n }, (_, i) => <div key={i} className="ws-line" />)}
    </div>
  );
}

function Explanation({ p, output }: { p: ProblemInstance; output: MathOutput }) {
  if (!p.explanation?.trim()) return null;
  return (
    <div className="ws-explain">
      <RichText text={p.explanation} output={output} />
    </div>
  );
}

const LONG_CHOICE = 28;

/** Question text, answer space and key for one test question (not info blocks). */
export const TestQuestionBody = memo(function TestQuestionBody({ p, teacher, showSteps, output, keyColor, cellWidth, showPoints }: TestRenderProps) {
  const points = showPoints && p.points ? <span className="ws-points">({pointsLabel(p.points)})</span> : null;
  const question =
    p.type === 'fill' ? <FillText text={p.question} teacher={teacher} output={output} keyColor={keyColor} /> : <RichText text={p.question} output={output} />;
  const stacked = (p.choices ?? []).some((c) => richToPlain(c).length > LONG_CHOICE || c.includes('|'));

  let body: React.ReactNode = null;
  switch (p.type) {
    case 'mc':
      body = (
        <ol className={`ws-choices${stacked ? ' ws-choices-stack' : ''}`}>
          {(p.choices ?? []).map((c, i) => (
            <li key={i} className={teacher && i === p.correct ? 'ws-choice ws-choice-correct' : 'ws-choice'}>
              <span className="ws-choice-letter">{choiceLetter(i)})</span> <RichText text={c} output={output} />
            </li>
          ))}
        </ol>
      );
      break;
    case 'tf':
      body = (
        <div className="ws-tf">
          {(p.choices ?? []).map((c, i) => (
            <span key={i} className={`ws-tf-opt${teacher && i === p.correct ? ' ws-tf-correct' : ''}`}>
              {c}
            </span>
          ))}
        </div>
      );
      break;
    case 'short':
      body = teacher ? (
        <Lines n={p.lines ?? 1}>
          <div className="ws-answer">
            <RichText text={p.answer} output={output} />
          </div>
        </Lines>
      ) : (
        <Lines n={p.lines ?? 1} />
      );
      break;
    case 'fill':
      body =
        teacher && p.answer.trim() ? (
          <div className="ws-key ws-answer">
            <RichText text={p.answer} output={output} />
          </div>
        ) : null;
      break;
    case 'match': {
      const prompts = matchPrompts(p);
      const key = matchKey(p);
      const order = matchOrder(p).filter((i) => p.pairs?.[i]?.right.trim());
      body = (
        <div className="ws-match">
          <ol className="ws-match-left">
            {prompts.map(({ pair, index }, i) => (
              <li key={index}>
                <span className="ws-match-blank">{teacher ? key.get(index) : ' '}</span>
                <span className="ws-match-num">{i + 1}.</span>
                <span className="ws-match-text">
                  <RichText text={pair.left} output={output} />
                </span>
              </li>
            ))}
          </ol>
          <ol className="ws-match-right">
            {order.map((pairIndex) => (
              <li key={pairIndex}>
                <span className="ws-match-num">{key.get(pairIndex)}.</span>
                <span className="ws-match-text">
                  <RichText text={p.pairs![pairIndex]!.right} output={output} />
                </span>
              </li>
            ))}
          </ol>
        </div>
      );
      break;
    }
    case 'essay':
      body = teacher ? (
        <Lines n={Math.min(p.lines ?? 8, 4)}>
          <div className="ws-answer ws-answer-long">
            <RichText text={p.answer.trim() ? p.answer : 'Answers will vary.'} output={output} />
          </div>
        </Lines>
      ) : (
        <Lines n={p.lines ?? 8} />
      );
      break;
  }

  return (
    <>
      <div className="ws-question">
        {points}
        {question}
      </div>
      {p.image && <QuestionImageView image={p.image} width={cellWidth - 40} />}
      {body}
      {teacher && showSteps && <Explanation p={p} output={output} />}
    </>
  );
});

/** Lines of a passage, with their (non-blank) line numbers. */
export function passageLines(text: string): Array<{ text: string; number: number | null }> {
  let n = 0;
  return text.split('\n').map((line) => ({ text: line, number: line.trim() ? ++n : null }));
}

/** Split a passage into chunks that pagination can place on different pages. */
export function passageChunks(text: string, size = 6): Array<[number, number]> {
  const lines = text.split('\n');
  const isTable = (l: string | undefined) => l !== undefined && /^\s*\|.*\|\s*$/.test(l);
  const chunks: Array<[number, number]> = [];
  let start = 0;
  for (let i = 1; i <= lines.length; i++) {
    const end = i === lines.length;
    if (end || (i - start >= size && !(isTable(lines[i - 1]) && isTable(lines[i])))) {
      chunks.push([start, i]);
      start = i;
    }
  }
  return chunks.length ? chunks : [[0, 0]];
}

/** An info block: instructions, a heading, or (a chunk of) a reading passage. */
export function InfoBlock({ p, output, from = 0, to, first = true, last = true, cellWidth }: { p: ProblemInstance; output: MathOutput; from?: number; to?: number; first?: boolean; last?: boolean; cellWidth: number }) {
  const style = p.infoStyle ?? 'text';
  if (style === 'heading')
    return (
      <div className="ws-info ws-info-heading">
        <RichText text={p.question} output={output} />
      </div>
    );
  if (style === 'text')
    return (
      <div className="ws-info ws-info-text">
        <RichText text={p.question} output={output} />
        {p.image && <QuestionImageView image={p.image} width={cellWidth} />}
      </div>
    );
  const all = passageLines(p.question);
  const lines = all.slice(from, to ?? all.length);
  const cls = `ws-info ws-passage${first ? ' ws-passage-first' : ''}${last ? ' ws-passage-last' : ''}${p.lineNumbers ? ' ws-passage-numbered' : ''}`;
  return (
    <div className={cls}>
      {first && p.title?.trim() && (
        <div className="ws-passage-title">
          <RichText text={p.title} output={output} />
        </div>
      )}
      {first && p.image && <QuestionImageView image={p.image} width={cellWidth - 60} />}
      {p.lineNumbers ? (
        lines.map((l, i) => (
          <div key={from + i} className={l.text.trim() ? 'ws-pline' : 'ws-pline ws-pline-gap'}>
            <span className="ws-lnum">{l.number !== null && l.number % 5 === 0 ? l.number : ''}</span>
            <span className="ws-ptext">
              <RichText text={l.text} output={output} />
            </span>
          </div>
        ))
      ) : (
        <div className="ws-ptext">
          <RichText text={lines.map((l) => l.text).join('\n')} output={output} />
        </div>
      )}
    </div>
  );
}
