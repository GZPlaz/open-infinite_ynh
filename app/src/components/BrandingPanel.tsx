/**
 * "Page style": school name, logo, header lines, accent colour, font, title,
 * border and footer text. Applies to the printed page in both areas.
 */
import { useId, useRef, useState } from 'react';
import {
  BRAND_FONTS,
  contrastOnWhite,
  defaultBranding,
  LOGO_UPLOAD_CHARS,
  MAX_HEADER_LINES,
  PAGE_BORDERS,
  TITLE_SIZES,
  type BrandFont,
  type Branding,
  type LogoPlacement,
  type PageBorder,
  type TitleAlign,
  type TitleSize,
} from '../engine/branding';
import { ACCEPT_IMAGES, ImageError, imageFromFile } from '../export/image';
import { loadDefaultBranding, saveDefaultBranding } from '../state/storage';
import { useDispatch, useStore } from '../state/store';
import { Panel, Segmented } from './ui';

const SWATCHES = ['#1f4e9e', '#0b6e4f', '#8a1c1c', '#6a3d9a', '#b45309', '#0e7490'];

export function BrandingPanel({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const { ws } = useStore();
  const dispatch = useDispatch();
  const b = ws.branding;
  const set = (patch: Partial<Branding>) => dispatch({ type: 'branding', patch });
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [hasDefault, setHasDefault] = useState(() => loadDefaultBranding() !== null);
  const id = useId();

  const uploadLogo = async (file: File) => {
    try {
      const logo = await imageFromFile(file, { maxDim: 600, maxChars: LOGO_UPLOAD_CHARS, preferPng: true });
      set({ logo });
      setError('');
    } catch (e) {
      setError(e instanceof ImageError ? e.message : 'Could not read this image.');
    }
  };

  const lowContrast = b.accent && contrastOnWhite(b.accent) < 4.5;

  return (
    <Panel title="Page style" defaultOpen={defaultOpen}>
      <p className="hint">School name, logo, colours and fonts for the printed page. Saved with this document.</p>
      <label className="field">
        <span>School or organisation</span>
        <input type="text" value={b.org} maxLength={120} placeholder="e.g. Lincoln High School" onChange={(e) => set({ org: e.target.value })} />
      </label>
      <label className="field">
        <span>Header lines (up to {MAX_HEADER_LINES})</span>
        <textarea
          rows={2}
          className="plain-textarea"
          value={b.headerLines}
          placeholder={'Ms. Rivera · Room 214\nAlgebra I, Period 3'}
          onChange={(e) => set({ headerLines: e.target.value.split('\n').slice(0, MAX_HEADER_LINES).join('\n') })}
        />
      </label>

      <div className="field">
        <span id={`${id}-logo`}>Logo</span>
        <div className="logo-row">
          {b.logo ? <img className="logo-thumb" src={b.logo.src} alt="Current logo" /> : <span className="logo-empty muted">No logo</span>}
          <button type="button" className="btn" aria-describedby={`${id}-logo`} onClick={() => fileRef.current?.click()}>
            {b.logo ? 'Replace…' : 'Upload logo…'}
          </button>
          {b.logo && (
            <button type="button" className="btn btn-quiet" onClick={() => set({ logo: undefined })}>
              Remove
            </button>
          )}
          <input
            ref={fileRef}
            type="file"
            accept={ACCEPT_IMAGES}
            hidden
            aria-label="Logo image file"
            data-testid="logo-file"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void uploadLogo(f);
            }}
          />
        </div>
        {error && (
          <span className="field-error" role="alert">
            {error}
          </span>
        )}
      </div>
      {(b.logo || b.org || b.headerLines) && (
        <Segmented<LogoPlacement>
          label="Logo and name placement"
          value={b.logoPlacement}
          options={[
            ['left', 'Left'],
            ['center', 'Centre'],
            ['right', 'Right'],
          ]}
          onChange={(logoPlacement) => set({ logoPlacement })}
        />
      )}

      <div className="field">
        <span id={`${id}-accent`}>Accent colour</span>
        <div className="swatches" role="group" aria-labelledby={`${id}-accent`}>
          <button type="button" className={`swatch swatch-none${!b.accent ? ' on' : ''}`} aria-pressed={!b.accent} title="Classic (black rules, red answer key)" onClick={() => set({ accent: '' })}>
            <span className="visually-hidden">Classic</span>
          </button>
          {SWATCHES.map((c) => (
            <button key={c} type="button" className={`swatch${b.accent === c ? ' on' : ''}`} style={{ background: c }} aria-pressed={b.accent === c} title={c} aria-label={`Accent ${c}`} onClick={() => set({ accent: c })} />
          ))}
          <label className="swatch-custom" title="Custom colour">
            <input type="color" aria-label="Custom accent colour" value={b.accent || '#1f4e9e'} onChange={(e) => set({ accent: e.target.value })} />
          </label>
        </div>
        <span className="hint-inline">
          {b.accent ? (lowContrast ? 'Light colour: darkened on the page so answers stay readable.' : 'Used for title rules, headings and the answer key.') : 'Classic: black rules and a red answer key.'}
        </span>
      </div>

      <label className="field">
        <span>Font</span>
        <select value={b.font} onChange={(e) => set({ font: e.target.value as BrandFont })}>
          {BRAND_FONTS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label} — {f.help}
            </option>
          ))}
        </select>
      </label>
      <div className="field-row">
        <Segmented<TitleSize> label="Title size" value={b.titleSize} options={[...TITLE_SIZES]} onChange={(titleSize) => set({ titleSize })} />
        <Segmented<TitleAlign>
          label="Title alignment"
          value={b.titleAlign}
          options={[
            ['left', 'Left'],
            ['center', 'Centre'],
          ]}
          onChange={(titleAlign) => set({ titleAlign })}
        />
      </div>
      <Segmented<PageBorder> label="Page border" value={b.border} options={[...PAGE_BORDERS]} onChange={(border) => set({ border })} />
      <label className="field">
        <span>Footer text (left)</span>
        <input type="text" value={b.footerText} maxLength={120} placeholder="e.g. © Lincoln High — Unit 3 Test" onChange={(e) => set({ footerText: e.target.value })} />
      </label>
      <p className="hint">Page numbers and the “Made with OpenInfinite” mark keep their place on the right of the footer.</p>

      <div className="branding-actions">
        <button
          type="button"
          className="btn"
          onClick={() => {
            const ok = saveDefaultBranding(b);
            setHasDefault(ok || hasDefault);
            setStatus(ok ? 'Saved as your default for new documents.' : 'Could not save: browser storage is full or disabled.');
          }}
        >
          Save as my default
        </button>
        <button
          type="button"
          className="btn"
          disabled={!hasDefault}
          onClick={() => {
            const d = loadDefaultBranding();
            if (d) set({ ...d, logo: d.logo });
          }}
        >
          Use my default
        </button>
        <button type="button" className="btn btn-quiet" onClick={() => set({ ...defaultBranding(), logo: undefined })}>
          Reset
        </button>
      </div>
      {status && (
        <p className="hint" role="status">
          {status}
        </p>
      )}
    </Panel>
  );
}
