/**
 * Substitution systems (A New Kind of Science, §3.5 and §5.4).
 *
 * - **block**: neighbour-independent. Every element of colour c is replaced by
 *   the block rule[c] at every step, so the sequence grows like a fractal.
 * - **neighbour**: each element is replaced by a block chosen by the element and
 *   its right-hand neighbour (the last element's neighbour is colour 0). Rules
 *   are listed for pairs 00, 01, 10, 11. This is enough for randomness.
 * - **2d**: every cell of a square grid is replaced by a 2×2 block, so the grid
 *   doubles in size at each step. Blocks are 4 digits: top-left, top-right,
 *   bottom-left, bottom-right.
 * - **sequential**: string rewriting done one replacement at a time: at each
 *   step use the first rule whose left side occurs anywhere, and replace its
 *   first (leftmost) occurrence only.
 */

export type SubKind = 'block' | 'neighbour' | '2d' | 'sequential';

/** Longest sequence kept; later steps are not computed. */
export const MAX_ELEMENTS = 1 << 21;

export function parseDigits(s: string, k = 2): number[] {
  return [...s].map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d < k);
}

/** Steps of a neighbour-independent system, stopping before the length passes MAX_ELEMENTS. */
export function runBlock(rule: string[], init: string, steps: number, k = 2, maxLen = MAX_ELEMENTS): Uint8Array[] {
  const blocks = rule.map((b) => Uint8Array.from(parseDigits(b, k)));
  const out = [Uint8Array.from(parseDigits(init, k))];
  for (let t = 0; t < steps; t++) {
    const cur = out[out.length - 1];
    let len = 0;
    for (const c of cur) len += blocks[c]?.length ?? 0;
    if (len > maxLen || len === 0) break;
    const next = new Uint8Array(len);
    let j = 0;
    for (const c of cur) { const b = blocks[c]; if (b) { next.set(b, j); j += b.length; } }
    out.push(next);
  }
  return out;
}

/** Steps of a neighbour-dependent system: rule[left·2 + right] replaces each element (2 colours). */
export function runNeighbour(rule: string[], init: string, steps: number, maxLen = MAX_ELEMENTS): Uint8Array[] {
  const blocks = rule.map((b) => Uint8Array.from(parseDigits(b, 2)));
  const out = [Uint8Array.from(parseDigits(init, 2))];
  for (let t = 0; t < steps; t++) {
    const cur = out[out.length - 1];
    let len = 0;
    for (let i = 0; i < cur.length; i++) len += blocks[cur[i] * 2 + (cur[i + 1] ?? 0)].length;
    if (len > maxLen || len === 0) break;
    const next = new Uint8Array(len);
    let j = 0;
    for (let i = 0; i < cur.length; i++) { const b = blocks[cur[i] * 2 + (cur[i + 1] ?? 0)]; next.set(b, j); j += b.length; }
    out.push(next);
  }
  return out;
}

/** 2D: each colour → a 2×2 block "abcd" (top-left, top-right, bottom-left, bottom-right). Grid t is 2^t × 2^t. */
export function run2D(rule: string[], steps: number, k = 2): { size: number; cells: Uint8Array }[] {
  const blocks = rule.map((b) => { const d = parseDigits(b, k); while (d.length < 4) d.push(0); return d.slice(0, 4); });
  const out = [{ size: 1, cells: Uint8Array.of(1) }];
  for (let t = 0; t < steps; t++) {
    const { size, cells } = out[out.length - 1];
    const n = size * 2;
    if (n > 1024) break;
    const next = new Uint8Array(n * n);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const b = blocks[cells[y * size + x]];
      next[(2 * y) * n + 2 * x] = b[0]; next[(2 * y) * n + 2 * x + 1] = b[1];
      next[(2 * y + 1) * n + 2 * x] = b[2]; next[(2 * y + 1) * n + 2 * x + 1] = b[3];
    }
    out.push({ size: n, cells: next });
  }
  return out;
}

export interface SeqRule { lhs: string; rhs: string }

export function parseSeqRules(text: string): SeqRule[] {
  const rules = text.split(/[,;\n]+/).map((r) => r.trim()).filter(Boolean).map((r) => {
    const m = /^([AB]*)\s*(?:->|→)\s*([AB]*)$/i.exec(r.replace(/\s+/g, ''));
    if (!m) throw new Error(`Can’t read “${r}”: write rules like AB -> BAB`);
    return { lhs: m[1].toUpperCase(), rhs: m[2].toUpperCase() };
  });
  if (!rules.length) throw new Error('No rules');
  if (rules.some((r) => !r.lhs)) throw new Error('A rule’s left side can’t be empty');
  return rules;
}

