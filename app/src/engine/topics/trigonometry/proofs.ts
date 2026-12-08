/**
 * Random trig identities with complete proofs.
 *
 * An identity is built by a random walk: start from a simple expression and
 * apply random identity-preserving rewrite rules (quotient, reciprocal,
 * Pythagorean, double-angle, splitting / combining fractions, multiplying by a
 * conjugate, …). The final expression and the start form the identity; the
 * walk read backwards is a step-by-step proof, each step naming its identity.
 */
import { Frac } from '../../fraction';
import type { Rng } from '../../rng';
import { cosExact, Exact, piTex, sinExact, trigExact } from './exact';

export type Fn = 'sin' | 'cos' | 'tan' | 'cot' | 'sec' | 'csc';

export type E =
  | { k: 'n'; v: number }
  | { k: 'f'; f: Fn; p: number; two: boolean }
  | { k: 's'; t: Term[] }
  | { k: 'p'; c: number; fs: E[] }
  | { k: 'q'; n: E; d: E }
  /** f(m·x + q·π/12): shifted, multiple (3x) or constant (m = 0) arguments. */
  | { k: 'g'; f: 'sin' | 'cos' | 'tan'; m: number; q: number }
  /** A constant p/q·√r coefficient (simplified radical form). */
  | { k: 'r'; c: Exact };

export interface Term {
  neg: boolean;
  e: E;
}

export const N = (v: number): E => ({ k: 'n', v });
export const F = (f: Fn, p = 1, two = false): E => ({ k: 'f', f, p, two });
export const S = (...t: Array<[boolean, E]>): E => ({ k: 's', t: t.map(([neg, e]) => ({ neg, e })) });
export const P = (c: number, ...fs: E[]): E => ({ k: 'p', c, fs });
export const Q = (n: E, d: E): E => ({ k: 'q', n, d });
export const G = (f: 'sin' | 'cos' | 'tan', m: number, q: number): E => ({ k: 'g', f, m, q });
export const R = (c: Exact): E => ({ k: 'r', c });
const plus = (e: E): [boolean, E] => [false, e];
const minus = (e: E): [boolean, E] => [true, e];

// ---------------------------------------------------------------- normal form, TeX, value, width

/** Flatten nested sums / products, fold constants, merge equal function factors. */
export function norm(e: E): E {
  switch (e.k) {
    case 'n':
    case 'f':
    case 'g':
      return e;
    case 'r':
      return e.c.isRational() && e.c.rational().isInt() ? N(e.c.rational().n) : e;
    case 'q': {
      const n = norm(e.n);
      const d = norm(e.d);
      if (d.k === 'n' && d.v === 1) return n;
      // no complex fractions: (a/b)/c = a/(bc), a/(b/c) = ac/b
      if (n.k === 'q') return norm(Q(n.n, P(1, n.d, d)));
      if (d.k === 'q') return norm(Q(P(1, n, d.d), d.n));
      return Q(n, d);
    }
    case 's': {
      const out: Term[] = [];
      for (const t of e.t) {
        let x = norm(t.e);
        let neg = t.neg;
        // a negative coefficient becomes a minus sign
        if (x.k === 'n' && x.v < 0) {
          x = N(-x.v);
          neg = !neg;
        }
        if (x.k === 's') x.t.forEach((u) => out.push({ neg: u.neg !== neg, e: u.e }));
        else out.push({ neg, e: x });
      }
      if (out.length === 1 && !out[0]!.neg) return out[0]!.e;
      return { k: 's', t: out };
    }
    case 'p': {
      let c = e.c;
      let rc = Exact.ONE;
      const fs: E[] = [];
      const push = (x: E) => {
        if (x.k === 'n') c *= x.v;
        else if (x.k === 'r') rc = rc.mul(x.c);
        else if (x.k === 'p') {
          c *= x.c;
          x.fs.forEach(push);
        } else if (x.k === 'f') {
          const i = fs.findIndex((y) => y.k === 'f' && y.f === x.f && y.two === x.two);
          if (i >= 0) {
            const y = fs[i] as Extract<E, { k: 'f' }>;
            fs[i] = F(x.f, y.p + x.p, x.two);
          } else fs.push(x);
        } else fs.push(x);
      };
      e.fs.map(norm).forEach(push);
      // fold the numeric coefficient: an integer stays c, a radical or fraction becomes a leading r factor
      const coef = rc.scale(c);
      if (coef.isZero()) return N(0);
      if (coef.value < 0) return norm(S(minus(P(1, R(coef.neg()), ...fs))));
      if (coef.isRational() && coef.rational().isInt()) c = coef.rational().n;
      else {
        c = 1;
        fs.unshift(R(coef));
      }
      // a product containing fractions is written as one fraction
      const qi = fs.findIndex((x) => x.k === 'q');
      if (qi >= 0) {
        const q = fs[qi] as Extract<E, { k: 'q' }>;
        return norm(Q(P(c, ...fs.filter((_, i) => i !== qi), q.n), q.d));
      }
      if (fs.length === 0) return N(c);
      if (c === 1 && fs.length === 1) return fs[0]!;
      // functions first, then sums and fractions
      const rank = (x: E) => (x.k === 'r' ? -1 : x.k === 'f' ? 0 : x.k === 's' ? 1 : 2);
      fs.sort((a, b) => rank(a) - rank(b));
      return { k: 'p', c, fs };
    }
  }
}

