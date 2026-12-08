/**
 * Editor for one test question: text, type-specific answer fields, points,
 * image and explanation. Every keystroke updates the page preview.
 */
import { memo, useEffect, useId, useRef, useState } from 'react';
import { IMAGE_UPLOAD_CHARS } from '../../engine/branding';
import { insertSnippet, SUBJECT_PRESETS } from '../../engine/subjects';
import { MAX_CHOICES, MAX_LINES, MAX_PAIRS, MIN_CHOICES, pointsLabel, QUESTION_TYPES, questionTypeLabel } from '../../engine/test';
import { choiceLetter, type ImageSize, type InfoStyle, type ProblemInstance, type QuestionType, type Section, type TestSubject } from '../../engine/worksheet';
import { ACCEPT_IMAGES, ImageError, imageFromFile } from '../../export/image';
import { useDispatch } from '../../state/store';
import { RichText } from '../RichText';
import { FillText } from '../worksheet/TestQuestion';
import { SnippetArea, SnippetInput } from './Snippets';

export interface CardPosition {
  index: number;
  count: number;
  /** Neighbouring sections, for moving across a section boundary with ↑/↓. */
  prev?: Section;
  next?: Section;
}

interface Props {
  section: Section;
  p: ProblemInstance;
  number: number;
  pos: CardPosition;
  subject: TestSubject;
  expanded: boolean;
  onToggle: (uid: string, open?: boolean) => void;
  /** Changes when the preview's ✎ asks to edit this question. */
  focusNonce?: number;
  onDuplicate: (section: Section, p: ProblemInstance) => void;
  onDelete: (section: Section, p: ProblemInstance) => void;
  drag: DragHandlers;
}

export interface DragHandlers {
  start(sectionId: string, uid: string): void;
  over(sectionId: string, index: number): void;
  drop(sectionId: string, index: number): void;
  end(): void;
  target: { sectionId: string; index: number } | null;
}

const TEXT_LABEL: Record<QuestionType, string> = {
  mc: 'Question',
  tf: 'Statement',
  short: 'Question',
  fill: 'Sentence with blanks',
  match: 'Instructions',
  essay: 'Prompt',
  info: 'Text',
};

const INFO_STYLES: Array<[InfoStyle, string]> = [
  ['text', 'Instructions'],
  ['heading', 'Heading'],
  ['passage', 'Passage / source'],
];

const IMAGE_SIZES: Array<[ImageSize, string]> = [
  ['small', 'S'],
  ['medium', 'M'],
  ['large', 'L'],
  ['full', 'Full width'],
];

/** One-line summary of a collapsed card (first line, blanks shown as ___). */
function summary(p: ProblemInstance): string {
  const src = p.type === 'info' && p.infoStyle === 'passage' && p.title ? p.title : p.question;
  const line = src.split('\n').find((l) => l.trim()) ?? '';
  return line.replace(/\[\[(.*?)\]\]/g, '___').trim();
}

function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  const id = useId();
  return (
    <div className="field field-count">
      <span id={id}>{label}</span>
      <span className="stepper" role="group" aria-labelledby={id}>
        <button type="button" aria-label={`Fewer: ${label}`} disabled={value <= min} onClick={() => onChange(value - 1)}>
          −
        </button>
        <input type="number" min={min} max={max} value={value} aria-labelledby={id} onChange={(e) => Number.isFinite(Number(e.target.value)) && onChange(Math.max(min, Math.min(max, Math.round(Number(e.target.value)))))} />
        <button type="button" aria-label={`More: ${label}`} disabled={value >= max} onClick={() => onChange(value + 1)}>
          +
        </button>
      </span>
    </div>
  );
}

