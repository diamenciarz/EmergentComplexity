import { describe, expect, it } from 'vitest';
import { cross, express, randomDNA, TRAITS, traitCount } from '../src/categories/game/dna';
import { rng } from '../src/lib/rng';
import { makePlants, pollinate } from '../src/categories/game/plants';

describe('plant DNA', () => {
  it('trades one strength for another on every gene', () => {
    const base = randomDNA(rng(1), 2);
    const lo = express({ ...base, growth: 0, reach: 0, bloom: 0, spread: 0 });
    const hi = express({ ...base, growth: 1, reach: 1, bloom: 1, spread: 1 });
    expect(hi.hunger).toBeLessThan(lo.hunger); // grows faster…
    expect(hi.edgeHp).toBeLessThan(lo.edgeHp); // …but breaks more easily
    expect(hi.maxBlooms).toBeGreaterThan(lo.maxBlooms);
    expect(hi.burstFruit).toBeLessThan(lo.burstFruit);
    expect(hi.seedDrift).toBeGreaterThan(lo.seedDrift);
    expect(hi.anchorChance).toBeLessThan(lo.anchorChance);
  });

  it('charges growth for every trait', () => {
    const d = { ...randomDNA(rng(2), 3), thorns: false, glow: false, toxic: false, hollow: false, regrow: false };
    const all = { ...d, thorns: true, glow: true, toxic: true, hollow: true, regrow: true };
    expect(traitCount(all)).toBe(TRAITS.length);
    expect(express(all).ownGrowth).toBeLessThan(express(d).ownGrowth);
  });

  it('crosses by averaging genes with a little mutation, and takes traits from a parent', () => {
    const a = { ...randomDNA(rng(3), 2), growth: 0.1, thorns: true };
    const b = { ...randomDNA(rng(4), 4), growth: 0.9, thorns: true };
    const kids = Array.from({ length: 200 }, (_, i) => cross(a, b, rng(100 + i)));
    const mean = kids.reduce((s, k) => s + k.growth, 0) / kids.length;
    expect(mean).toBeGreaterThan(0.4);
    expect(mean).toBeLessThan(0.6);
    expect(kids.filter((k) => k.thorns).length).toBeGreaterThan(170);
    expect(kids.every((k) => k.feed >= 2 && k.feed <= 4)).toBe(true);
  });

  it('gives seeds DNA from both parents, reproducibly', () => {
    const run = () => {
      const [p, q] = makePlants(21, 0.0234);
      let seed = null;
      for (let k = 0; k < 8 && !seed; k++) seed = pollinate(p, 1, 100, 0.0234, 7, q);
      return { seed, p, q };
    };
    const a = run(), b = run();
    expect(a.seed).not.toBeNull();
    expect(a.seed!.dna).toEqual(b.seed!.dna);
    const lo = Math.min(a.p.dna.growth, a.q.dna.growth) - 0.3, hi = Math.max(a.p.dna.growth, a.q.dna.growth) + 0.3;
    expect(a.seed!.dna.growth).toBeGreaterThan(lo);
    expect(a.seed!.dna.growth).toBeLessThan(hi);
  });
});