export function tex(e: E, v: string): string {
  switch (e.k) {
    case 'n':
      return String(e.v);
    case 'f':
      return `\\${e.f}${e.p > 1 ? `^{${e.p}}` : ''} ${e.two ? `2${v}` : v}`;
    case 'q':
      return `\\frac{${tex(e.n, v)}}{${tex(e.d, v)}}`;
    case 'r':
      return e.c.toTex();
    case 'g': {
      const c = e.q === 0 ? '' : piTex(new Frac(Math.abs(e.q), 12));
      if (e.m === 0) return `\\${e.f} ${c}`;
      if (e.q === 0) return `\\${e.f} ${e.m}${v}`;
      const mx = e.m === 1 ? v : `${e.m}${v}`;
      const arg = e.m < 0 ? `${c} - ${Math.abs(e.m) === 1 ? '' : Math.abs(e.m)}${v}` : `${mx} ${e.q > 0 ? '+' : '-'} ${c}`;
      return `\\${e.f}\\left(${arg}\\right)`;
    }
    case 's':
      return e.t
        .map((t, i) => {
          const body = t.e.k === 's' ? `\\left(${tex(t.e, v)}\\right)` : tex(t.e, v);
          return i === 0 ? `${t.neg ? '-' : ''}${body}` : ` ${t.neg ? '-' : '+'} ${body}`;
        })
        .join('');
    case 'p':
      return `${e.c === 1 ? '' : e.c}${e.fs.map((x) => (x.k !== 's' ? tex(x, v) : tex(x, v).includes('\\frac') ? `\\left(${tex(x, v)}\\right)` : `(${tex(x, v)})`)).join('')}`;
  }
}

const FNV: Record<Fn, (x: number) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  cot: (x) => Math.cos(x) / Math.sin(x),
  sec: (x) => 1 / Math.cos(x),
  csc: (x) => 1 / Math.sin(x),
};

export function value(e: E, x: number): number {
  switch (e.k) {
    case 'n':
      return e.v;
    case 'f':
      return FNV[e.f](e.two ? 2 * x : x) ** e.p;
    case 'q':
      return value(e.n, x) / value(e.d, x);
    case 'r':
      return e.c.value;
    case 'g': {
      const y = FNV[e.f](e.m * x + (e.q * Math.PI) / 12);
      return Math.abs(y) < 1e-12 ? 0 : y;
    }
    case 's':
      return e.t.reduce((s, t) => s + (t.neg ? -1 : 1) * value(t.e, x), 0);
    case 'p':
      return e.fs.reduce((s, f) => s * value(f, x), e.c);
  }
}

/** Rough printed width in characters (fractions stack). */
export function width(e: E): number {
  switch (e.k) {
    case 'n':
      return String(e.v).length;
    case 'f':
      return 5 + (e.p > 1 ? 1 : 0) + (e.two ? 1 : 0);
    case 'q':
      return Math.max(width(e.n), width(e.d)) + 1;
    case 'g':
      return e.m === 0 || e.q === 0 ? 5 : 11;
    case 'r':
      return e.c.toTex().includes('sqrt') ? 2 : e.c.toTex().includes('frac') ? 1 : e.c.toTex().length;
    case 's':
      return e.t.reduce((s, t) => s + width(t.e) + (t.e.k === 's' ? 2 : 0), 0) + 3 * (e.t.length - 1) + (e.t[0]?.neg ? 1 : 0);
    case 'p':
      return (e.c === 1 ? 0 : String(e.c).length) + e.fs.reduce((s, f) => s + width(f) + (f.k === 's' ? 2 : 0), 0);
  }
}

const key = (e: E) => tex(e, 'x');

/** No sum with two constants or a repeated term (such as 1 − 1 + …). */
function tidy(e: E): boolean {
  if (e.k === 's') {
    if (e.t.filter((t) => t.e.k === 'n').length > 1) return false;
    const keys = e.t.map((t) => key(t.e));
    if (new Set(keys).size !== keys.length) return false;
    return e.t.every((t) => tidy(t.e));
  }
  if (e.k === 'p') return e.fs.every(tidy);
  if (e.k === 'q') return key(e.n) !== key(e.d) && tidy(e.n) && tidy(e.d);
  return true;
}

/** A fraction whose numerator and denominator visibly share a factor (cos x and cos² x count). */
function visibleCommonFactor(e: E): boolean {
  if (e.k === 's') return e.t.some((t) => visibleCommonFactor(t.e));
  if (e.k === 'p') return e.fs.some(visibleCommonFactor);
  if (e.k !== 'q') return false;
  const base = (x: E) => (x.k === 'f' ? `${x.f}${x.two ? '2' : ''}` : key(x));
  const facs = (x: E) => (x.k === 'p' ? x.fs : [x]).filter((y) => y.k !== 'n').map(base);
  const dn = new Set(facs(e.d));
  return facs(e.n).some((b) => dn.has(b)) || visibleCommonFactor(e.n) || visibleCommonFactor(e.d);
}
const same = (a: E, b: E) => key(a) === key(b);

// ---------------------------------------------------------------- rewrite rules

export type RuleName =
  | 'quotient'
  | 'quotientRev'
  | 'reciprocal'
  | 'reciprocalRev'
  | 'pyth'
  | 'pythRev'
  | 'one'
  | 'double'
  | 'doubleRev'
  | 'split'
  | 'combine'
  | 'distribute'
  | 'mulBy'
  | 'mulConj'
  | 'cancel'
  | 'conjExpand'
  | 'conjCollapse'
  | 'shift'
  | 'tanShift'
  | 'sum3'
  | 'sum3Rev'
  | 'diff2x'
  | 'pairShift'
  | 'cofunc';

/** A rewrite of one node; `label` describes the step in proof direction (after → before). */
interface Rewrite {
  e: E;
  label: string;
  rule: RuleName;
  /**
   * Multi-line moves: intermediate forms in walk order (from the original node
   * towards `e`), each with the label of the proof step from it back to the form before.
   */
  vias?: Array<{ e: E; label: string }>;
  /** Only valid where a leading minus sign reads cleanly (a term of a sum, a numerator, the whole side). */
  signed?: boolean;
  /** A shorter version of another rewrite (special values used in the same step); used when the long one is too wide. */
  compact?: boolean;
}

