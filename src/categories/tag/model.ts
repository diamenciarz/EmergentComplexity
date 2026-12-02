import { rng } from '../../lib/rng';

/**
 * Tag systems: a sequence of 0s and 1s. At each step a fixed number of elements
 * is removed from the front and a block is added at the end. Which block
 * depends on what was removed.
 *
 * - **post** (Emil Post, 1920s): the block depends only on the first removed
 *   element. Blocks are listed for 0 then 1 (for k colours, 0 … k−1).
 * - **nks** (the form in A New Kind of Science): the block depends on all the
 *   removed elements. With 2 removed there are 4 blocks, for 00, 01, 10, 11.
 * - **cyclic**: one element removed per step; if it was 1, the next block in a
 *   fixed cycle is appended; the cycle advances either way.
 *
 * The whole run lives in one growing array: elements are only ever appended,
 * and the sequence at time t is the slice [front[t], end[t]). That makes every
 * row of the picture free to reconstruct.
 */

export type TagKind = 'post' | 'nks' | 'cyclic';

export interface TagSpec {
  kind: TagKind;
  /** Number of elements removed per step (1 for cyclic tag). */
  v: number;
  blocks: string[];
}

export type TagEnd = 'halts' | 'repeats' | 'running';

export interface TagRun {
  spec: TagSpec;
  /** Every element ever present, in order of arrival. */
  seq: Uint8Array;
  front: Int32Array;
  end: Int32Array;
  /** Steps actually taken (fewer than asked when it halts or runs out of room). */
  steps: number;
  /** How the run ended, and when the repeated state first appeared. */
  outcome: TagEnd;
  period?: number;
  /** First time of the state that later repeats. */
  repeatAt?: number;
}

/** How many blocks a spec needs. */
export function blockCount(kind: TagKind, v: number): number {
  return kind === 'post' ? 2 : kind === 'nks' ? 2 ** v : 0;
}

/** The block appended after removing `removed` (the removed elements, oldest first); cyclic uses the step number. */
function blockFor(spec: TagSpec, removed: ArrayLike<number>, start: number, t: number): string | null {
  if (spec.kind === 'post') return spec.blocks[removed[start]] ?? '';
  if (spec.kind === 'nks') {
    let idx = 0;
    for (let i = 0; i < spec.v; i++) idx = idx * 2 + removed[start + i];
    return spec.blocks[idx] ?? '';
  }
  return removed[start] === 1 ? spec.blocks[t % spec.blocks.length] ?? '' : null;
}

export function parseWord(s: string): number[] {
  return [...s].filter((c) => c === '0' || c === '1').map(Number);
}

export function randomWord(len: number, seed: number): string {
  const r = rng(seed);
  return Array.from({ length: len }, () => (r() < 0.5 ? '0' : '1')).join('');
}

/**
 * Runs for up to `steps` steps or until fewer than v elements remain (halts),
 * a state repeats exactly (repeats; checked while the sequence is short), or the
 * sequence would exceed `maxLen` elements in total.
 */
export function runTag(spec: TagSpec, init: string, steps: number, maxLen = 4_000_000, stopOnRepeat = false): TagRun {
  const v = spec.kind === 'cyclic' ? 1 : spec.v;
  const w = parseWord(init);
  let cap = Math.max(1024, w.length * 2);
  let seq = new Uint8Array(cap);
  seq.set(w);
  let endPos = w.length, frontPos = 0;
  const front = new Int32Array(steps + 1), end = new Int32Array(steps + 1);
  front[0] = 0; end[0] = endPos;
  const seen = new Map<string, number>();
  const cyc = spec.kind === 'cyclic';
  let outcome: TagEnd = 'running', period: number | undefined, repeatAt: number | undefined;
  let t = 0;
  for (; t < steps; t++) {
    const len = endPos - frontPos;
    if (len < v) { outcome = 'halts'; break; }
    if (outcome === 'running' && len <= 48) {
      const key = (cyc ? `${t % spec.blocks.length}:` : '') + seq.subarray(frontPos, endPos).join('');
      const prev = seen.get(key);
      if (prev !== undefined) { outcome = 'repeats'; period = t - prev; repeatAt = prev; if (stopOnRepeat) break; }
      seen.set(key, t);
    }
    const block = blockFor(spec, seq, frontPos, t);
    frontPos += v;
    if (block) {
      if (endPos + block.length > maxLen) { frontPos -= v; break; }
      if (endPos + block.length > cap) {
        cap = Math.min(maxLen, Math.max(cap * 2, endPos + block.length));
        const bigger = new Uint8Array(cap);
        bigger.set(seq.subarray(0, endPos));
        seq = bigger;
      }
      for (let i = 0; i < block.length; i++) seq[endPos++] = block.charCodeAt(i) - 48;
    }
    front[t + 1] = frontPos; end[t + 1] = endPos;
  }
  return { spec, seq: seq.subarray(0, endPos), front: front.subarray(0, t + 1), end: end.subarray(0, t + 1), steps: t, outcome, period, repeatAt };
}

export function lengthAt(run: TagRun, t: number): number {
  return run.end[t] - run.front[t];
}

export type TagBehaviour = 'halts' | 'repeats' | 'grows' | 'irregular';

export const TAG_LABEL: Record<TagBehaviour, string> = {
  halts: 'dies out',
  repeats: 'repeats',
  grows: 'grows steadily',
  irregular: 'irregular',
};

/**
 * A behaviour guess: halts or repeats if the run said so; otherwise "grows" if
 * the length roughly doubles from half time to full time (or more), else
 * "irregular", the interesting case where length wanders up and down.
 */
export function classifyTag(run: TagRun): TagBehaviour {
  if (run.outcome === 'halts') return 'halts';
  if (run.outcome === 'repeats') return 'repeats';
  const a = lengthAt(run, run.steps >> 1), b = lengthAt(run, run.steps);
  if (b >= 1.6 * a && b > 30) return 'grows';
  // Long periods escape the exact check above: look for a length cycle in the second half.
  const lens = Array.from({ length: run.steps + 1 }, (_, t) => lengthAt(run, t));
  if (b <= 48) return 'repeats';
  return isQuasiPeriodic(lens) ? 'repeats' : 'irregular';
}

function isQuasiPeriodic(lens: number[]): boolean {
  const n = lens.length;
  const tail = lens.slice(n >> 1);
  for (let p = 1; p <= tail.length / 3; p++) {
    let ok = true;
    for (let i = p; i < tail.length && ok; i++) if (tail[i] !== tail[i - p]) ok = false;
    if (ok) return true;
  }
  return false;
}

// -------------------------------------------------------- enumerated rule space

/** All 0/1 strings of length 0 … maxLen, shortest first, then in numeric order. */
export function blockList(maxLen: number): string[] {
  const out = [''];
  for (let len = 1; len <= maxLen; len++) for (let x = 0; x < 2 ** len; x++) out.push(x.toString(2).padStart(len, '0'));
  return out;
}

/** Rule number ↔ blocks for an enumerated space: digits in base |blockList|, first block most significant. */
export function blocksFromNumber(n: number, count: number, maxLen: number): string[] {
  const list = blockList(maxLen);
  const out: string[] = [];
  let x = n;
  for (let i = 0; i < count; i++) { out.unshift(list[x % list.length]); x = Math.floor(x / list.length); }
  return out;
}

export function numberFromBlocks(blocks: string[], maxLen: number): number | null {
  const list = blockList(maxLen);
  let n = 0;
  for (const b of blocks) {
    const i = list.indexOf(b);
    if (i < 0) return null;
    n = n * list.length + i;
  }
  return n;
}
