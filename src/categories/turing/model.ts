import { rng } from '../../lib/rng';
import type { TapeHistory } from '../machines/history';

/**
 * Turing machines with s states and k colours, numbered as in Wolfram's
 * TuringMachine[{n, s, k}] (and A New Kind of Science): the rule number written
 * in base 2sk with sk digits gives the cases in the order
 * {1, k−1}, {1, k−2}, …, {1, 0}, {2, k−1}, …, {s, 0}. Each digit d encodes
 * new state = ⌊d / 2k⌋ + 1, written colour = ⌊d / 2⌋ mod k, and a move to the
 * right when d is odd, to the left when it is even.
 * Check: 2,3 machine 596440 is the one Alex Smith proved universal.
 */

export interface TMSpec { s: number; k: number; n: number }

export interface TMCase {
  state: number;
  read: number;
  next: number;
  write: number;
  /** −1 left, +1 right. */
  move: -1 | 1;
}

/** State/colour combinations offered; s·k ≤ 9 keeps rule numbers exact in JavaScript numbers. */
export const TM_SIZES: [number, number][] = [[1, 2], [2, 2], [3, 2], [4, 2], [1, 3], [2, 3], [3, 3]];

export function tmRuleCount(s: number, k: number): number {
  return (2 * s * k) ** (s * k);
}

/** The cases of rule n, in numbering order. */
export function tmTable({ s, k, n }: TMSpec): TMCase[] {
  const base = 2 * s * k, m = s * k;
  const digits = new Array<number>(m);
  let x = n;
  for (let i = m - 1; i >= 0; i--) { digits[i] = x % base; x = Math.floor(x / base); }
  return digits.map((d, i) => ({
    state: Math.floor(i / k) + 1,
    read: k - 1 - (i % k),
    next: Math.floor(d / (2 * k)) + 1,
    write: Math.floor(d / 2) % k,
    move: d % 2 ? 1 : -1,
  }));
}

export function tmNumber(s: number, k: number, cases: TMCase[]): number {
  const base = 2 * s * k;
  let n = 0;
  for (const c of cases) n = n * base + (c.next - 1) * 2 * k + c.write * 2 + (c.move === 1 ? 1 : 0);
  return n;
}

/** Lookup arrays indexed by state·k + colour (state 0-based). */
export function tmLookup(spec: TMSpec): { next: Uint8Array; write: Uint8Array; move: Int8Array } {
  const { s, k } = spec;
  const next = new Uint8Array(s * k), write = new Uint8Array(s * k), move = new Int8Array(s * k);
  for (const c of tmTable(spec)) {
    const i = (c.state - 1) * k + c.read;
    next[i] = c.next; write[i] = c.write; move[i] = c.move;
  }
  return { next, write, move };
}

export type TapeInit = { kind: 'blank' } | { kind: 'random'; width: number; seed: number } | { kind: 'pattern'; pattern: string };

/** Initial tape cells, centred on the head at position 0. */
export function initialTape(init: TapeInit, k: number): { offset: number; cells: Uint8Array } {
  if (init.kind === 'random') {
    const r = rng(init.seed);
    const cells = Uint8Array.from({ length: init.width }, () => Math.floor(r() * k));
    return { offset: -Math.floor(init.width / 2), cells };
  }
  if (init.kind === 'pattern') {
    const cells = Uint8Array.from([...init.pattern].map(Number).filter((d) => d >= 0 && d < k));
    return { offset: -Math.floor(cells.length / 2), cells };
  }
  return { offset: 0, cells: new Uint8Array(0) };
}

/** Runs a machine from state 1 with the head on cell 0. */
export function runTM(spec: TMSpec, steps: number, init: TapeInit = { kind: 'blank' }): TapeHistory {
  const { k } = spec;
  const L = tmLookup(spec);
  const start = initialTape(init, k);
  const span = steps + start.cells.length + 2;
  const tape = new Uint8Array(2 * span + 1);
  const origin = span;
  start.cells.forEach((v, i) => { tape[origin + start.offset + i] = v; });
  const head = new Int32Array(steps + 1), state = new Uint8Array(steps + 1);
  const writePos = new Int32Array(steps), writeVal = new Uint8Array(steps);
  let pos = 0, st = 1, min = Math.min(0, start.offset), max = Math.max(0, start.offset + start.cells.length - 1);
  state[0] = 1;
  for (let t = 0; t < steps; t++) {
    const i = (st - 1) * k + tape[origin + pos];
    tape[origin + pos] = L.write[i];
    writePos[t] = pos; writeVal[t] = L.write[i];
    pos += L.move[i];
    st = L.next[i];
    head[t + 1] = pos; state[t + 1] = st;
    if (pos < min) min = pos; else if (pos > max) max = pos;
  }
  return { steps, min, max, init: start, writePos, writeVal, head, state };
}

/**
 * Width of the visited region at steps/2 and at steps, from a blank tape: the
 * input to the behaviour guess. Allocation-free so a whole rule space can be scanned.
 */
export function tmWidths(spec: TMSpec, steps: number, scratch?: Uint8Array): [number, number] {
  const { k } = spec;
  const L = tmLookup(spec);
  const tape = scratch && scratch.length >= 2 * steps + 3 ? scratch.fill(0, 0, 2 * steps + 3) : new Uint8Array(2 * steps + 3);
  const origin = steps + 1;
  let pos = 0, st = 1, lo = 0, hi = 0, half = 1;
  const mid = steps >> 1;
  for (let t = 0; t < steps; t++) {
    if (t === mid) half = hi - lo + 1;
    const i = (st - 1) * k + tape[origin + pos];
    tape[origin + pos] = L.write[i];
    pos += L.move[i];
    st = L.next[i];
    if (pos < lo) lo = pos; else if (pos > hi) hi = pos;
  }
  if (mid === steps) half = hi - lo + 1;
  return [half, hi - lo + 1];
}