const isF = (e: E, f: Fn, p = 1, two = false) => e.k === 'f' && e.f === f && e.p === p && e.two === two;
const isOne = (e: E) => e.k === 'n' && e.v === 1;

const QUOTIENT = 'Quotient identity';
const RECIPROCAL = 'Reciprocal identity';
const PYTHAGOREAN = 'Pythagorean identity';
const DOUBLE = 'Double-angle identity';

const SUM = 'Angle-sum identity';
const DIFF = 'Angle-difference identity';

/** fn of the x-part: m = 1 plain, else the 2x / 3x forms. */
const atX = (f: 'sin' | 'cos' | 'tan'): E => F(f);
const at0 = (f: 'sin' | 'cos' | 'tan', q: number): E => G(f, 0, q);

/**
 * Expansion of h(m·x + q·π/4) with m = ±1 by the sum / difference formula, with
 * the special angle kept as a constant factor: sin(x + π/2) = sin x cos π/2 + cos x sin π/2.
 */
function expandShift(h: 'sin' | 'cos' | 'tan', m: number, q: number): { e: E; label: string } {
  // arg = A ± B
  const plusSign = m > 0 ? q > 0 : false;
  const xFirst = m > 0;
  const c = Math.abs(q);
  const A = (f: 'sin' | 'cos' | 'tan') => (xFirst ? atX(f) : at0(f, c));
  const B = (f: 'sin' | 'cos' | 'tan') => (xFirst ? at0(f, c) : atX(f));
  const label = plusSign ? SUM : DIFF;
  if (h === 'sin') return { e: S(plus(P(1, A('sin'), B('cos'))), [!plusSign, P(1, A('cos'), B('sin'))]), label };
  if (h === 'cos') return { e: S(plus(P(1, A('cos'), B('cos'))), [plusSign, P(1, A('sin'), B('sin'))]), label };
  return { e: Q(S(plus(A('tan')), [!plusSign, B('tan')]), S(plus(N(1)), [plusSign, P(1, A('tan'), B('tan'))])), label };
}

/** Representations s·h(m·x + q·π/4) of a plain sin x, cos x or tan x (cofunction and special-angle identities). */
function shiftForms(f: Fn): Array<{ h: 'sin' | 'cos' | 'tan'; m: number; q: number; neg: boolean }> {
  if (f !== 'sin' && f !== 'cos' && f !== 'tan') return [];
  const out: Array<{ h: 'sin' | 'cos' | 'tan'; m: number; q: number; neg: boolean }> = [];
  const hs: Array<'sin' | 'cos' | 'tan'> = f === 'tan' ? ['tan'] : ['sin', 'cos'];
  for (const h of hs)
    for (const m of [1, -1])
      for (const q of m > 0 ? [6, -6, 12, -12, 18] : [6, 12, 18])
        for (const neg of [false, true]) {
          if (h === 'tan' && Math.abs(q) % 12 !== 0) continue;
          const g = G(h, m, q);
          const ok = [0.31, 0.9, 1.7, 2.6, -0.8, 4.1].every((x) => {
            const a = (neg ? -1 : 1) * value(g, x);
            const b = value(F(f), x);
            return Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(b));
          });
          if (ok) out.push({ h, m, q, neg });
        }
  return out;
}

/** The special values used, as TeX: `\cos \frac{\pi}{2} = 0, \sin \frac{\pi}{2} = 1`. */
function specialValues(q: number, fns: Array<'sin' | 'cos' | 'tan'>, v: string): string {
  return fns.map((f) => `${tex(at0(f, Math.abs(q)), v)} = ${trigExact(f, Math.abs(q) * 15)!.toTex()}`).join(', ');
}

/** h(m·x + q·π/12) written as a·sin x + b·cos x with exact (radical) coefficients. */
function radicalForm(h: 'sin' | 'cos', m: number, q: number): E {
  const deg = q * 15;
  const sc = sinExact(deg);
  const cc = cosExact(deg);
  // [coefficient, function] in the order of the expanded formula
  let terms: Array<[Exact, Fn]>;
  if (m > 0) terms = h === 'sin' ? [[cc, 'sin'], [sc, 'cos']] : [[cc, 'cos'], [sc.neg(), 'sin']];
  else terms = h === 'sin' ? [[sc, 'cos'], [cc.neg(), 'sin']] : [[cc, 'cos'], [sc, 'sin']];
  const kept = terms.filter(([c]) => !c.isZero());
  return norm({ k: 's', t: kept.map(([c, f]) => ({ neg: c.value < 0, e: P(1, R(c.value < 0 ? c.neg() : c), F(f)) })) });
}

interface GForm {
  h: 'sin' | 'cos';
  m: number;
  q: number;
}
const RAD_FORMS: GForm[] = [];
for (const h of ['sin', 'cos'] as const) {
  for (const q of [2, 3, 4, -2, -3, -4]) RAD_FORMS.push({ h, m: 1, q });
  for (const q of [2, 3, 4]) RAD_FORMS.push({ h, m: -1, q });
}

