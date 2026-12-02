import { rng } from '../../lib/rng';
import type { Edge } from './model';

/**
 * Estimates the effective dimension of a hypergraph from how the number of
 * vertices within graph distance r of a point grows: if V(r) ~ r^d, then d is
 * the slope of log V against log r. Distances use the undirected graph that
 * links consecutive vertices of each hyperedge (the same links the layout draws).
 */
export interface DimensionEstimate {
  dimension: number;
  rMin: number;
  rMax: number;
  samples: number;
  /** Average ball volume for r = 0, 1, 2, ... */
  volumes: number[];
}

export function estimateDimension(edges: Edge[], maxSamples = 40, seed = 1): DimensionEstimate | null {
  const index = new Map<number, number>();
  for (const e of edges) for (const v of e) if (!index.has(v)) index.set(v, index.size);
  const n = index.size;
  if (n < 12) return null;
  const adj: number[][] = Array.from({ length: n }, () => []);
  for (const e of edges) {
    for (let j = 0; j + 1 < e.length; j++) {
      const a = index.get(e[j])!, b = index.get(e[j + 1])!;
      if (a !== b) { adj[a].push(b); adj[b].push(a); }
    }
  }

  const rand = rng(seed);
  const samples = Math.min(maxSamples, n);
  const perSample: number[][] = [];
  const dist = new Int32Array(n);
  const queue = new Int32Array(n);
  for (let s = 0; s < samples; s++) {
    const src = samples === n ? s : Math.floor(rand() * n);
    dist.fill(-1);
    dist[src] = 0;
    let head = 0, tail = 0;
    queue[tail++] = src;
    const counts: number[] = [];
    while (head < tail) {
      const u = queue[head++];
      const d = dist[u];
      counts[d] = (counts[d] ?? 0) + 1;
      for (const w of adj[u]) if (dist[w] < 0) { dist[w] = d + 1; queue[tail++] = w; }
    }
    let acc = 0;
    perSample.push(counts.map((c) => (acc += c)));
  }
  // Average cumulative ball volumes; past its eccentricity a ball stays at its component size.
  const len = Math.max(...perSample.map((v) => v.length));
  const volumes = Array.from({ length: len }, (_, r) => perSample.reduce((sum, v) => sum + v[Math.min(r, v.length - 1)], 0) / samples);

  // Fit over radii before finite-size saturation sets in.
  let rMax = 0;
  for (let r = 1; r < volumes.length; r++) if (volumes[r] <= n / 3) rMax = r;
  const rMin = rMax >= 4 ? 2 : 1;
  if (rMax - rMin < 2) return null;
  let sx = 0, sy = 0, sxx = 0, sxy = 0, k = 0;
  for (let r = rMin; r <= rMax; r++) {
    const x = Math.log(r), y = Math.log(volumes[r]);
    sx += x; sy += y; sxx += x * x; sxy += x * y; k++;
  }
  const dimension = (k * sxy - sx * sy) / (k * sxx - sx * sx);
  return { dimension, rMin, rMax, samples, volumes };
}