export interface SeqStep { s: string; at: number; len: number; rule: number }

/**
 * Sequential substitution: at each step the first rule (in list order) whose
 * left side occurs is applied at its leftmost occurrence. Stops when no rule
 * applies or the string gets longer than maxLen. `at`/`len` mark the part of
 * the new string that was just inserted.
 */
export function runSequential(rules: SeqRule[], init: string, steps: number, maxLen = 4000): SeqStep[] {
  const out: SeqStep[] = [{ s: init, at: -1, len: 0, rule: -1 }];
  let s = init;
  for (let t = 0; t < steps; t++) {
    let applied = false;
    for (let r = 0; r < rules.length; r++) {
      const i = s.indexOf(rules[r].lhs);
      if (i < 0) continue;
      s = s.slice(0, i) + rules[r].rhs + s.slice(i + rules[r].lhs.length);
      out.push({ s, at: i, len: rules[r].rhs.length, rule: r });
      applied = true;
      break;
    }
    if (!applied || s.length > maxLen) break;
  }
  return out;
}

// ---------------------------------------------------------- enumerated spaces

/** All blocks over k colours with length 1 … maxLen, shortest first. */
export function blockOptions(k: number, maxLen: number): string[] {
  const out: string[] = [];
  for (let len = 1; len <= maxLen; len++) for (let x = 0; x < k ** len; x++) out.push(x.toString(k).padStart(len, '0'));
  return out;
}

/** Rule n of an enumerated space: one block per case, first case most significant. */
export function ruleFromNumber(n: number, cases: number, options: string[]): string[] {
  const out: string[] = [];
  let x = n;
  for (let i = 0; i < cases; i++) { out.unshift(options[x % options.length]); x = Math.floor(x / options.length); }
  return out;
}

export function numberFromRule(rule: string[], options: string[]): number | null {
  let n = 0;
  for (const b of rule) { const i = options.indexOf(b); if (i < 0) return null; n = n * options.length + i; }
  return n;
}

/** The enumerated spaces offered in the gallery. */
export const SPACES: Record<string, { kind: SubKind; k: number; cases: number; options: string[]; label: string; init: string }> = {
  block2: { kind: 'block', k: 2, cases: 2, options: blockOptions(2, 3), label: '2 colours, blocks of 1–3', init: '1' },
  block3: { kind: 'block', k: 3, cases: 3, options: blockOptions(3, 2), label: '3 colours, blocks of 1–2', init: '1' },
  neighbour: { kind: 'neighbour', k: 2, cases: 4, options: blockOptions(2, 2), label: 'Neighbour-dependent, blocks of 1–2', init: '1' },
  '2d': { kind: '2d', k: 2, cases: 2, options: blockOptions(2, 4).filter((b) => b.length === 4), label: '2D, 2×2 blocks', init: '1' },
};

export function spaceSize(id: string): number {
  const s = SPACES[id];
  return s.options.length ** s.cases;
}

export type SubBehaviour = 'short' | 'uniform' | 'regular' | 'irregular';

export const SUB_LABEL: Record<SubBehaviour, string> = {
  short: 'stays short',
  uniform: 'one colour',
  regular: 'regular (nested or repetitive)',
  irregular: 'random-looking',
};

/**
 * A guess from the last sequence: count the different 10-element windows in
 * (up to) its first 4,000 elements. Nested and repetitive sequences have few
 * (their number grows only linearly with the window size); random ones have
 * many. Thresholds chosen by looking at the neighbour-dependent space.
 */
export function classifySequence(a: Uint8Array): SubBehaviour {
  if (a.length < 200) return 'short';
  let first = a[0], same = true;
  for (let i = 1; i < a.length && same; i++) if (a[i] !== first) same = false;
  if (same) return 'uniform';
  const L = 10, n = Math.min(a.length - L, 4000);
  const seen = new Set<number>();
  for (let i = 0; i < n; i++) { let v = 0; for (let j = 0; j < L; j++) v = v * 3 + a[i + j]; seen.add(v); }
  return seen.size / Math.min(n, 1024) >= 0.08 ? 'irregular' : 'regular';
}
