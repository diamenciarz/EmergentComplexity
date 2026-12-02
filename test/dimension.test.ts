import { describe, expect, it } from 'vitest';
import { estimateDimension } from '../src/categories/hypergraph/dimension';
import type { Edge } from '../src/categories/hypergraph/model';

function ring(n: number): Edge[] {
  return Array.from({ length: n }, (_, i) => [i, (i + 1) % n]);
}
function grid(n: number): Edge[] {
  const out: Edge[] = [];
  const id = (x: number, y: number) => y * n + x;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (x + 1 < n) out.push([id(x, y), id(x + 1, y)]);
    if (y + 1 < n) out.push([id(x, y), id(x, y + 1)]);
  }
  return out;
}
function cube(n: number): Edge[] {
  const out: Edge[] = [];
  const id = (x: number, y: number, z: number) => (z * n + y) * n + x;
  for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (x + 1 < n) out.push([id(x, y, z), id(x + 1, y, z)]);
    if (y + 1 < n) out.push([id(x, y, z), id(x, y + 1, z)]);
    if (z + 1 < n) out.push([id(x, y, z), id(x, y, z + 1)]);
  }
  return out;
}

describe('dimension estimate', () => {
  it('a ring is about 1-dimensional', () => {
    const d = estimateDimension(ring(400))!;
    expect(d.dimension).toBeGreaterThan(0.85);
    expect(d.dimension).toBeLessThan(1.15);
  });
  it('a square grid is about 2-dimensional', () => {
    const d = estimateDimension(grid(70))!;
    expect(d.dimension).toBeGreaterThan(1.6);
    expect(d.dimension).toBeLessThan(2.2);
  });
  it('a cubic grid is about 3-dimensional', () => {
    const d = estimateDimension(cube(22))!;
    expect(d.dimension).toBeGreaterThan(2.3);
    expect(d.dimension).toBeLessThan(3.2);
  });
  it('declines tiny graphs', () => {
    expect(estimateDimension(ring(5))).toBeNull();
  });
});