/** ±A ± B = k·T with A, B shifted by π/6, π/4 or π/3 (k = 1, √2, √3). */
interface Pair {
  a: GForm;
  b: GForm;
  negA: boolean;
  negB: boolean;
}
const PAIR_CACHE = new Map<string, Pair[]>();
function pairsFor(t: 'sin' | 'cos', k: Exact): Pair[] {
  const id = `${t}|${k.toTex()}`;
  const hit = PAIR_CACHE.get(id);
  if (hit) return hit;
  const xs = [0.31, 0.9, 1.7, 2.6, -0.8, 4.1];
  const val = (f: GForm, x: number) => value(G(f.h, f.m, f.q), x);
  const out: Pair[] = [];
  for (let i = 0; i < RAD_FORMS.length; i++)
    for (let j = i + 1; j < RAD_FORMS.length; j++)
      for (const negA of [false, true])
        for (const negB of [false, true]) {
          if (negA && negB) continue;
          const a = RAD_FORMS[i]!;
          const b = RAD_FORMS[j]!;
          if (Math.abs(a.q) !== Math.abs(b.q)) continue;
          const ok = xs.every((x) => Math.abs((negA ? -1 : 1) * val(a, x) + (negB ? -1 : 1) * val(b, x) - k.value * FNV[t](x)) < 1e-9);
          if (ok) out.push({ a, b, negA, negB });
        }
  PAIR_CACHE.set(id, out);
  return out;
}

const RAD_KS = [Exact.ONE, Exact.of(1, 2), Exact.of(1, 3)];

