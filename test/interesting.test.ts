import { describe, expect, it } from 'vitest';
import { reroll, SeedFilter } from '../src/lib/interesting';
import { isInteresting } from '../src/categories/ca1d/classify';
import { shapeOf, classifyHypergraph } from '../src/categories/hypergraph/interesting';
import { parseRules, parseState } from '../src/categories/hypergraph/model';
import { asymmetry, isInterestingMatrix, symmetrize } from '../src/categories/particles/model';
import { quickNeuralBehaviour } from '../src/categories/conv/model';

describe('reroll', () => {
  it('draws until the test passes', () => {
    let i = 0;
    const r = reroll(() => ++i, (v) => v === 5, 100, 1000, true);
    expect(r).toEqual({ value: 5, tries: 5, found: true });
  });
  it('gives up after maxTries and returns the first draw when disabled', () => {
    let i = 0;
    expect(reroll(() => ++i, () => false, 3, 1000, true)).toEqual({ value: 3, tries: 3, found: false });
    i = 0;
    expect(reroll(() => ++i, () => false, 3, 1000, false)).toEqual({ value: 1, tries: 1, found: true });
  });
});

describe('SeedFilter', () => {
  it('keeps passing seeds in order and stops at the scan limit', async () => {
    const f = new SeedFilter((s) => s % 3 === 0, 20);
    await f.fill(4);
    expect(f.kept).toEqual([3, 6, 9, 12]);
    expect(f.hidden).toBe(8);
    await f.fill(100);
    expect(f.kept).toEqual([3, 6, 9, 12, 15, 18]);
    expect(f.exhausted).toBe(true);
  });
  it('can start from an offset', async () => {
    const f = new SeedFilter(() => true, 10, 100);
    await f.fill(2);
    expect(f.kept).toEqual([101, 102]);
  });
});

describe('cellular automata', () => {
  it('keeps irregular rules and hides uniform and repetitive ones', () => {
    const spec = (code: number) => ({ k: 2, r: 1, totalistic: false, code });
    expect(isInteresting(spec(30))).toBe(true);
    expect(isInteresting(spec(110))).toBe(true);
    expect(isInteresting(spec(0))).toBe(false); // uniform
    expect(isInteresting(spec(4))).toBe(false); // fixed
    expect(isInteresting(spec(2))).toBe(false); // slides
  });
});

describe('hypergraphs', () => {
  it('spots fixed points, linear growth, scattered copies and hubs', () => {
    const run = (rule: string, init: string) => classifyHypergraph(parseRules(rule), parseState(init));
    expect(run('{{x,y},{x,y}} -> {{z,u},{u,y},{x,x}}', '{{1,1},{1,1}}')).toBe('stops');
    expect(run('{{x,y}} -> {{z,y},{u,x}}', '{{1,1}}')).toBe('scattered');
    expect(run('{{x,x}} -> {{x,y},{x,x}}', '{{1,1}}')).toBe('linear');
    expect(run('{{x,y}} -> {{x,y},{x,z},{x,w}}', '{{1,1}}')).toBe('hub');
    expect(run('{{x,y},{x,z}} -> {{x,z},{x,w},{y,w},{z,w}}', '{{1,1},{1,1}}')).toBe('grows');
  });
  it('shapeOf on small hand-made states', () => {
    expect(shapeOf([[1, 2], [2, 3], [3, 4], [4, 1]])).toBe('grows');
    expect(shapeOf([[1, 2], [3, 4], [5, 6], [7, 8]])).toBe('scattered');
    expect(shapeOf([[0, 1], [0, 2], [0, 3], [0, 4]])).toBe('hub');
  });
});

describe('Particle Life', () => {
  it('measures asymmetry', () => {
    expect(asymmetry([1, 0.5, 0.5, 1], 2)).toBe(0);
    expect(asymmetry([0, 1, -1, 0], 2)).toBe(1);
    const m = [0.3, -0.8, 0.6, 0.1, 0.9, -0.2, -0.5, 0.4, 0.7];
    expect(asymmetry(symmetrize(m, 3), 3)).toBe(0);
  });
  it('hides symmetric matrices and keeps chasers', () => {
    expect(isInterestingMatrix(2, [0.5, 0.3, 0.3, 0.5])).toBe(false);
    expect(isInterestingMatrix(2, [0, 1, -1, 0])).toBe(true);
  });
});

describe('convolution automata', () => {
  it('the quick check sees a dying kernel', () => {
    expect(quickNeuralBehaviour([0, 0, 0, 0, 0, 0, 0, 0, 0], 'x', 1)).toBe('dies');
  });
});
