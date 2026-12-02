import { describe, expect, it } from 'vitest';
import { ALIVE, classifyRule, formatRule, LifeSim, NAMED_RULES, parseRLE, parseRule, population, ruleFromNumber, ruleNumber, spaceSize, stampPattern } from '../src/categories/life/model';

const run = (rule: string, rle: string, n: number, steps: number) => {
  const sim = new LifeSim(n, parseRule(rule));
  stampPattern(sim.a, n, parseRLE(rle), n / 2, n / 2);
  const pops = [sim.population()];
  for (let t = 0; t < steps; t++) { sim.step(); pops.push(sim.population()); }
  return { sim, pops };
};
const live = (sim: LifeSim) => [...sim.a.keys()].filter((i) => (sim.a[i] & 255) === 1);

describe('Life-like rules', () => {
  it('reads and writes B/S notation', () => {
    expect(formatRule(parseRule('b3s23'))).toBe('B3/S23');
    expect(formatRule(parseRule('23/3'))).toBe('B3/S23');
    expect(formatRule(parseRule('B2/S/C3'))).toBe('B2/S/C3');
    expect(formatRule(parseRule('B1/S1V'))).toBe('B1/S1V');
    expect(() => parseRule('B9/S2')).toThrow();
    expect(() => parseRule('B5/S1V')).toThrow();
    for (const r of NAMED_RULES) expect(formatRule(parseRule(r.rule))).toBe(r.rule);
  });
  it('numbers rules', () => {
    expect(ruleNumber(parseRule('B3/S23'))).toBe(6152);
    expect(spaceSize('moore')).toBe(262144);
    expect(spaceSize('vn')).toBe(1024);
    for (const n of [0, 6152, 262143]) expect(ruleNumber(ruleFromNumber(n))).toBe(n);
  });
  it('moves a glider one cell diagonally every 4 steps', () => {
    const { sim } = run('B3/S23', 'bob$2bo$3o!', 16, 0);
    const before = live(sim).map((i) => [(i % 16 + 1) % 16, (Math.floor(i / 16) + 1) % 16]).map(([x, y]) => y * 16 + x).sort((a, b) => a - b);
    for (let t = 0; t < 4; t++) sim.step();
    expect(live(sim).sort((a, b) => a - b)).toEqual(before);
  });
  it('reproduces known Life facts', () => {
    expect(run('B3/S23', '6bob$2o6b$bo3b3o!', 128, 130).pops.indexOf(0)).toBe(130); // diehard
    const gun = run('B3/S23', '24bo11b$22bobo11b$12b2o6b2o12b2o$11bo3bo4b2o12b2o$2o8bo5bo3b2o14b$2o8bo3bob2o4bobo11b$10bo5bo7bo11b$11bo3bo20b$12b2o!', 128, 60).pops;
    expect([gun[30] - gun[0], gun[60] - gun[30]]).toEqual([5, 5]); // one glider per 30 steps
    expect(run('B3/S23', 'b2o$2o$bo!', 512, 1103).pops[1103]).toBe(116); // R-pentomino's final population
  });
  it('Generations cells fade through dying states', () => {
    const sim = new LifeSim(8, parseRule('B/S/C4'));
    sim.a[0] = ALIVE;
    sim.step();
    expect(sim.a[0] & 255).toBe(2);
    sim.step();
    expect(sim.a[0] & 255).toBe(3);
    sim.step();
    expect(sim.a[0] & 255).toBe(0);
    expect(population(sim.a)).toBe(0);
  });
  it('classifies soups', () => {
    expect(classifyRule(parseRule('B3/S23')).kind).toBe('sparse');
    expect(classifyRule(parseRule('B2/S')).kind).toBe('chaotic');
    expect(classifyRule(parseRule('B3/S012345678')).kind).toBe('still');
    expect(classifyRule(parseRule('B/S')).kind).toBe('dies');
  });
});