function rewrites(e: E, rng: Rng, v: string): Rewrite[] {
  const out: Rewrite[] = [];
  const add = (rule: RuleName, label: string, x: E) => out.push({ rule, label, e: x });
  // sin x or cos x (possibly times √2 or √3) as a sum or difference of two shifted functions
  const radTarget = (x: E): { t: 'sin' | 'cos'; k: Exact } | null => {
    if (x.k === 'f' && !x.two && x.p === 1 && (x.f === 'sin' || x.f === 'cos')) return { t: x.f, k: Exact.ONE };
    if (x.k === 'p' && x.c === 1 && x.fs.length === 2 && x.fs[0]!.k === 'r' && isF(x.fs[1]!, 'sin') !== isF(x.fs[1]!, 'cos')) {
      const f = x.fs[1] as Extract<E, { k: 'f' }>;
      return { t: f.f as 'sin' | 'cos', k: (x.fs[0] as Extract<E, { k: 'r' }>).c };
    }
    return null;
  };
  const rt = radTarget(e);
  if (rt && RAD_KS.some((k) => k.eq(rt.k))) {
    for (const pr of pairsFor(rt.t, rt.k)) {
      const ga = G(pr.a.h, pr.a.m, pr.a.q);
      const gb = G(pr.b.h, pr.b.m, pr.b.q);
      const ra = radicalForm(pr.a.h, pr.a.m, pr.a.q);
      const rb = radicalForm(pr.b.h, pr.b.m, pr.b.q);
      const ca = expandShift(pr.a.h, pr.a.m, pr.a.q);
      const cb = expandShift(pr.b.h, pr.b.m, pr.b.q);
      const two = (x: E, y: E) => ({ k: 's', t: [{ neg: pr.negA, e: x }, { neg: pr.negB, e: y }] }) as E;
      const vals = (f: GForm) => `${'$'}${specialValues(f.q, ['sin', 'cos'], v)}${'$'}`;
      // walk order: k·T ← rad A + rad B ← rad A + const B ← rad A + B ← const A + B ← A + B
      out.push({
        rule: 'pairShift',
        label: ca.label,
        e: two(ga, gb),
        vias: [
          { e: two(ra, rb), label: 'Combine like terms' },
          { e: two(ra, cb.e), label: `Special angles: ${vals(pr.b)}` },
          { e: two(ra, gb), label: cb.label },
          { e: two(ca.e, gb), label: `Special angles: ${vals(pr.a)}` },
        ],
      });
      // the same proof with each expansion and its special values in one step (for narrow lines)
      out.push({
        rule: 'pairShift',
        label: `${ca.label}: ${'$'}${tex(ga, v)} = ${tex(ca.e, v)}${'$'}, with ${vals(pr.a)}`,
        e: two(ga, gb),
        vias: [
          { e: two(ra, rb), label: 'Combine like terms' },
          { e: two(ra, gb), label: `${cb.label}: ${'$'}${tex(gb, v)} = ${tex(cb.e, v)}${'$'}, with ${vals(pr.b)}` },
        ],
        compact: true,
      });
    }
  }
  if (e.k === 'f' && !e.two && e.p === 1) {
    for (const form of shiftForms(e.f)) {
      const g = G(form.h, form.m, form.q);
      const ex = expandShift(form.h, form.m, form.q);
      const wrap = (x: E) => (form.neg ? S(minus(x)) : x);
      out.push({
        rule: 'shift',
        label: ex.label,
        e: wrap(g),
        vias: [{ e: wrap(ex.e), label: `Special angles: ${'$'}${specialValues(form.q, form.h === 'tan' ? ['tan'] : ['sin', 'cos'], v)}${'$'}` }],
        signed: form.neg,
      });
    }
    // sin x = sin(2x − x), cos x = cos(2x − x)
    if (e.f === 'sin') add('diff2x', `${DIFF} with ${'$'}2${v} - ${v} = ${v}${'$'}`, S(plus(P(1, F('sin', 1, true), F('cos'))), minus(P(1, F('cos', 1, true), F('sin')))));
    if (e.f === 'cos') add('diff2x', `${DIFF} with ${'$'}2${v} - ${v} = ${v}${'$'}`, S(plus(P(1, F('cos', 1, true), F('cos'))), plus(P(1, F('sin', 1, true), F('sin')))));
  }
  // cofunction identities on shifted arguments: sin(x + π/3) = cos(π/6 − x), cos(π/4 − x) = sin(x + π/4)
  if (e.k === 'g' && e.f !== 'tan' && Math.abs(e.m) === 1 && e.q !== 0 && e.q % 6 !== 0 && (e.m === 1 ? e.q < 6 : e.q > 0 && e.q < 6)) {
    const other = e.f === 'sin' ? 'cos' : 'sin';
    add('cofunc', 'Cofunction identity', G(other, -e.m, 6 - e.q));
  }
  if (e.k === 'g' && e.m === 3 && e.q === 0 && e.f !== 'tan') {
    // proof direction collapses sin 2x cos x + cos 2x sin x into sin 3x
    if (e.f === 'sin') add('sum3', `${SUM} with ${'$'}2${v} + ${v} = 3${v}${'$'}`, S(plus(P(1, F('sin', 1, true), F('cos'))), plus(P(1, F('cos', 1, true), F('sin')))));
    else add('sum3', `${SUM} with ${'$'}2${v} + ${v} = 3${v}${'$'}`, S(plus(P(1, F('cos', 1, true), F('cos'))), minus(P(1, F('sin', 1, true), F('sin')))));
  }
  // (1 + tan x)/(1 − tan x) = tan(x + π/4)
  if (e.k === 'q' && e.n.k === 's' && e.d.k === 's' && e.n.t.length === 2 && e.d.t.length === 2) {
    const [n0, n1] = e.n.t as [Term, Term];
    const [d0, d1] = e.d.t as [Term, Term];
    if (isOne(n0.e) && isOne(d0.e) && !n0.neg && !d0.neg && isF(n1.e, 'tan') && isF(d1.e, 'tan') && n1.neg !== d1.neg) {
      // (1 + tan x)/(1 − tan x) = tan(x + π/4), (1 − tan x)/(1 + tan x) = tan(π/4 − x)
      const m = n1.neg ? -1 : 1;
      const ex = expandShift('tan', m, 3);
      out.push({ rule: 'tanShift', label: ex.label, e: G('tan', m, 3), vias: [{ e: ex.e, label: `Special angle: ${'$'}${specialValues(3, ['tan'], v)}${'$'}` }] });
    }
  }
  if (e.k === 'f' && !e.two) {
    const p = e.p;
    if (e.f === 'tan') add('quotient', QUOTIENT, Q(F('sin', p), F('cos', p)));
    if (e.f === 'cot') add('quotient', QUOTIENT, Q(F('cos', p), F('sin', p)));
    if (e.f === 'sec') add('reciprocal', RECIPROCAL, Q(N(1), F('cos', p)));
    if (e.f === 'csc') add('reciprocal', RECIPROCAL, Q(N(1), F('sin', p)));
    if (p === 2) {
      const pyth: Partial<Record<Fn, E>> = {
        sin: S(plus(N(1)), minus(F('cos', 2))),
        cos: S(plus(N(1)), minus(F('sin', 2))),
        sec: S(plus(N(1)), plus(F('tan', 2))),
        csc: S(plus(N(1)), plus(F('cot', 2))),
        tan: S(plus(F('sec', 2)), minus(N(1))),
        cot: S(plus(F('csc', 2)), minus(N(1))),
      };
      add('pyth', PYTHAGOREAN, pyth[e.f]!);
    }
  }
  if (e.k === 'f' && e.two && e.p === 1) {
    if (e.f === 'sin') add('double', DOUBLE, P(2, F('sin'), F('cos')));
    if (e.f === 'cos')
      add('double', DOUBLE, rng.pick([S(plus(F('cos', 2)), minus(F('sin', 2))), S(plus(N(1)), minus(P(2, F('sin', 2)))), S(plus(P(2, F('cos', 2))), minus(N(1)))]));
  }
  if (e.k === 'n' && e.v === 1) add('one', PYTHAGOREAN, rng.bool() ? S(plus(F('sin', 2)), plus(F('cos', 2))) : S(plus(F('cos', 2)), plus(F('sin', 2))));
  if (e.k === 'q') {
    const { n, d } = e;
    if (n.k === 'f' && d.k === 'f' && n.p === d.p && !n.two && !d.two) {
      if (n.f === 'sin' && d.f === 'cos') add('quotientRev', QUOTIENT, F('tan', n.p));
      if (n.f === 'cos' && d.f === 'sin') add('quotientRev', QUOTIENT, F('cot', n.p));
    }
    if (isOne(n) && d.k === 'f' && !d.two && (d.f === 'cos' || d.f === 'sin')) add('reciprocalRev', RECIPROCAL, F(d.f === 'cos' ? 'sec' : 'csc', d.p));
    if (n.k === 's' && n.t.length === 2) add('split', 'Write as a single fraction', { k: 's', t: n.t.map((t) => ({ neg: t.neg, e: Q(t.e, d) })) });
    const g = rng.pick([F('sin'), F('cos')]);
    add('mulBy', `Cancel the common factor ${'$'}${tex(g, v)}${'$'}`, Q(P(1, n, g), P(1, d, g)));
    // multiply by the conjugate of a 1 ± f denominator
    if (d.k === 's' && d.t.length === 2 && isOne(d.t[0]!.e) && !d.t[0]!.neg && d.t[1]!.e.k === 'f' && d.t[1]!.e.p === 1 && !d.t[1]!.e.two) {
      const conj = S(plus(N(1)), [!d.t[1]!.neg, d.t[1]!.e]);
      add('mulConj', `Cancel the common factor ${'$'}${tex(conj, v)}${'$'}`, Q(P(1, n, conj), P(1, d, conj)));
    }
    // cancel a common factor
    const facs = (x: E) => (x.k === 'p' ? x.fs : [x]);
    for (const f of facs(n)) {
      if (f.k === 'n') continue;
      if (facs(d).some((y) => same(y, f))) {
        const drop = (x: E) => (x.k === 'p' ? P(x.c, ...dropOne(x.fs, f)) : N(1));
        add('cancel', `Multiply the numerator and denominator by ${'$'}${tex(f, v)}${'$'}`, Q(drop(n), drop(d)));
        break;
      }
    }
  }
  if (e.k === 's') {
    const t = e.t;
    if (t.length === 2 && !t[0]!.neg) {
      const [a, b] = [t[0]!.e, t[1]!.e];
      const neg = t[1]!.neg;
      const rev = (f: Fn, p: number) => add('pythRev', PYTHAGOREAN, F(f, p));
      if (isOne(a) && neg && b.k === 'f' && !b.two && b.p === 2 && (b.f === 'cos' || b.f === 'sin')) rev(b.f === 'cos' ? 'sin' : 'cos', 2);
      if (isOne(a) && !neg && b.k === 'f' && !b.two && b.p === 2 && (b.f === 'tan' || b.f === 'cot')) rev(b.f === 'tan' ? 'sec' : 'csc', 2);
      if (isOne(b) && neg && a.k === 'f' && !a.two && a.p === 2 && (a.f === 'sec' || a.f === 'csc')) rev(a.f === 'sec' ? 'tan' : 'cot', 2);
      if (!neg && a.k === 'f' && b.k === 'f' && a.p === 2 && b.p === 2 && !a.two && !b.two && ((a.f === 'sin' && b.f === 'cos') || (a.f === 'cos' && b.f === 'sin'))) add('pythRev', PYTHAGOREAN, N(1));
      if (isF(a, 'cos', 2) && neg && isF(b, 'sin', 2)) add('doubleRev', DOUBLE, F('cos', 1, true));
      // 1 − f² = (1 − f)(1 + f)
      if (isOne(a) && neg && b.k === 'f' && !b.two && b.p === 2 && (b.f === 'cos' || b.f === 'sin'))
        add('conjExpand', 'Multiply out the conjugates', P(1, S(plus(N(1)), minus(F(b.f))), S(plus(N(1)), plus(F(b.f)))));
    }
    // combine fractions over a common denominator
    if (t.length === 2 && t[0]!.e.k === 'q' && t[1]!.e.k === 'q' && same(t[0]!.e.d, t[1]!.e.d)) {
      const d = t[0]!.e.d;
      add('combine', 'Split into two fractions', Q({ k: 's', t: t.map((u) => ({ neg: u.neg, e: (u.e as Extract<E, { k: 'q' }>).n })) }, d));
    }
  }
  if (e.k === 'p') {
    if (isProdOf(e, ['sin', 'cos']) && e.c === 2) add('doubleRev', DOUBLE, F('sin', 1, true));
    const sumIdx = e.fs.findIndex((x) => x.k === 's' && x.t.length === 2);
    const others = e.fs.filter((_, i) => i !== sumIdx);
    if (sumIdx >= 0 && others.length >= 1 && others.every((x) => x.k === 'f')) {
      const s = e.fs[sumIdx] as Extract<E, { k: 's' }>;
      add('distribute', 'Factor out the common factor', { k: 's', t: s.t.map((u) => ({ neg: u.neg, e: P(e.c, ...others, u.e) })) });
    }
    // (1 − f)(1 + f) → 1 − f²
    for (let i = 0; i < e.fs.length; i++)
      for (let j = i + 1; j < e.fs.length; j++) {
        const f = conjPair(e.fs[i]!, e.fs[j]!);
        if (f) add('conjCollapse', 'Factor as a difference of squares', P(e.c, ...e.fs.filter((_, k) => k !== i && k !== j), S(plus(N(1)), minus(F(f, 2)))));
      }
  }
  return out;
}

