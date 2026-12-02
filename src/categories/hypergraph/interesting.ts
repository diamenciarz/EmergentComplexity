import { Edge, evolveHypergraph, Rule } from './model';

export type HGBehaviour = 'stops' | 'linear' | 'scattered' | 'hub' | 'grows';

export const HG_LABEL: Record<HGBehaviour, string> = {
  stops: 'stops growing',
  linear: 'grows by a fixed few edges per step',
  scattered: 'falls apart into pieces',
  hub: 'one hub vertex',
  grows: 'grows connected',
};

/**
 * A cheap guess at whether a hypergraph rule is boring, from a short run:
 *
 * - stops:     the rule stops matching before `steps` generations (a fixed point).
 * - linear:    it gains at most 2 edges per generation, which in practice
 *              draws a plain chain, path or fan.
 * - scattered: the biggest connected piece holds under half the edges, or
 *              there are many small pieces (one per 6 edges or more): the
 *              rule mostly makes disconnected copies of one small motif.
 * - hub:       one vertex touches over half the edges, or two touch over
 *              two thirds: everything piles onto one or two stars.
 * - grows:     none of these; worth a look.
 */
export function classifyHypergraph(rules: Rule[], init: Edge[], steps = 10, maxEdges = 400): HGBehaviour {
  const res = evolveHypergraph(init, rules, { steps, maxEdges });
  if (!res.truncated && res.generations.length - 1 < steps) return 'stops';
  const gens = res.generations;
  const last = gens[gens.length - 1].edges;
  if (!res.truncated && last.length - gens[0].edges.length <= 2 * (gens.length - 1)) return 'linear';
  return shapeOf(last);
}

/** Connectedness and hub test on a final state (exported for tests). */
export function shapeOf(edges: Edge[]): HGBehaviour {
  if (edges.length < 3) return 'stops';
  const parent = new Map<number, number>();
  const find = (x: number): number => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    while (x !== r) { const nx = parent.get(x)!; parent.set(x, r); x = nx; }
    return r;
  };
  const degree = new Map<number, number>();
  for (const e of edges) {
    for (const v of new Set(e)) {
      degree.set(v, (degree.get(v) ?? 0) + 1);
      if (!parent.has(v)) parent.set(v, v);
    }
    for (let i = 1; i < e.length; i++) {
      const a = find(e[0]), b = find(e[i]);
      if (a !== b) parent.set(a, b);
    }
  }
  const perPiece = new Map<number, number>();
  for (const e of edges) { const r = find(e[0]); perPiece.set(r, (perPiece.get(r) ?? 0) + 1); }
  const biggest = Math.max(...perPiece.values());
  if (biggest * 2 < edges.length || (perPiece.size >= 4 && perPiece.size * 6 > edges.length)) return 'scattered';
  const degs = [...degree.values()].sort((a, b) => b - a);
  if (degs[0] * 2 > edges.length || (edges.length >= 12 && (degs[0] + degs[1]) * 3 > edges.length * 2)) return 'hub';
  return 'grows';
}
