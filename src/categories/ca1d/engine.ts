import { rng } from '../../lib/rng';

/**
 * One-dimensional cellular automata with k colours and range r.
 *
 * - General rules: the neighbourhood (2r+1 cells) is read as a base-k number,
 *   leftmost cell most significant; the rule code's base-k digit at that index
 *   is the new colour. With k=2, r=1 this is Wolfram's elementary numbering.
 * - Totalistic rules: the index is the sum of the neighbourhood's colours.
 */
export interface CASpec {
  k: number;
  r: number;
  totalistic: boolean;
  code: number;
}

export type Boundary = 'infinite' | 'wrap';

export function tableSize(k: number, r: number, totalistic: boolean): number {
  const n = 2 * r + 1;
  return totalistic ? n * (k - 1) + 1 : k ** n;
}

export function ruleCount(k: number, r: number, totalistic: boolean): number {
  return k ** tableSize(k, r, totalistic);
}

export function ruleTable(spec: CASpec): Uint8Array {
  const size = tableSize(spec.k, spec.r, spec.totalistic);
  const t = new Uint8Array(size);
  let c = spec.code;
  for (let i = 0; i < size; i++) {
    t[i] = c % spec.k;
    c = Math.floor(c / spec.k);
  }
  return t;
}

export interface Evolution {
  width: number;
  steps: number;
  /** (steps+1) rows of `width` cells, row-major. */
  cells: Uint8Array;
  /** Colour of the (infinite) background at each step, when boundary is infinite. */
  background: Uint8Array;
}

export function evolve(spec: CASpec, init: Uint8Array, steps: number, boundary: Boundary): Evolution {
  const { k, r, totalistic } = spec;
  const table = ruleTable(spec);
  const width = init.length;
  const cells = new Uint8Array(width * (steps + 1));
  const background = new Uint8Array(steps + 1);
  cells.set(init);
  let bg = 0;
  const n = 2 * r + 1;
  for (let t = 1; t <= steps; t++) {
    const prev = (t - 1) * width;
    const cur = t * width;
    for (let x = 0; x < width; x++) {
      let idx = 0;
      for (let d = -r; d <= r; d++) {
        let xx = x + d;
        let v: number;
        if (xx < 0 || xx >= width) {
          if (boundary === 'wrap') {
            xx = ((xx % width) + width) % width;
            v = cells[prev + xx];
          } else {
            v = bg;
          }
        } else {
          v = cells[prev + xx];
        }
        idx = totalistic ? idx + v : idx * k + v;
      }
      cells[cur + x] = table[idx];
    }
    // The infinite background evolves as a uniform row.
    let bgIdx = 0;
    for (let i = 0; i < n; i++) bgIdx = totalistic ? bgIdx + bg : bgIdx * k + bg;
    bg = table[bgIdx];
    background[t] = bg;
  }
  return { width, steps, cells, background };
}

export type InitKind = 'single' | 'random' | 'pattern';

export interface InitParams {
  kind: InitKind;
  /** Digits (0..k-1) used for 'pattern'. */
  pattern: string;
  density: number;
  seed: number;
  /** Width for random/wrap; 0 means auto (exact, unbounded-looking evolution). */
  width: number;
}

export function parsePattern(pattern: string, k: number): number[] {
  const out: number[] = [];
  for (const ch of pattern) {
    const v = Number(ch);
    if (Number.isInteger(v) && v >= 0) out.push(Math.min(v, k - 1));
  }
  return out.length ? out : [1];
}

/** The width that makes an `infinite` boundary evolution exact for `steps` steps. */
export function autoWidth(core: number, r: number, steps: number): number {
  return core + 2 * r * steps;
}

export function buildInit(p: InitParams, k: number, r: number, steps: number, boundary: Boundary): Uint8Array {
  if (p.kind === 'random') {
    const width = p.width > 0 ? p.width : 2 * steps + 1;
    const rand = rng(p.seed);
    const out = new Uint8Array(width);
    for (let i = 0; i < width; i++) {
      if (rand() < p.density) out[i] = k === 2 ? 1 : 1 + Math.floor(rand() * (k - 1));
    }
    return out;
  }
  const core = p.kind === 'single' ? [k === 2 ? 1 : 1] : parsePattern(p.pattern, k);
  const width = p.width > 0 ? Math.max(p.width, core.length) : boundary === 'infinite' ? autoWidth(core.length, r, steps) : Math.max(core.length, 2 * steps + 1);
  const out = new Uint8Array(width);
  const start = Math.floor((width - core.length) / 2);
  core.forEach((v, i) => (out[start + i] = v));
  return out;
}

/** ECA symmetries: left-right reflection and 0/1 complement. */
export function ecaMirror(rule: number): number {
  let out = 0;
  for (let i = 0; i < 8; i++) {
    const a = (i >> 2) & 1, b = (i >> 1) & 1, c = i & 1;
    const j = (c << 2) | (b << 1) | a;
    if ((rule >> j) & 1) out |= 1 << i;
  }
  return out;
}

export function ecaComplement(rule: number): number {
  let out = 0;
  for (let i = 0; i < 8; i++) {
    const j = 7 - i;
    if (!((rule >> j) & 1)) out |= 1 << i;
  }
  return out;
}

export function ecaEquivalents(rule: number): { mirror: number; complement: number; both: number; minimal: number } {
  const mirror = ecaMirror(rule);
  const complement = ecaComplement(rule);
  const both = ecaMirror(complement);
  return { mirror, complement, both, minimal: Math.min(rule, mirror, complement, both) };
}