function dropOne(list: E[], f: E): E[] {
  const i = list.findIndex((y) => same(y, f));
  return list.filter((_, k) => k !== i);
}

function isProdOf(e: Extract<E, { k: 'p' }>, fns: Fn[]): boolean {
  return e.fs.length === fns.length && e.fs.every((x, i) => isF(x, fns[i]!));
}

/** (1 − f)(1 + f) in either order → f. */
function conjPair(a: E, b: E): Fn | null {
  const parts = (x: E) => (x.k === 's' && x.t.length === 2 && isOne(x.t[0]!.e) && !x.t[0]!.neg && x.t[1]!.e.k === 'f' && x.t[1]!.e.p === 1 && !x.t[1]!.e.two ? { f: x.t[1]!.e.f, neg: x.t[1]!.neg } : null);
  const pa = parts(a);
  const pb = parts(b);
  if (!pa || !pb || pa.f !== pb.f || pa.neg === pb.neg) return null;
  return pa.f === 'sin' || pa.f === 'cos' ? pa.f : null;
}

// ---------------------------------------------------------------- tree walking

type Path = number[];

function nodes(e: E, path: Path = [], out: Array<[Path, E]> = []): Array<[Path, E]> {
  out.push([path, e]);
  if (e.k === 'q') {
    nodes(e.n, [...path, 0], out);
    nodes(e.d, [...path, 1], out);
  } else if (e.k === 's') e.t.forEach((t, i) => nodes(t.e, [...path, i], out));
  else if (e.k === 'p') e.fs.forEach((f, i) => nodes(f, [...path, i], out));
  return out;
}

function replace(e: E, path: Path, x: E): E {
  if (path.length === 0) return x;
  const [i, ...rest] = path as [number, ...number[]];
  if (e.k === 'q') return i === 0 ? Q(replace(e.n, rest, x), e.d) : Q(e.n, replace(e.d, rest, x));
  if (e.k === 's') return { k: 's', t: e.t.map((t, j) => (j === i ? { neg: t.neg, e: replace(t.e, rest, x) } : t)) };
  if (e.k === 'p') return { k: 'p', c: e.c, fs: e.fs.map((f, j) => (j === i ? replace(f, rest, x) : f)) };
  return e;
}

