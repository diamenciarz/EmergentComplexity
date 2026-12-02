import { rng } from '../../lib/rng';

/**
 * A heightfield terrain: a square grid of vertices in [0,1]² with a height z,
 * cut into triangles. Positions are (x, y, z) triples; triangles are vertex
 * index triples, counter-clockwise seen from above.
 */
export interface Terrain {
  n: number;
  pos: Float64Array;
  tris: Uint32Array;
}

export const HEIGHT = 0.22;

/** Smooth seeded height function: a few mountains and valleys plus finer ripples. */
export function heightFn(seed: number): (x: number, y: number) => number {
  const r = rng(seed * 7919 + 13);
  const bumps = Array.from({ length: 7 }, (_, i) => ({
    x: r(), y: r(), s: 0.08 + r() * 0.22, a: (i < 4 ? 1 : -0.6) * (0.4 + r() * 0.6),
  }));
  const waves = Array.from({ length: 6 }, (_, i) => {
    const f = 3 + i * 2.7 + r() * 2, th = r() * Math.PI * 2;
    return { fx: Math.cos(th) * f, fy: Math.sin(th) * f, ph: r() * Math.PI * 2, a: 0.09 / (1 + i * 0.7) };
  });
  return (x, y) => {
    let z = 0;
    for (const b of bumps) { const dx = x - b.x, dy = y - b.y; z += b.a * Math.exp(-(dx * dx + dy * dy) / (2 * b.s * b.s)); }
    for (const w of waves) z += w.a * Math.sin(w.fx * x + w.fy * y + w.ph);
    // A ridge: valleys and peaks with sharp-ish crests, so some places need detail and others don't.
    z += 0.25 * Math.abs(Math.sin(4 * x + 2 * Math.sin(3 * y)));
    // Flat sea level in one corner: free to simplify.
    return Math.max(0, z);
  };
}

export function makeTerrain(n: number, seed: number): Terrain {
  const hf = heightFn(seed);
  const pos = new Float64Array((n + 1) * (n + 1) * 3);
  let lo = Infinity, hi = -Infinity;
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const v = j * (n + 1) + i;
    const x = i / n, y = j / n, z = hf(x, y);
    pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z;
    lo = Math.min(lo, z); hi = Math.max(hi, z);
  }
  const span = hi - lo || 1;
  for (let v = 0; v < pos.length / 3; v++) pos[v * 3 + 2] = ((pos[v * 3 + 2] - lo) / span) * HEIGHT;
  const tris = new Uint32Array(n * n * 6);
  let t = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
    // Alternate the diagonal so the grid has no preferred direction.
    if ((i + j) % 2 === 0) { tris.set([a, b, d, a, d, c], t); } else { tris.set([a, b, c, b, d, c], t); }
    t += 6;
  }
  return { n, pos, tris };
}

/** Which sides of the unit square a vertex lies on, as bits (1 left, 2 right, 4 bottom, 8 top). */
export function sides(pos: Float64Array, v: number): number {
  const x = pos[v * 3], y = pos[v * 3 + 1];
  return (x === 0 ? 1 : 0) | (x === 1 ? 2 : 0) | (y === 0 ? 4 : 0) | (y === 1 ? 8 : 0);
}

export const edgeKey = (a: number, b: number) => (a < b ? a * 65536 + b : b * 65536 + a);

/** Twice the signed area of a triangle in the xy plane (positive when counter-clockwise). */
export function area2(pos: Float64Array, a: number, b: number, c: number): number {
  const ax = pos[a * 3], ay = pos[a * 3 + 1];
  return (pos[b * 3] - ax) * (pos[c * 3 + 1] - ay) - (pos[b * 3 + 1] - ay) * (pos[c * 3] - ax);
}

/** Height of the triangle's plane above point (x, y) if the point is inside the triangle, else NaN (or the plane's height anyway, with `extrapolate`). */
export function heightAt(pos: Float64Array, a: number, b: number, c: number, x: number, y: number, extrapolate = false): number {
  const ax = pos[a * 3], ay = pos[a * 3 + 1], bx = pos[b * 3], by = pos[b * 3 + 1], cx = pos[c * 3], cy = pos[c * 3 + 1];
  const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
  if (Math.abs(d) < 1e-18) return NaN;
  const l1 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d;
  const l2 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d;
  const l3 = 1 - l1 - l2;
  const e = -1e-9;
  if (!extrapolate && (l1 < e || l2 < e || l3 < e)) return NaN;
  return l1 * pos[a * 3 + 2] + l2 * pos[b * 3 + 2] + l3 * pos[c * 3 + 2];
}
