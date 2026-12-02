import type { TapeHistory } from '../machines/history';
import { initialTape, TapeInit } from '../turing/model';

/**
 * Mobile automata with two colours: a row of cells with one active cell. At each
 * step the active cell looks at itself and its two neighbours (8 possible
 * neighbourhoods, as in an elementary cellular automaton) and the rule says what
 * to write and whether the active cell then moves left or right.
 *
 * Simple rules (NKS §3.3) update only the active cell: each case is 2 colours ×
 * 2 moves = 4 options, so there are 4⁸ = 65,536 rules. Extended rules update all
 * three cells of the neighbourhood: 8 × 2 = 16 options per case, 16⁸ ≈ 4.3
 * billion rules. This is where complex behaviour first appears.
 *
 * Numbering (this app's own): write the 8 cases from neighbourhood 111 down to
 * 000, as for rule numbers, and read the outputs as digits. In a simple rule a
 * digit is 2 × new colour + move (1 = right); in an extended rule it is
 * 2 × (new left·4 + new centre·2 + new right) + move.
 */

export type MobileKind = 'simple' | 'extended';
export interface MobileSpec { kind: MobileKind; n: number }

export interface MobileCase {
  /** Neighbourhood as a 3-bit number: left·4 + centre·2 + right. */
  nbhd: number;
  /** New colours of left, centre, right (simple rules only change the centre). */
  out: [number, number, number];
  move: -1 | 1;
}

export function mobileRuleCount(kind: MobileKind): number {
  return kind === 'simple' ? 65536 : 16 ** 8;
}

const base = (kind: MobileKind) => (kind === 'simple' ? 4 : 16);

export function mobileTable({ kind, n }: MobileSpec): MobileCase[] {
  const b = base(kind);
  const out: MobileCase[] = [];
  let x = n;
  for (let nb = 0; nb < 8; nb++) {
    const d = x % b;
    x = Math.floor(x / b);
    const move: -1 | 1 = d % 2 ? 1 : -1;
    const w = d >> 1;
    const cells: [number, number, number] = kind === 'simple'
      ? [(nb >> 2) & 1, w, nb & 1]
      : [(w >> 2) & 1, (w >> 1) & 1, w & 1];
    out.push({ nbhd: nb, out: cells, move });
  }
  return out.reverse(); // 111 first
}

export function mobileNumber(kind: MobileKind, cases: MobileCase[]): number {
  const b = base(kind);
  let n = 0;
  for (const c of [...cases].sort((a, z) => z.nbhd - a.nbhd)) {
    const w = kind === 'simple' ? c.out[1] : c.out[0] * 4 + c.out[1] * 2 + c.out[2];
    n = n * b + w * 2 + (c.move === 1 ? 1 : 0);
  }
  return n;
}

/** Packed lookup: for each neighbourhood, new left/centre/right and move. */
function lookup(spec: MobileSpec): Int8Array {
  const L = new Int8Array(32);
  for (const c of mobileTable(spec)) {
    L[c.nbhd * 4] = c.out[0]; L[c.nbhd * 4 + 1] = c.out[1]; L[c.nbhd * 4 + 2] = c.out[2]; L[c.nbhd * 4 + 3] = c.move;
  }
  return L;
}

/**
 * Runs from the given tape with the active cell at 0. A history row records one
 * written cell per step, so an extended rule's step is stored as three
 * consecutive "writes" and the history has 3 × steps writes; `stepWrites` says
 * how many writes make up one step.
 */
export function runMobile(spec: MobileSpec, steps: number, init: TapeInit = { kind: 'blank' }): TapeHistory {
  const L = lookup(spec);
  const start = initialTape(init, 2);
  const span = steps + start.cells.length + 3;
  const tape = new Uint8Array(2 * span + 1);
  const o = span;
  start.cells.forEach((v, i) => { tape[o + start.offset + i] = v; });
  const ext = spec.kind === 'extended';
  const per = ext ? 3 : 1;
  const writePos = new Int32Array(steps * per), writeVal = new Uint8Array(steps * per);
  const head = new Int32Array(steps + 1);
  let p = 0, min = Math.min(-1, start.offset), max = Math.max(1, start.offset + start.cells.length - 1);
  for (let t = 0; t < steps; t++) {
    const nb = tape[o + p - 1] * 4 + tape[o + p] * 2 + tape[o + p + 1];
    if (ext) {
      for (let j = 0; j < 3; j++) {
        tape[o + p - 1 + j] = L[nb * 4 + j];
        writePos[t * 3 + j] = p - 1 + j; writeVal[t * 3 + j] = L[nb * 4 + j];
      }
    } else {
      tape[o + p] = L[nb * 4 + 1];
      writePos[t] = p; writeVal[t] = L[nb * 4 + 1];
    }
    p += L[nb * 4 + 3];
    head[t + 1] = p;
    if (p - 1 < min) min = p - 1;
    if (p + 1 > max) max = p + 1;
  }
  return { steps, min, max, init: start, writePos, writeVal, head, state: new Uint8Array(0), stepWrites: per };
}

/** Visited width at steps/2 and steps from a blank tape (for scanning rule spaces). */
export function mobileWidths(spec: MobileSpec, steps: number, scratch?: Uint8Array): [number, number] {
  const L = lookup(spec);
  const size = 2 * steps + 5;
  const tape = scratch && scratch.length >= size ? scratch.fill(0, 0, size) : new Uint8Array(size);
  const o = steps + 2;
  const ext = spec.kind === 'extended';
  let p = 0, lo = 0, hi = 0, half = 1;
  const mid = steps >> 1;
  for (let t = 0; t < steps; t++) {
    if (t === mid) half = hi - lo + 1;
    const nb = tape[o + p - 1] * 4 + tape[o + p] * 2 + tape[o + p + 1];
    if (ext) { tape[o + p - 1] = L[nb * 4]; tape[o + p + 1] = L[nb * 4 + 2]; }
    tape[o + p] = L[nb * 4 + 1];
    p += L[nb * 4 + 3];
    if (p < lo) lo = p; else if (p > hi) hi = p;
  }
  return [half, hi - lo + 1];
}