// ---------------------------------------------------------------- building identities

export interface Proof {
  /** Expressions from the complicated side to the simple side. */
  chain: E[];
  /** Step i explains chain[i] → chain[i + 1]: identity used and the sub-expressions rewritten. */
  steps: Array<{ label: string; from: E; to: E }>;
}

const SAMPLES = [0.37, 0.81, 1.19, 2.03, 2.67, 3.71, 4.33, 5.09, -0.55, -1.27];

function equalNumerically(a: E, b: E): boolean {
  let used = 0;
  for (const x of SAMPLES) {
    const ya = value(a, x);
    const yb = value(b, x);
    if (!Number.isFinite(ya) || !Number.isFinite(yb) || Math.abs(ya) > 1e6 || Math.abs(yb) > 1e6) continue;
    used++;
    if (Math.abs(ya - yb) > 1e-7 * Math.max(1, Math.abs(ya))) return false;
  }
  return used >= 5;
}

export type Level = 'easy' | 'medium' | 'hard';

const STARTS: Record<Level, E[]> = {
  easy: [F('sin'), F('cos'), F('tan'), F('cot'), F('sec'), F('csc'), F('sin', 2), F('cos', 2), F('tan', 2), F('sec', 2), F('csc', 2), F('cot', 2), P(1, F('sin'), F('cos')), P(1, F('tan'), F('cos')), P(1, F('sec'), F('sin')), Q(N(1), F('sin', 2))],
  medium: [
    F('sin'),
    F('cos'),
    F('tan'),
    F('sec'),
    F('csc'),
    F('cot'),
    F('sin', 2),
    F('cos', 2),
    F('tan', 2),
    F('sec', 2),
    P(1, F('sec'), F('csc')),
    P(1, F('sin'), F('tan')),
    P(1, F('cos'), F('cot')),
    Q(N(1), F('sin', 2)),
    Q(F('sin'), F('cos', 2)),
    P(1, F('tan', 2), F('cos', 2)),
    Q(S(plus(N(1)), plus(F('tan'))), S(plus(N(1)), minus(F('tan')))),
    Q(S(plus(N(1)), minus(F('tan'))), S(plus(N(1)), plus(F('tan')))),
    P(1, R(Exact.of(1, 3)), F('sin')),
    P(1, R(Exact.of(1, 3)), F('cos')),
    P(1, R(Exact.of(1, 2)), F('sin')),
    P(1, R(Exact.of(1, 2)), F('cos')),
  ],
  hard: [
    F('sin', 1, true),
    F('cos', 1, true),
    Q(S(plus(N(1)), plus(F('cos'))), F('sin')),
    Q(S(plus(N(1)), minus(F('sin'))), F('cos')),
    Q(F('cos'), S(plus(N(1)), minus(F('sin')))),
    Q(F('sin'), S(plus(N(1)), plus(F('cos')))),
    P(1, F('sec'), F('csc')),
    Q(F('sin', 1, true), F('cos', 2)),
    P(2, F('tan')),
    Q(F('cos', 1, true), F('sin')),
    S(plus(F('sec')), plus(F('tan'))),
    S(plus(F('csc')), minus(F('cot'))),
    Q(S(plus(N(1)), plus(F('tan'))), S(plus(N(1)), minus(F('tan')))),
    S(plus(F('sin')), plus(F('cos'))),
    P(1, R(Exact.of(1, 3)), F('sin')),
    P(1, R(Exact.of(1, 3)), F('cos')),
    P(1, R(Exact.of(1, 2)), F('sin')),
    Q(P(1, R(Exact.of(1, 3)), F('sin')), F('cos')),
    Q(P(1, R(Exact.of(1, 2)), F('cos')), F('sin')),
    P(1, R(Exact.of(1, 3)), F('sin'), F('cos')),
  ],
};

const RULES: Record<Level, RuleName[]> = {
  easy: ['quotient', 'quotientRev', 'reciprocal', 'reciprocalRev', 'pyth', 'pythRev'],
  medium: ['quotient', 'quotientRev', 'reciprocal', 'reciprocalRev', 'pyth', 'pythRev', 'split', 'combine', 'distribute', 'mulBy', 'conjExpand', 'conjCollapse'],
  hard: ['quotient', 'quotientRev', 'reciprocal', 'reciprocalRev', 'pyth', 'pythRev', 'split', 'combine', 'distribute', 'mulBy', 'mulConj', 'conjExpand', 'conjCollapse', 'double', 'doubleRev', 'one', 'shift', 'tanShift', 'sum3', 'diff2x'],
};
RULES.medium.push('shift', 'tanShift', 'diff2x', 'pairShift', 'cofunc');
RULES.hard.push('pairShift', 'cofunc');
const SUM_RULES: RuleName[] = ['shift', 'tanShift', 'sum3', 'diff2x', 'pairShift'];

const MOVES: Record<Level, [number, number]> = { easy: [1, 2], medium: [3, 4], hard: [5, 7] };
/** Each answer line is `expression = other side`; this bounds their combined printed width. */
export const MAX_LINE = 38;

