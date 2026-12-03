import { describe, expect, it } from 'vitest';
import { AREAS, CURRICULUM } from '../src/curriculum/data';
import { CATEGORIES, TREE, allGroups, groupTopics } from '../src/categories/registry';
import { TOPICS } from '../src/learn/topics';
import { layoutArea } from '../src/curriculum/layout';

describe('curriculum', () => {
  const ids = new Set(CURRICULUM.map((t) => t.id));
  it('has unique ids that do not clash with routes, categories or lessons', () => {
    expect(ids.size).toBe(CURRICULUM.length);
    const taken = new Set([...CATEGORIES.map((c) => c.id), ...allGroups().map((g) => g.id), 'plan', 'learn', 'subject', 'concept', 'bookmarks', 'changelog', 'gpu']);
    for (const t of CURRICULUM) expect(taken.has(t.id), t.id).toBe(false);
  });
  it('only depends on topics that exist, never on itself', () => {
    for (const t of CURRICULUM) for (const d of t.deps) {
      expect(ids.has(d), `${t.id} -> ${d}`).toBe(true);
      expect(d).not.toBe(t.id);
    }
  });
  it('is acyclic', () => {
    const byId = new Map(CURRICULUM.map((t) => [t.id, t]));
    const state = new Map<string, number>();
    const visit = (id: string, path: string[]): void => {
      if (state.get(id) === 2) return;
      if (state.get(id) === 1) throw new Error(`cycle: ${[...path, id].join(' -> ')}`);
      state.set(id, 1);
      for (const d of byId.get(id)!.deps) visit(d, [...path, id]);
      state.set(id, 2);
    };
    for (const t of CURRICULUM) visit(t.id, []);
  });
  it('uses known areas and places every topic in the index exactly once', () => {
    const areaIds = new Set(AREAS.map((a) => a.id));
    for (const t of CURRICULUM) expect(areaIds.has(t.area), t.id).toBe(true);
    const placed = TREE.flatMap(groupTopics);
    expect(placed.length).toBe(CURRICULUM.length);
    expect(new Set(placed).size).toBe(placed.length);
    for (const a of AREAS) expect(CURRICULUM.some((t) => t.area === a.id), a.id).toBe(true);
  });
  it('only points at lessons and simulations that exist', () => {
    const ready = new Set([...CATEGORIES.filter((c) => c.status === 'ready').map((c) => c.id), ...TOPICS.map((t) => t.id)]);
    for (const t of CURRICULUM) for (const c of t.covers ?? []) expect(ready.has(c), `${t.id} covers ${c}`).toBe(true);
  });
  it('lays out every area left to right with no overlaps', () => {
    for (const a of AREAS) {
      const L = layoutArea(a.id);
      for (const e of L.edges) expect(L.nodes.get(e.from)!.x).toBeLessThan(L.nodes.get(e.to)!.x);
      const boxes = [...L.nodes.values()];
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const p = boxes[i], q = boxes[j];
        expect(p.x === q.x && Math.abs(p.y - q.y) < L.nodeH, `${a.id}: ${p.id} / ${q.id}`).toBe(false);
      }
    }
  });
});
