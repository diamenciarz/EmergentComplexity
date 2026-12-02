import { describe, expect, it } from 'vitest';
import { CATEGORIES, TREE, leaves, trail } from '../src/categories/registry';

describe('category tree', () => {
  it('places every category exactly once', () => {
    const ids = TREE.flatMap(leaves);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(CATEGORIES.map((c) => c.id).sort());
  });
  it('gives breadcrumbs', () => {
    expect(trail('eca')!.map((g) => g.name)).toEqual(['Cellular automata', 'One-dimensional']);
  });
});
