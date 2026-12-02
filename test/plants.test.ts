import { describe, expect, it } from 'vitest';
import { feedPlants, grow, hitEdge, makeFlyers, makePlants, PLANT, pushPlant, releaseOrphans } from '../src/categories/game/plants';
import { forcesAt, K_ALL, makeWorld, TICKS_PER_SECOND, WOOD } from '../src/categories/game/world';

const r = 0.0234;

describe('plants', () => {
  it('are determined by the seed', () => {
    const a = makePlants(77, r), b = makePlants(77, r);
    expect(a.map((p) => [p.edges, p.xs, p.colour, p.anchored])).toEqual(b.map((p) => [p.edges, p.xs, p.colour, p.anchored]));
    expect(makePlants(78, r)[0].rootX).not.toBe(a[0].rootX);
  });

  it('start as seedlings anchored at the root', () => {
    for (const p of makePlants(5, r)) {
      expect(p.ids.length).toBeGreaterThan(3);
      expect(p.ids.length).toBeLessThan(40);
      expect(p.anchored[0]).toBe(true);
    }
  });

  it('never grow past their size limit', () => {
    const p = makePlants(9, r, 1)[0];
    for (let i = 0; i < 2000; i++) grow(p, p.ids[i % p.ids.length], 0, r, true);
    expect(p.ids.length).toBeLessThanOrEqual(PLANT.cap);
  });

  it('grow old branches more slowly', () => {
    const tries = 400;
    const rate = (age: number) => {
      const p = makePlants(3, r, 1)[0];
      let n = 0;
      for (let i = 0; i < tries && p.ids.length < PLANT.cap - 4; i++) {
        const before = p.growthEvents;
        grow(p, p.ids[0], age * TICKS_PER_SECOND, r);
        if (p.growthEvents > before) { n++; p.born = p.born.map(() => 0); }
      }
      return n;
    };
    expect(rate(5 * PLANT.halfLife)).toBeLessThan(rate(0));
  });

  it('grow only where they are fed, and take root after much contact', () => {
    const p = makePlants(12, r, 1)[0];
    const touch = new Uint32Array(PLANT.cap);
    expect(feedPlants([p], touch, 0, r)).toBe(0);
    touch[1] = PLANT.anchorTouch;
    feedPlants([p], touch, 0, r);
    expect(p.anchored[1]).toBe(true);
  });

  it('are pushed around except where anchored', () => {
    const p = makePlants(4, r, 1)[0];
    const x0 = p.xs.slice();
    const dx = new Float64Array(PLANT.cap).fill(1), dy = new Float64Array(PLANT.cap);
    pushPlant(p, dx, dy, 0.5, 0.5, 0, 0.02);
    p.ids.forEach((_, s) => (p.anchored[s] ? expect(p.xs[s]).toBe(x0[s]) : expect(p.xs[s]).not.toBe(x0[s])));
  });
});

describe('flyers and extra colours', () => {
  it('start in seeded flocks', () => {
    expect(makeFlyers(3, 100)).toEqual(makeFlyers(3, 100));
    expect(makeFlyers(3, 100).xs.length).toBeGreaterThan(80);
  });
  it('have matrix columns that particles feel', () => {
    const f = forcesAt(makeWorld(2), 0);
    expect(f.matrix).toHaveLength(K_ALL * K_ALL);
    expect(f.matrix.slice(5, 7).some((v) => v !== 0)).toBe(true);
    expect(f.matrix.slice(5 * K_ALL, 5 * K_ALL + 5).some((v) => v !== 0)).toBe(true); // flyers' own row
    expect(f.matrix.slice(6 * K_ALL).every((v) => v === 0)).toBe(true); // wood feels nothing
  });
});

describe('freed vertices', () => {
  it('leave the plant as particles once all their edges break, uprooted if anchored', () => {
    const p = makePlants(5, r)[0];
    expect(releaseOrphans(p)).toEqual([]);
    const rootSlot = 0;
    const rootId = p.ids[rootSlot];
    // Break every edge touching the root.
    for (let i = p.edges.length - 1; i >= 0; i--) if (p.edges[i].includes(rootId)) hitEdge(p, i, 1e9, 10);
    const free = releaseOrphans(p);
    expect(free.length).toBeGreaterThanOrEqual(1);
    expect(p.freed[rootSlot]).toBe(true);
    expect(p.anchored[rootSlot]).toBe(false);
    // Wood comes out in the plant's feed colour; nothing is released twice.
    expect(free.every((v) => v.colour !== WOOD)).toBe(true);
    expect(free.some((v) => v.colour === p.feed)).toBe(true);
    expect(releaseOrphans(p)).toEqual([]);
  });
});
