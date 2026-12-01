import { describe, expect, it } from 'vitest';
import { evolveHypergraph, parseRules, parseState, randomRule, signature, step } from '../src/categories/hypergraph/model';

describe('hypergraph rewriting', () => {
  it('parses rules and states', () => {
    const [r] = parseRules('{{x,y},{x,z}} -> {{x,z},{x,w},{y,w},{z,w}}');
    expect(r.lhs).toEqual([['x', 'y'], ['x', 'z']]);
    expect(r.rhs.length).toBe(4);
    expect(signature(r)).toBe('2₂ → 4₂');
    expect(parseState('{{a,b},{b,c}}')).toEqual([[0, 1], [1, 2]]);
    expect(() => parseRules('{{x,y}} {{x}}')).toThrow();
  });

  it('applies every non-overlapping match in a generation', () => {
    const rules = parseRules('{{x,y}} -> {{x,y},{y,z}}');
    const { generations } = evolveHypergraph([[0, 1]], rules, { steps: 5, maxEdges: 1e6 });
    expect(generations.map((g) => g.edges.length)).toEqual([1, 2, 4, 8, 16, 32]);
    expect(generations[5].vertexCount).toBe(33);
  });

  it('matches repeated variables and can bind different variables to one vertex', () => {
    const rules = parseRules('{{x,x}} -> {{x,y},{y,x}}');
    const r = step([[0, 0], [0, 1]], rules, 2);
    expect(r.events).toBe(1);
    expect(r.edges).toEqual([[0, 1], [0, 2], [2, 0]]);
    // {{x,y},{x,z}} matches two self-loops on the same vertex
    const r2 = step([[0, 0], [0, 0]], parseRules('{{x,y},{x,z}} -> {{x,z},{x,w},{y,w},{z,w}}'), 1);
    expect(r2.events).toBe(1);
    expect(r2.edges).toEqual([[0, 0], [0, 1], [0, 1], [0, 1]]);
  });

  it('stops at a fixed point', () => {
    const { generations } = evolveHypergraph([[0, 1]], parseRules('{{x,y},{y,z}} -> {{x,z}}'), { steps: 10, maxEdges: 100 });
    expect(generations.length).toBe(1);
  });

  it('random rules are deterministic and connected', () => {
    const a = randomRule({ lhs: [2, 2], rhs: [2, 2, 2] }, 42);
    const b = randomRule({ lhs: [2, 2], rhs: [2, 2, 2] }, 42);
    expect(a).toEqual(b);
    expect(a.lhs[1].some((v) => a.lhs[0].includes(v))).toBe(true);
  });
});
