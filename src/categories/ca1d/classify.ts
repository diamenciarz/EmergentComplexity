import { buildInit, CASpec, evolve } from './engine';

/**
 * A rough, automatic guess at a 1D rule's long-run behaviour, in the spirit of
 * Wolfram's four classes. It runs the rule from a random row on a cyclic
 * strip and inspects the last rows:
 *
 * - uniform:    every cell ends up the same colour (class 1)
 * - repetitive: the row repeats after a short period, possibly shifted (class 2)
 * - irregular:  neither (classes 3 and 4; telling them apart needs a human eye)
 *
 * This is a heuristic: long transients or slow-moving structures can fool it.
 */
export type Behaviour = 'uniform' | 'repetitive' | 'irregular';

export const BEHAVIOUR_LABEL: Record<Behaviour, string> = {
  uniform: 'Uniform (class 1)',
  repetitive: 'Repetitive (class 2)',
  irregular: 'Irregular (class 3 or 4)',
};

const cache = new Map<string, Behaviour>();

export function classify(spec: CASpec, width = 151, steps = 300, seed = 12345): Behaviour {
  const key = `${spec.k}/${spec.r}/${spec.totalistic ? 't' : 'g'}/${spec.code}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const init = buildInit({ kind: 'random', pattern: '', density: 0.5, seed, width }, spec.k, spec.r, steps, 'wrap');
  const ev = evolve(spec, init, steps, 'wrap');
  const row = (t: number) => ev.cells.subarray(t * width, (t + 1) * width);
  const last = row(steps);
  let out: Behaviour;
  if (last.every((v) => v === last[0]) && row(steps - 1).every((v) => v === row(steps - 1)[0])) {
    out = 'uniform';
  } else {
    out = 'irregular';
    search: for (let p = 1; p <= 24; p++) {
      for (let s = -p * spec.r; s <= p * spec.r; s++) {
        if (shiftedEqual(last, row(steps - p), s) && shiftedEqual(row(steps - 1), row(steps - 1 - p), s)) { out = 'repetitive'; break search; }
      }
    }
  }
  cache.set(key, out);
  return out;
}

function shiftedEqual(a: Uint8Array, b: Uint8Array, s: number): boolean {
  const n = a.length;
  for (let i = 0; i < n; i++) if (a[i] !== b[(((i - s) % n) + n) % n]) return false;
  return true;
}

/**
 * For the "Interesting only" filter: uniform (class 1) and repetitive (class 2)
 * rules are boring; irregular ones (classes 3 and 4) stay.
 */
export function isInteresting(spec: CASpec): boolean {
  return classify(spec) === 'irregular';
}
