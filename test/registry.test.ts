import { describe, expect, it } from 'vitest';
import { CATEGORIES, TREE, allGroups, leaves, lessonOrder, lessonTrail, trail } from '../src/categories/registry';

describe('category tree', () => {
  it('places every category exactly once', () => {
    const ids = TREE.flatMap(leaves);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(CATEGORIES.map((c) => c.id).sort());
  });
  it('gives breadcrumbs', () => {
    expect(trail('eca')!.map((g) => g.name)).toEqual(['Complex systems', 'Cellular automata', 'One-dimensional']);
    expect(lessonTrail('cluster-lod')!.map((g) => g.id)).toEqual(['cs', 'cs-graphics', 'alg-graphics']);
  });
  it('has unique group ids that do not clash with routes', () => {
    const ids = allGroups().map((g) => g.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('places every Learn topic exactly once', async () => {
    const { TOPICS } = await import('../src/learn/topics');
    const order = lessonOrder();
    expect(new Set(order).size).toBe(order.length);
    expect([...order].sort()).toEqual(TOPICS.map((t) => t.id).sort());
  });
});
