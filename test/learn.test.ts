import { describe, expect, it } from 'vitest';
import { GLOSSARY } from '../src/learn/glossary';
import { describeEdge } from '../src/learn/arity';
import { parseRules, parseState, step } from '../src/categories/hypergraph/model';

describe('glossary', () => {
  it('every [[term]] link points at an existing term', () => {
    const ids = new Set(GLOSSARY.map((g) => g.id));
    for (const g of GLOSSARY) {
      for (const m of g.def.matchAll(/\[\[([^\]|]+)/g)) expect(ids, `${g.id} → ${m[1]}`).toContain(m[1]);
    }
  });
  it('term ids are unique', () => {
    expect(new Set(GLOSSARY.map((g) => g.id)).size).toBe(GLOSSARY.length);
  });
});

describe('arity page', () => {
  it('describes edges of each kind', () => {
    expect(describeEdge([5])).toMatch(/arity 1 \(unary\).*mark/);
    expect(describeEdge([1, 1])).toMatch(/self-loop/);
    expect(describeEdge([1, 2, 3])).toMatch(/arity 3 \(ternary\).*1 in slot 1, 2 in slot 2, 3 in slot 3/);
    expect(describeEdge([1, 1, 2])).toMatch(/Vertex 1 fills more than one slot/);
  });
  it('the walker example moves its unary mark along the path', () => {
    const rules = parseRules('{{x},{x,y}} -> {{x,y},{y}}');
    let edges = parseState('{{1},{1,2},{2,3},{3,4}}');
    // parseState renames vertices 1..4 to 0..3, so the mark starts on 0.
    for (const target of [1, 2, 3]) {
      edges = step(edges, rules, 10).edges;
      expect(edges.filter((e) => e.length === 1)).toEqual([[target]]);
      expect(edges.filter((e) => e.length === 2)).toHaveLength(3);
    }
  });
});

describe('edge lab parser', () => {
  it('keeps vertex names and rejects junk', async () => {
    const { parseEdgeList } = await import('../src/learn/arity');
    expect(parseEdgeList('{{1,2,3},{3,4},{4}}')).toEqual([[1, 2, 3], [3, 4], [4]]);
    expect(() => parseEdgeList('{{a,b}}')).toThrow();
    expect(() => parseEdgeList('{{1,2}} x')).toThrow();
  });
});

describe('learn pages', () => {
  it('every [[term]] in a topic points at an existing term', async () => {
    const { TOPICS } = await import('../src/learn/topics');
    const ids = new Set(GLOSSARY.map((g) => g.id));
    for (const t of TOPICS) {
      const text = t.blocks.map((b) => (typeof b === 'string' ? b : 'list' in b ? b.list.join(' ') : 'note' in b ? b.note : '')).join(' ');
      for (const m of text.matchAll(/\[\[([^\]|]+)/g)) expect(ids, `${t.id} → ${m[1]}`).toContain(m[1]);
    }
  });
});
