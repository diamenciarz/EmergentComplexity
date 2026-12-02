import { describe, expect, it } from 'vitest';
import { birdRand, DEFAULT_FLOCK, flockFromQuery, FlockSim, flockToQuery, polarisation } from '../src/categories/boids/model';

const run = (p: Partial<typeof DEFAULT_FLOCK>, steps: number) => {
  const s = new FlockSim({ ...DEFAULT_FLOCK, n: 600, r: 0.06, ...p });
  for (let t = 0; t < steps; t++) s.step();
  return s;
};

describe('flocking', () => {
  it('random numbers are in [0, 1) and repeatable', () => {
    const xs = Array.from({ length: 1000 }, (_, i) => birdRand(i, 7));
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThan(1);
    expect(birdRand(3, 9)).toBe(birdRand(3, 9));
    expect(Math.abs(xs.reduce((a, b) => a + b, 0) / 1000 - 0.5)).toBeLessThan(0.05);
  });
  it('alignment orders a flock; no rules leave it disordered', () => {
    expect(polarisation(run({}, 0).b.vx, run({}, 0).b.vy)).toBeLessThan(0.15);
    const aligned = run({ n: 800, r: 0.08, wAlign: 1, wCohesion: 0, wSeparation: 0, noise: 0 }, 900);
    expect(polarisation(aligned.b.vx, aligned.b.vy)).toBeGreaterThan(0.7);
    const gas = run({ wAlign: 0, wCohesion: 0, wSeparation: 0, noise: 0.5 }, 600);
    expect(polarisation(gas.b.vx, gas.b.vy)).toBeLessThan(0.15);
  });
  it('Vicsek: low noise orders, high noise does not', () => {
    const lo = run({ model: 'vicsek', noise: 0.1 }, 900), hi = run({ model: 'vicsek', noise: 0.9 }, 900);
    expect(polarisation(lo.b.vx, lo.b.vy)).toBeGreaterThan(0.8);
    expect(polarisation(hi.b.vx, hi.b.vy)).toBeLessThan(0.2);
    for (let i = 0; i < 10; i++) expect(Math.hypot(lo.b.vx[i], lo.b.vy[i])).toBeCloseTo(DEFAULT_FLOCK.speed, 6);
  });
  it('round-trips parameters through the URL', () => {
    const p = { ...DEFAULT_FLOCK, model: 'vicsek' as const, noise: 0.45, n: 8000, r: 0.02, species: 2, ownKind: false, seed: 5 };
    expect(flockFromQuery(flockToQuery(p))).toEqual(p);
  });
});
