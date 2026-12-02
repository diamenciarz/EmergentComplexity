import { describe, expect, it } from 'vitest';
import {
  decodeMatrix, encodeMatrix, forceCurve, isSymmetric, motionStats, neighbours, ParticleSim, paramsFromQuery, paramsToQuery,
  PRESETS, radiusFor, randomMatrix, resizeMatrix, symmetrize,
} from '../src/categories/particles/model';
import { rng } from '../src/lib/rng';
import { GLOSSARY } from '../src/learn/glossary';
import { TOPICS } from '../src/learn/topics';

describe('force law', () => {
  it('repels inside the core whatever the matrix says', () => {
    expect(forceCurve(0, 1, 0.3)).toBe(-1);
    expect(forceCurve(0.15, 1, 0.3)).toBeCloseTo(-0.5);
    expect(forceCurve(0.15, -1, 0.3)).toBeCloseTo(-0.5);
  });
  it('peaks at the matrix value halfway between the core and the radius, and vanishes beyond', () => {
    expect(forceCurve(0.65, 0.7, 0.3)).toBeCloseTo(0.7);
    expect(forceCurve(0.3, 0.7, 0.3)).toBeCloseTo(0);
    expect(forceCurve(0.999, 0.7, 0.3)).toBeCloseTo(0, 2);
    expect(forceCurve(1.2, 0.7, 0.3)).toBe(0);
  });
});

describe('matrices', () => {
  it('round-trip through the URL', () => {
    const m = randomMatrix(5, rng(3));
    expect(decodeMatrix(encodeMatrix(m), 5)).toEqual(m);
    expect(decodeMatrix('1,2,3', 2)).toBeNull();
  });
  it('symmetrize averages mirrored entries', () => {
    const m = symmetrize([0, 1, -1, 0], 2);
    expect(m).toEqual([0, 0, 0, 0]);
    expect(isSymmetric(m, 2)).toBe(true);
    expect(isSymmetric(randomMatrix(4, rng(1), true), 4)).toBe(true);
  });
  it('resizing keeps the shared block', () => {
    const m = resizeMatrix([1, 2, 3, 4], 2, 3, rng(1));
    expect(m).toHaveLength(9);
    expect([m[0], m[1], m[3], m[4]]).toEqual([1, 2, 3, 4]);
    expect(resizeMatrix(m, 3, 2, rng(1))).toEqual([1, 2, 3, 4]);
  });
  it('presets are well formed', () => {
    for (const p of PRESETS) {
      expect(p.matrix, p.name).toHaveLength(p.k * p.k);
      expect(p.matrix.every((v) => v >= -1 && v <= 1), p.name).toBe(true);
    }
  });
});

describe('parameters', () => {
  it('round-trip through the query string', () => {
    const p = paramsFromQuery(new URLSearchParams('k=3&m=10,-20,30,40,50,60,-70,80,90&n=900&r=0.05&f=0.1&F=12&b=0.25&seed=42'), 1500, 4000);
    expect(paramsFromQuery(paramsToQuery(p), 1500, 4000)).toEqual(p);
    expect(p.matrix[1]).toBeCloseTo(-0.2);
  });
  it('a preset link uses the preset density', () => {
    const snakes = PRESETS.find((p) => p.name === 'Snakes')!;
    const p = paramsFromQuery(new URLSearchParams({ k: '6', m: encodeMatrix(snakes.matrix), n: '2000' }), 1500, 4000);
    expect(neighbours(p.n, p.r)).toBeCloseTo(10, 0);
  });
  it('radius for a density', () => {
    expect(neighbours(8000, radiusFor(8000, 30))).toBeCloseTo(30, 0);
  });
});

describe('CPU simulation', () => {
  const run = (k: number, matrix: number[], steps: number) => {
    const sim = new ParticleSim({ k, n: 400, r: radiusFor(400, 30), friction: 0.04, force: 10, beta: 0.3, seed: 5, matrix });
    for (let t = 0; t < steps; t++) sim.step();
    return sim;
  };
  it('keeps particles inside the unit square', () => {
    const sim = run(3, randomMatrix(3, rng(9)), 100);
    for (let i = 0; i < sim.n; i++) {
      expect(sim.p.x[i]).toBeGreaterThanOrEqual(0); expect(sim.p.x[i]).toBeLessThan(1);
      expect(sim.p.y[i]).toBeGreaterThanOrEqual(0); expect(sim.p.y[i]).toBeLessThan(1);
    }
  });
  it('a symmetric matrix conserves momentum (no net drift)', () => {
    const sim = run(4, randomMatrix(4, rng(2), true), 200);
    expect(motionStats(sim.p.vx, sim.p.vy).drift).toBeLessThan(1e-4);
  });
  it('chasers keep moving, while their symmetric average settles', () => {
    const r = radiusFor(400, 30);
    const moving = motionStats(run(2, [0, 1, -1, 0], 600).p.vx, run(2, [0, 1, -1, 0], 600).p.vy);
    const sym = run(2, [0, 0, 0, 0], 600);
    const still = motionStats(sym.p.vx, sym.p.vy);
    expect(moving.speed / r).toBeGreaterThan(0.3);
    expect(still.speed / r).toBeLessThan(moving.speed / r / 5);
  });
  it('is deterministic for a seed', () => {
    const a = run(3, [0.1, 0.5, -0.3, 0.2, 0.9, -0.1, 0.4, -0.7, 0.3], 50), b = run(3, [0.1, 0.5, -0.3, 0.2, 0.9, -0.1, 0.4, -0.7, 0.3], 50);
    expect(Array.from(a.p.x)).toEqual(Array.from(b.p.x));
  });
});

describe('learn content', () => {
  it('every glossary term with a topic points at a real topic', () => {
    const ids = new Set(TOPICS.map((t) => t.id));
    for (const g of GLOSSARY) if (g.topic) expect(ids, g.id).toContain(g.topic);
  });
});