export const QuestionCard = memo(function QuestionCard({ section, p, number, pos, subject, expanded, onToggle, focusNonce, onDuplicate, onDelete, drag }: Props) {
  const dispatch = useDispatch();
  const id = useId();
  const textRef = useRef<HTMLTextAreaElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [imageError, setImageError] = useState('');
  /** Insert `[[answer]]` at the caret of the question box (selected text becomes the answer). */
  const addBlank = () => {
    const el = textRef.current;
    if (!el) return;
    const sel = el.selectionStart !== el.selectionEnd;
    const { value, caret } = insertSnippet(el.value, el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length, { insert: sel ? '[[‸]]' : '[[answer‸]]' });
    update({ question: value });
    requestAnimationFrame(() => {
      el.focus();
      if (sel) el.setSelectionRange(caret, caret);
      else el.setSelectionRange(caret - 6, caret);
    });
  };
  const update = (patch: Partial<ProblemInstance>) => dispatch({ type: 'updateQuestion', sectionId: section.id, uid: p.uid, patch });
  const type = p.type ?? 'short';
  const info = type === 'info';
  const label = info ? 'Text block' : `Question ${number}`;

  useEffect(() => {
    if (!focusNonce) return;
    cardRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    requestAnimationFrame(() => textRef.current?.focus({ preventScroll: true }));
  }, [focusNonce]);

  const move = (delta: -1 | 1) => {
    const to = pos.index + delta;
    if (to >= 0 && to < pos.count) dispatch({ type: 'moveQuestion', sectionId: section.id, uid: p.uid, index: to });
    else if (delta < 0 && pos.prev) dispatch({ type: 'moveQuestion', sectionId: section.id, uid: p.uid, toSectionId: pos.prev.id, index: pos.prev.problems.length });
    else if (delta > 0 && pos.next) dispatch({ type: 'moveQuestion', sectionId: section.id, uid: p.uid, toSectionId: pos.next.id, index: 0 });
  };

  const uploadImage = async (file: File) => {
    try {
      const img = await imageFromFile(file, { maxDim: 1200, maxChars: IMAGE_UPLOAD_CHARS });
      update({ image: { ...img, alt: p.image?.alt ?? file.name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' '), size: p.image?.size ?? (info ? 'large' : 'medium') } });
      setImageError('');
    } catch (e) {
      setImageError(e instanceof ImageError ? e.message : 'Could not read this image.');
    }
  };

  const dropTarget = drag.target?.sectionId === section.id ? drag.target.index : -1;
  const dropClass = dropTarget === pos.index ? ' q-drop-before' : dropTarget === pos.index + 1 && pos.index === pos.count - 1 ? ' q-drop-after' : '';

  return (
    <article
      ref={cardRef}
      className={`q-card${expanded ? ' is-open' : ''}${info ? ' q-card-info' : ''}${dropClass}`}
      aria-labelledby={`${id}-title`}
      data-uid={p.uid}
      onDragOver={(e) => {
        e.preventDefault();
        const r = e.currentTarget.getBoundingClientRect();
        drag.over(section.id, e.clientY - r.top < r.height / 2 ? pos.index : pos.index + 1);
      }}
      onDrop={(e) => {
        e.preventDefault();
        const r = e.currentTarget.getBoundingClientRect();
        drag.drop(section.id, e.clientY - r.top < r.height / 2 ? pos.index : pos.index + 1);
      }}
    >
      <header className="q-head">
        <span
          className="q-drag"
          draggable
          title="Drag to reorder"
          aria-hidden="true"
          onDragStart={(e) => {
            drag.start(section.id, p.uid);
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', p.uid);
            if (cardRef.current) e.dataTransfer.setDragImage(cardRef.current, 16, 16);
          }}
          onDragEnd={drag.end}
        >
          ⠿
        </span>
        <button type="button" className="q-toggle" aria-expanded={expanded} aria-controls={`${id}-body`} onClick={() => onToggle(p.uid)}>
          <span className="q-num" aria-hidden="true">
            {info ? '¶' : `${number}.`}
          </span>
          <span className="q-titles">
            <span id={`${id}-title`} className="q-type">
              {label} · {questionTypeLabel(type)}
              {!info && p.points ? <span className="q-pts"> · {pointsLabel(p.points)}</span> : null}
            </span>
            {!expanded && <span className="q-summary">{summary(p) ? <RichText text={summary(p)} output="html" /> : <span className="muted">(empty)</span>}</span>}
          </span>
        </button>
        <div className="q-actions">
          <button type="button" className="icon-btn" aria-label={`Move ${label} up`} title="Move up" disabled={pos.index === 0 && !pos.prev} onClick={() => move(-1)}>
            ↑
          </button>
          <button type="button" className="icon-btn" aria-label={`Move ${label} down`} title="Move down" disabled={pos.index === pos.count - 1 && !pos.next} onClick={() => move(1)}>
            ↓
          </button>
          <button type="button" className="icon-btn" aria-label={`Duplicate ${label}`} title="Duplicate" onClick={() => onDuplicate(section, p)}>
            ⧉
          </button>
          <button type="button" className="icon-btn icon-danger" aria-label={`Delete ${label}`} title="Delete" onClick={() => onDelete(section, p)}>
            ✕
          </button>
        </div>
      </header>

      {expanded && (
        <div className="q-body" id={`${id}-body`}>
          <div className="field-row">
            <label className="field grow">
              <span>Type</span>
              <select value={type} onChange={(e) => dispatch({ type: 'setQuestionType', sectionId: section.id, uid: p.uid, qtype: e.target.value as QuestionType })}>
                {QUESTION_TYPES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
            {!info && (
              <label className="field field-points">
                <span>Points</span>
                <input type="number" min={0} max={1000} step={0.5} value={p.points ?? 0} onChange={(e) => update({ points: Number(e.target.value) || 0 })} />
              </label>
            )}
          </div>

          {info && (
            <div className="field">
              <span id={`${id}-style`}>Show as</span>
              <div className="segmented" role="radiogroup" aria-labelledby={`${id}-style`}>
                {INFO_STYLES.map(([v, text]) => (
                  <button key={v} type="button" role="radio" aria-checked={(p.infoStyle ?? 'text') === v} className={(p.infoStyle ?? 'text') === v ? 'on' : ''} onClick={() => update({ infoStyle: v })}>
                    {text}
                  </button>
                ))}
              </div>
            </div>
          )}
          {info && p.infoStyle === 'passage' && (
            <>
              <label className="field">
                <span>Title (optional)</span>
                <SnippetInput value={p.title ?? ''} maxLength={300} placeholder="e.g. Excerpt from “The Gift of the Magi”" onChange={(v) => update({ title: v || undefined })} />
              </label>
              <label className="check q-check">
                <input type="checkbox" checked={p.lineNumbers === true} onChange={(e) => update({ lineNumbers: e.target.checked || undefined })} />
                Line numbers (every fifth line; each line break starts a new line)
              </label>
            </>
          )}

          <label className="field">
            <span>{info && p.infoStyle === 'passage' ? 'Passage' : TEXT_LABEL[type]}</span>
            <SnippetArea
              ref={textRef}
              rows={info && p.infoStyle === 'passage' ? 8 : 3}
              value={p.question}
              placeholder={type === 'fill' ? 'e.g. The capital of France is [[Paris]].' : SUBJECT_PRESETS[subject].placeholder}
              onChange={(v) => update({ question: v })}
            />
          </label>
          {type === 'fill' && (
            <div className="q-inline-actions">
              <button type="button" className="btn btn-small" onMouseDown={(e) => e.preventDefault()} onClick={addBlank}>
                + Blank
              </button>
              <span className="hint-inline">Type the answer between double brackets: [[answer]]. Students see a line; the key shows the answer.</span>
            </div>
          )}
          {p.question.trim() && (
            <div className="q-preview" aria-label="Preview">
              {type === 'fill' ? <FillText text={p.question} teacher output="html" keyColor="#c62828" /> : <RichText text={p.question} output="html" />}
            </div>
          )}

          {(type === 'mc' || type === 'tf') && (
            <fieldset className="q-choices">
              <legend>{type === 'tf' ? 'Correct answer' : 'Choices — select the correct one'}</legend>
              {(p.choices ?? []).map((c, i) => (
                <div key={i} className="q-choice">
                  <input type="radio" name={`${id}-correct`} checked={p.correct === i} aria-label={`${type === 'tf' ? c : `Choice ${choiceLetter(i)}`} is correct`} onChange={() => update({ correct: i })} />
                  {type === 'tf' ? (
                    <span className="q-tf-label">{c}</span>
                  ) : (
                    <>
                      <span className="q-letter" aria-hidden="true">
                        {choiceLetter(i)})
                      </span>
                      <SnippetInput value={c} aria-label={`Choice ${choiceLetter(i)}`} onChange={(v) => update({ choices: p.choices!.map((x, j) => (j === i ? v : x)) })} />
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`Remove choice ${choiceLetter(i)}`}
                        disabled={(p.choices?.length ?? 0) <= MIN_CHOICES}
                        onClick={() => {
                          const choices = p.choices!.filter((_, j) => j !== i);
                          const correct = p.correct === i ? 0 : p.correct! > i ? p.correct! - 1 : p.correct!;
                          update({ choices, correct });
                        }}
                      >
                        ✕
                      </button>
                    </>
                  )}
                </div>
              ))}
              {type === 'mc' && (
                <div className="q-inline-actions">
                  <button type="button" className="btn btn-small" disabled={(p.choices?.length ?? 0) >= MAX_CHOICES} onClick={() => update({ choices: [...(p.choices ?? []), ''] })}>
                    + Choice
                  </button>
                  <label className="check">
                    <input type="checkbox" checked={p.shuffle === true} onChange={(e) => update({ shuffle: e.target.checked || undefined })} />
                    Shuffle when printing
                  </label>
                </div>
              )}
            </fieldset>
          )}

          {type === 'match' && (
            <fieldset className="q-pairs">
              <legend>Pairs — prompt and its match</legend>
              {(p.pairs ?? []).map((pair, i) => (
                <div key={i} className="q-pair">
                  <span className="q-letter" aria-hidden="true">
                    {i + 1}.
                  </span>
                  <SnippetInput value={pair.left} placeholder="Prompt" aria-label={`Prompt ${i + 1}`} onChange={(v) => update({ pairs: p.pairs!.map((x, j) => (j === i ? { ...x, left: v } : x)) })} />
                  <span aria-hidden="true">→</span>
                  <SnippetInput value={pair.right} placeholder="Match" aria-label={`Match for prompt ${i + 1}`} onChange={(v) => update({ pairs: p.pairs!.map((x, j) => (j === i ? { ...x, right: v } : x)) })} />
                  <button type="button" className="icon-btn" aria-label={`Remove pair ${i + 1}`} disabled={(p.pairs?.length ?? 0) <= 1} onClick={() => update({ pairs: p.pairs!.filter((_, j) => j !== i) })}>
                    ✕
                  </button>
                </div>
              ))}
              <div className="q-inline-actions">
                <button type="button" className="btn btn-small" disabled={(p.pairs?.length ?? 0) >= MAX_PAIRS} onClick={() => update({ pairs: [...(p.pairs ?? []), { left: '', right: '' }] })}>
                  + Pair
                </button>
                <label className="check">
                  <input type="checkbox" checked={p.shuffle === true} onChange={(e) => update({ shuffle: e.target.checked })} />
                  Shuffle the answer column
                </label>
              </div>
              <p className="hint">Leave a prompt empty to add an extra answer that matches nothing.</p>
            </fieldset>
          )}

          {(type === 'short' || type === 'essay') && (
            <Stepper label="Answer lines" value={p.lines ?? 1} min={type === 'essay' ? 1 : 0} max={MAX_LINES} onChange={(lines) => update({ lines })} />
          )}
          {(type === 'short' || type === 'essay' || type === 'fill') && (
            <label className="field">
              <span>{type === 'short' ? 'Answer (key)' : type === 'essay' ? 'Sample answer or rubric (key, optional)' : 'Answer for ___ blanks (key, optional)'}</span>
              <SnippetArea rows={type === 'essay' ? 3 : 1} className="q-answer" value={p.answer} onChange={(v) => update({ answer: v })} />
            </label>
          )}

          <details className="q-more" open={Boolean(p.image || p.explanation)}>
            <summary>{info ? 'Image' : 'Image and explanation'}</summary>
            <div className="field">
              <span id={`${id}-img`}>Image</span>
              <div className="logo-row">
                {p.image && <img className="logo-thumb" src={p.image.src} alt="" />}
                <button type="button" className="btn btn-small" aria-describedby={`${id}-img`} onClick={() => fileRef.current?.click()}>
                  {p.image ? 'Replace…' : 'Add image…'}
                </button>
                {p.image && (
                  <button type="button" className="btn btn-small btn-quiet" onClick={() => update({ image: undefined })}>
                    Remove
                  </button>
                )}
                <input
                  ref={fileRef}
                  type="file"
                  accept={ACCEPT_IMAGES}
                  hidden
                  aria-label={`Image for ${label}`}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void uploadImage(f);
                  }}
                />
              </div>
              {imageError && (
                <span className="field-error" role="alert">
                  {imageError}
                </span>
              )}
            </div>
            {p.image && (
              <>
                <label className="field">
                  <span>Alt text (describes the image)</span>
                  <input type="text" value={p.image.alt} maxLength={300} onChange={(e) => update({ image: { ...p.image!, alt: e.target.value } })} />
                </label>
                <div className="field">
                  <span id={`${id}-isize`}>Image size</span>
                  <div className="segmented" role="radiogroup" aria-labelledby={`${id}-isize`}>
                    {IMAGE_SIZES.map(([v, text]) => (
                      <button key={v} type="button" role="radio" aria-checked={p.image!.size === v} className={p.image!.size === v ? 'on' : ''} onClick={() => update({ image: { ...p.image!, size: v } })}>
                        {text}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
            {!info && (
              <label className="field">
                <span>Explanation (answer key only)</span>
                <SnippetArea rows={2} value={p.explanation ?? ''} onChange={(v) => update({ explanation: v || undefined })} />
              </label>
            )}
          </details>
        </div>
      )}
    </article>
  );
});
