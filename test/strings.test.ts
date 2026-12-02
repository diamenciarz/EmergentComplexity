import { describe, expect, it } from 'vitest';
import { classifySequence, parseSeqRules, ruleFromNumber, numberFromRule, run2D, runBlock, runNeighbour, runSequential, SPACES } from '../src/categories/substitution/model';
import { classifyMultiway, parseMWRules, rulesFromNumber, runMultiway, SINGLE, successors } from '../src/categories/multiway/model';

const str = (a: Uint8Array) => Array.from(a).join('');

describe('substitution systems', () => {
  it('builds Thue–Morse and the Fibonacci word', () => {
    expect(runBlock(['01', '10'], '0', 3).map(str)).toEqual(['0', '01', '0110', '01101001']);
    expect(runBlock(['01', '0'], '0', 8).map((r) => r.length)).toEqual([1, 2, 3, 5, 8, 13, 21, 34, 55]);
  });
  it('uses the right neighbour (0 past the end)', () => {
    // 00→0, 01→1, 10→11, 11→0 ; "1" has neighbour 0 → case 10 → "11"; "11": (1,1)→0, (1,0)→11 → "011"
    expect(runNeighbour(['0', '1', '11', '0'], '1', 2).map(str)).toEqual(['1', '11', '011']);
  });
  it('2D blocks double the grid', () => {
    const g = run2D(['0000', '1110'], 3);
    expect(g.map((x) => x.size)).toEqual([1, 2, 4, 8]);
    expect(g[3].cells.reduce((a, b) => a + b, 0)).toBe(27); // 3³ dark cells
  });
  it('sequential rules apply the first matching rule once, leftmost', () => {
    const run = runSequential(parseSeqRules('BA -> AB, A -> BAA'), 'ABA', 3);
    expect(run.map((s) => s.s)).toEqual(['ABA', 'AAB', 'BAAAB', 'ABAAB']);
    expect(() => parseSeqRules('X -> Y')).toThrow();
  });
  it('classifies regular and random-looking rules', () => {
    expect(classifySequence(runBlock(['01', '10'], '0', 12).at(-1)!)).toBe('regular');
    expect(classifySequence(runNeighbour(['0', '1', '11', '0'], '1', 40, 8000).at(-1)!)).toBe('irregular');
  });
  it('numbers enumerated rules', () => {
    const sp = SPACES.neighbour;
    for (const n of [0, 66, 1295]) expect(numberFromRule(ruleFromNumber(n, sp.cases, sp.options), sp.options)).toBe(n);
  });
});

describe('multiway systems', () => {
  it('lists every successor', () => {
    expect(successors('ABBA', parseMWRules('A -> BBB, BB -> A')).sort()).toEqual(['AAA', 'ABBBBB', 'BBBBBA'].sort());
  });
  it('counts states like Fibonacci for A → AB, B → A', () => {
    const g = runMultiway(parseMWRules('A -> AB, B -> A'), 'A', 8);
    expect(g.gens.map((x) => x.length)).toEqual([1, 1, 2, 3, 5, 8, 13, 21, 34]);
    expect(classifyMultiway(g)).toBe('exponential');
  });
  it('sorting merges into one final state', () => {
    const g = runMultiway(parseMWRules('AB -> BA'), 'ABABAB', 12);
    expect(classifyMultiway(g)).toBe('finite');
    expect(g.nodes.filter((n) => !successors(n.s, parseMWRules('AB -> BA')).length).map((n) => n.s)).toEqual(['BBBAAA']);
  });
  it('enumerates rule pairs', () => {
    expect(rulesFromNumber(0, 2)).toEqual([{ lhs: 'A', rhs: '' }, { lhs: 'A', rhs: '' }]);
    expect(rulesFromNumber(SINGLE ** 2 - 1, 2)[1]).toEqual({ lhs: 'BB', rhs: 'BBB' });
  });
});