/** One random identity with its proof, or null if this walk got stuck. */
export function randomProof(rng: Rng, level: Level, v: string, startOverride?: E): Proof | null {
  const start = startOverride ?? rng.pick(STARTS[level]);
  const moves = rng.int(...MOVES[level]);
  const exprs: E[] = [norm(start)];
  const steps: Array<{ label: string; from: E; to: E; rule: RuleName }> = [];
  const allowed = new Set(RULES[level]);
  const family = (r: RuleName) => r.replace(/Rev$/, '').replace(/^(conjExpand|conjCollapse)$/, 'conj');
  /** Sub-expressions produced by earlier moves, per identity family: never undo them later. */
  const produced = new Set<string>();
  const limit = MAX_LINE - width(exprs[0]!) - 3;
  // medium and hard proofs often feature an angle-sum / difference identity
  const sumStart = start.k === 'g' || (start.k === 'q' && key(start).includes('\\tan'));
  const wantSum = level !== 'easy' && (sumStart || rng.bool(0.5));
  // medium and hard proofs regularly use a π/6, π/4 or π/3 pair of angle-sum identities
  const wantRad = level !== 'easy' && rng.bool(0.45);
  type Cand = { e: E; label: string; rule: RuleName; from: E; to: E; vias: Array<{ e: E; node: E; label: string }>; compact: boolean };
  const parentOK = (cur: E, path: Path) => {
    if (path.length === 0) return true;
    const parent = nodes(cur).find(([pp]) => pp.length === path.length - 1 && pp.every((x, i) => x === path[i]))?.[1];
    return parent?.k === 's' || (parent?.k === 'q' && path[path.length - 1] === 0);
  };
  for (let i = 0; i < moves; i++) {
    const cur = exprs[exprs.length - 1]!;
    let cands: Cand[] = [];
    for (const [path, node] of nodes(cur)) {
      for (const r of rewrites(node, rng, v)) {
        if (!allowed.has(r.rule)) continue;
        if (r.signed && !parentOK(cur, path)) continue;
        // never undo what an earlier move produced with the same family of identity
        if (produced.has(`${family(r.rule)}|${key(node)}`)) continue;
        const next = norm(replace(cur, path, r.e));
        if (exprs.some((x) => same(x, next))) continue;
        if (width(next) > limit || !tidy(next)) continue;
        const vias = (r.vias ?? []).map((x) => ({ e: norm(replace(cur, path, x.e)), node: norm(x.e), label: x.label }));
        // intermediate lines may run a little longer (radical coefficients print narrower than estimated)
        if (vias.some((x) => width(x.e) > limit + (r.rule === 'pairShift' ? 8 : 4) || exprs.some((y) => same(y, x.e)))) continue;
        if (r.rule === 'shift' && steps.filter((s) => s.rule === 'shift').length >= (level === 'hard' ? 4 : 2)) continue;
        if (r.rule === 'pairShift' && steps.some((s) => s.rule === 'pairShift')) continue;
        cands.push({ e: next, label: r.label, rule: r.rule, from: norm(r.e), to: node, vias, compact: r.compact === true });
      }
    }
    // prefer the long form of a proof step when it fits
    cands = cands.filter((c) => !c.compact || !cands.some((d) => !d.compact && d.rule === c.rule && same(d.e, c.e)));
    if (cands.length === 0) {
      // a stuck walk may still be long enough (the classic tan(x + π/4) proof has two steps)
      const usedTan = steps.some((s) => s.rule === 'tanShift');
      if (steps.length >= MOVES[level][0] - (usedTan && level === 'medium' ? 1 : 0)) break;
      return null;
    }
    const sums = cands.filter((c) => SUM_RULES.includes(c.rule));
    const pairs = cands.filter((c) => c.rule === 'pairShift');
    // without a planned angle-sum step, they stay occasional
    if (!wantSum && !wantRad && sums.length && sums.length < cands.length && rng.bool(0.8)) cands = cands.filter((c) => !SUM_RULES.includes(c.rule));
    // prefer moves that grow the expression, so the identity is not trivial
    const growing = cands.filter((c) => width(c.e) >= width(cur) || SUM_RULES.includes(c.rule));
    const usedSum = steps.some((s) => SUM_RULES.includes(s.rule));
    const usedPair = steps.some((s) => s.rule === 'pairShift');
    const pick =
      wantRad && !usedPair && pairs.length
        ? rng.pick(pairs)
        : wantSum && !usedSum && sums.length && (sumStart || rng.bool(0.7))
          ? rng.pick(sums)
          : rng.pick(growing.length && rng.bool(0.8) ? growing : cands);
    // walk order: the original node, then each intermediate form, then the rewritten node
    let prevNode = pick.to;
    for (const via of pick.vias) {
      exprs.push(via.e);
      steps.push({ label: via.label, from: via.node, to: prevNode, rule: pick.rule });
      prevNode = via.node;
    }
    exprs.push(pick.e);
    steps.push({ label: pick.label, from: pick.from, to: prevNode, rule: pick.rule });
    produced.add(`${family(pick.rule)}|${key(pick.from)}`);
  }
  const first = exprs[0]!;
  const last = exprs[exprs.length - 1]!;
  if (same(first, last) || width(last) < width(first) || visibleCommonFactor(last)) return null;
  if (wantSum && !steps.some((s) => SUM_RULES.includes(s.rule))) return null;
  if (wantRad && !steps.some((s) => s.rule === 'pairShift')) return null;
  if (level === 'hard' && !steps.some((s) => ['double', 'doubleRev', 'mulConj', 'conjExpand', 'conjCollapse', ...SUM_RULES].includes(s.rule))) return null;
  if (level === 'medium' && !steps.some((s) => ['split', 'combine', 'distribute', 'mulBy', 'cancel', 'conjExpand', 'conjCollapse', ...SUM_RULES].includes(s.rule))) return null;
  if (!equalNumerically(first, last)) throw new Error(`proof builder produced a false identity: ${key(last)} = ${key(first)}`);
  // proof direction: from the last (complicated) expression back to the start
  const chain = [...exprs].reverse();
  const proofSteps = [...steps].reverse().map((s) => ({ label: s.label, from: s.from, to: s.to }));
  return { chain, steps: proofSteps };
}
