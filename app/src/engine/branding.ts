/**
 * Page style ("branding") of a printed document: school name, logo, header
 * lines, accent colour, font, title style, page border and footer text.
 *
 * Branding is saved with each document. It never touches the
 * "Made with OpenInfinite" mark in the page footer (see PageFooter).
 */

export type BrandFont = 'sans' | 'serif' | 'rounded' | 'dyslexic';
export type LogoPlacement = 'left' | 'center' | 'right';
export type TitleSize = 'small' | 'normal' | 'large' | 'xlarge';
export type TitleAlign = 'left' | 'center';
export type PageBorder = 'none' | 'thin' | 'thick' | 'double';

/** An embedded image (data URL) with its pixel size, so layout is known before it decodes. */
export interface EmbeddedImage {
  src: string;
  w: number;
  h: number;
}

export interface Branding {
  /** School or organisation name, printed above the title. */
  org: string;
  logo?: EmbeddedImage;
  logoPlacement: LogoPlacement;
  /** Up to three extra header lines (teacher, course, address…), newline-separated. */
  headerLines: string;
  /** `#rrggbb`, or '' for the classic black rule and red answer key. */
  accent: string;
  font: BrandFont;
  titleSize: TitleSize;
  titleAlign: TitleAlign;
  border: PageBorder;
  /** Left-hand footer text (replaces the document title there), e.g. "© Lincoln High — Unit 3 Test". */
  footerText: string;
}

export const BRAND_FONTS: ReadonlyArray<{ id: BrandFont; label: string; help: string }> = [
  { id: 'sans', label: 'Sans-serif', help: 'Clean and neutral (default).' },
  { id: 'serif', label: 'Serif', help: 'Traditional book look.' },
  { id: 'rounded', label: 'Friendly', help: 'Rounded, informal letterforms where available.' },
  { id: 'dyslexic', label: 'Dyslexia-friendly', help: 'OpenDyslexic (bundled) with extra letter and line spacing.' },
];

export const TITLE_SIZES: ReadonlyArray<[TitleSize, string]> = [
  ['small', 'S'],
  ['normal', 'M'],
  ['large', 'L'],
  ['xlarge', 'XL'],
];

export const PAGE_BORDERS: ReadonlyArray<[PageBorder, string]> = [
  ['none', 'None'],
  ['thin', 'Thin'],
  ['thick', 'Thick'],
  ['double', 'Double'],
];

/** Limits for embedded images (characters of the data URL). */
export const LOGO_MAX_CHARS = 300_000;
export const IMAGE_MAX_CHARS = 800_000;
/** Upload targets (the import caps above leave headroom for files from elsewhere). */
export const LOGO_UPLOAD_CHARS = 200_000;
export const IMAGE_UPLOAD_CHARS = 450_000;

export const MAX_HEADER_LINES = 3;

export function defaultBranding(): Branding {
  return {
    org: '',
    logoPlacement: 'left',
    headerLines: '',
    accent: '',
    font: 'sans',
    titleSize: 'normal',
    titleAlign: 'left',
    border: 'none',
    footerText: '',
  };
}

/** True when the branding prints exactly like an unbranded page. */
export function isClassic(b: Branding): boolean {
  const d = defaultBranding();
  return (Object.keys(d) as Array<keyof Branding>).every((k) => b[k] === d[k]) && !b.logo;
}

// ---------------------------------------------------------------- sanitising

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed as readonly unknown[]).includes(v) ? (v as T) : fallback;

const DATA_IMAGE = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

/** A raster data-URL image of at most `maxChars`, or undefined. (SVG and remote URLs are refused.) */
export function sanitizeImage(x: unknown, maxChars: number): EmbeddedImage | undefined {
  if (!isObj(x) || typeof x.src !== 'string' || x.src.length > maxChars || !DATA_IMAGE.test(x.src)) return undefined;
  const w = Number(x.w);
  const h = Number(x.h);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w < 1 || h < 1 || w > 10000 || h > 10000) return undefined;
  return { src: x.src, w: Math.round(w), h: Math.round(h) };
}

export function sanitizeAccent(v: unknown): string {
  return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : '';
}

const str = (x: unknown, max: number): string => (typeof x === 'string' ? x.slice(0, max) : '');

export function sanitizeBranding(x: unknown): Branding {
  const d = defaultBranding();
  if (!isObj(x)) return d;
  const out: Branding = {
    org: str(x.org, 120),
    logoPlacement: pick(x.logoPlacement, ['left', 'center', 'right'] as const, d.logoPlacement),
    headerLines: str(x.headerLines, 400).split('\n').slice(0, MAX_HEADER_LINES).map((l) => l.slice(0, 120)).join('\n'),
    accent: sanitizeAccent(x.accent),
    font: pick(x.font, ['sans', 'serif', 'rounded', 'dyslexic'] as const, d.font),
    titleSize: pick(x.titleSize, ['small', 'normal', 'large', 'xlarge'] as const, d.titleSize),
    titleAlign: pick(x.titleAlign, ['left', 'center'] as const, d.titleAlign),
    border: pick(x.border, ['none', 'thin', 'thick', 'double'] as const, d.border),
    footerText: str(x.footerText, 120).replace(/\n/g, ' '),
  };
  const logo = sanitizeImage(x.logo, LOGO_MAX_CHARS);
  if (logo) out.logo = logo;
  return out;
}

// ---------------------------------------------------------------- colour

function channel(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
}

export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG contrast ratio of a colour against white paper. */
export function contrastOnWhite(hex: string): number {
  return 1.05 / (luminance(hex) + 0.05);
}

/** The accent, darkened just enough to reach `ratio` against white (4.5 = WCAG AA for text). */
export function readableOnWhite(hex: string, ratio = 4.5): string {
  let c = rgb(hex);
  for (let i = 0; i < 40 && contrastOnWhite(toHex(c)) < ratio; i++) c = c.map((v) => v * 0.92) as [number, number, number];
  return toHex(c);
}

export const CLASSIC_KEY_COLOR = '#c62828';

/** Colours used on the page: rules/headings and the answer-key ink. */
export function pageColors(b: Branding): { rule: string; key: string; keySoft: string; heading: string } {
  if (!b.accent) return { rule: '#000000', key: CLASSIC_KEY_COLOR, keySoft: '#8e1b1b', heading: '#000000' };
  // Rules are graphics (3:1 is enough); text in the accent needs 4.5:1.
  const key = readableOnWhite(b.accent, 4.5);
  return { rule: readableOnWhite(b.accent, 3), key, keySoft: readableOnWhite(key, 7), heading: key };
}
