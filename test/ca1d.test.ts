import { describe, expect, it } from 'vitest';
import { buildInit, ecaEquivalents, evolve, ruleCount } from '../src/categories/ca1d/engine';

const single = { kind: 'single' as const, pattern: '1', density: 0.5, seed: 1, width: 0 };

describe('1D cellular automata', () => {
  it('rule 30 centre column matches the known sequence', () => {
    const steps = 20;
    const init = buildInit(single, 2, 1, steps, 'infinite');
    const ev = evolve({ k: 2, r: 1, totalistic: false, code: 30 }, init, steps, 'infinite');
    const mid = (ev.width - 1) / 2;
    const col = Array.from({ length: steps + 1 }, (_, t) => ev.cells[t * ev.width + mid]).join('');
    expect(col).toBe('110111001100010110010');
  });

  it('rule 90 gives Pascal triangle mod 2', () => {
    const steps = 8;
    const init = buildInit(single, 2, 1, steps, 'infinite');
    const ev = evolve({ k: 2, r: 1, totalistic: false, code: 90 }, init, steps, 'infinite');
    const row4 = Array.from(ev.cells.slice(4 * ev.width, 5 * ev.width)).join('');
    expect(row4).toBe('00001000000010000'.padStart(ev.width, '0').slice(0, ev.width));
  });

  it('tracks an evolving background for rules where 000 -> 1', () => {
    const steps = 3;
    const init = buildInit(single, 2, 1, steps, 'infinite');
    const ev = evolve({ k: 2, r: 1, totalistic: false, code: 1 }, init, steps, 'infinite');
    expect(Array.from(ev.background)).toEqual([0, 1, 0, 1]);
    // The edges of row 1 are background-coloured (1).
    expect(ev.cells[ev.width]).toBe(1);
  });

  it('counts rule spaces', () => {
    expect(ruleCount(2, 1, false)).toBe(256);
    expect(ruleCount(3, 1, true)).toBe(2187);
  });

  it('finds 88 symmetry classes of elementary rules', () => {
    const minimal = new Set(Array.from({ length: 256 }, (_, r) => ecaEquivalents(r).minimal));
    expect(minimal.size).toBe(88);
    expect(ecaEquivalents(110)).toMatchObject({ mirror: 124, complement: 137, both: 193 });
  });
});
