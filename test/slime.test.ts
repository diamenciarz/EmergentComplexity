import { describe, expect, it } from 'vitest';
import { ConvSim, NEURAL_PRESETS, neuralRule } from '../src/categories/conv/model';
import { MOLD, MOLD_STAMP, MOLD_STAMP_W, moldCentre, PATCH_W, seedAgents, seedSpot, slideSlime, SLIME, slimeDrift, slimeKeep, solidNear, SlimePatch } from '../src/categories/game/slime';

/** A patch centred on grid cell (100, 100) with a wall column at grid x = 103. */
const patch = (): SlimePatch => {
  const values = new Float32Array(PATCH_W * PATCH_W);
  for (let dy = -SLIME.patch; dy <= SLIME.patch; dy++) values[(dy + SLIME.patch) * PATCH_W + 3 + SLIME.patch] = SLIME.wall + 1;
  return { ox: 100, oy: 100, values };
};
const at = (cx: number) => (cx + 0.5) / SLIME.size;

describe('slime', () => {
  it('sees walls near a disc and not far from it', () => {
    const p = patch();
    expect(solidNear(p, at(102.6), at(100), 0.6 / SLIME.size)).toBe(true);
    expect(solidNear(p, at(100), at(100), 0.6 / SLIME.size)).toBe(false);
    expect(solidNear(null, at(103), at(100), 1)).toBe(false);
  });

  it('stops the cell at a vein but lets it slide along it', () => {
    const p = patch(), r = 0.4 / SLIME.size;
    const blocked = slideSlime(p, at(101.5), at(100), at(103), at(100), r);
    expect(blocked.hitX).toBe(true);
    expect(blocked.x).toBeCloseTo(at(101.5));
    const slide = slideSlime(p, at(101.5), at(100), at(103), at(101), r);
    expect(slide.y).toBeCloseTo(at(101));
    expect(slide.x).toBeCloseTo(at(101.5));
    // Already inside: free to move (the cell has to shoot its way out, but is never stuck).
    const inside = slideSlime(p, at(103), at(100), at(103.4), at(100), r);
    expect(inside.hitX || inside.hitY).toBe(false);
  });

  it('spreads in storms and recedes when calm', () => {
    expect(slimeKeep(1)).toBeGreaterThan(slimeKeep(0));
    expect(slimeDrift(1)).toBeGreaterThan(0);
    expect(slimeDrift(0)).toBeLessThan(0);
  });

  it('seeds away from the cell, inside the world', () => {
    let s = 1;
    const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const [x, y] = seedSpot(0.5, 0.5, 0.3, rand);
    expect(Math.hypot(x - 0.5, y - 0.5)).toBeGreaterThanOrEqual(0.3);
    const a = seedAgents(0.99, 0.01, 100, rand);
    for (let i = 0; i < 100; i++) {
      expect(a[i * 4]).toBeGreaterThanOrEqual(0); expect(a[i * 4]).toBeLessThan(1);
      expect(a[i * 4 + 3]).toBe(1);
    }
  });

  it('stamps mold that lives: spreads when calm, holds in a storm', () => {
    const act = NEURAL_PRESETS.find((x) => x.name === 'Slime mould')!.act;
    const grow = (centre: number, steps: number) => {
      const n = 96, k = [MOLD.corner, MOLD.edge, MOLD.corner, MOLD.edge, centre, MOLD.edge, MOLD.corner, MOLD.edge, MOLD.corner];
      const sim = new ConvSim(n, neuralRule({ kernel: k, act }));
      for (let y = 0; y < MOLD_STAMP_W; y++) for (let x = 0; x < MOLD_STAMP_W; x++) sim.a[(40 + y) * n + 40 + x] = MOLD_STAMP[y * MOLD_STAMP_W + x];
      for (let t = 0; t < steps; t++) sim.step();
      return sim.a.filter((v) => v > MOLD.wall).length;
    };
    const start = MOLD_STAMP.filter((v) => v > MOLD.wall).length;
    expect(grow(MOLD.centreCalm, 200)).toBeGreaterThan(start * 3);
    expect(grow(MOLD.centreStorm, 200)).toBeGreaterThan(0);
    expect(moldCentre(0, 0)).toBe(MOLD.centreCalm);
    expect(moldCentre(0, 1)).toBe(MOLD.centreStorm);
  });
});
