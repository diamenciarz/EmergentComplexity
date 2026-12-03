import { CURRICULUM } from './data';

/*
 * Layered left-to-right layout of one area's dependency graph. Topics from
 * other areas that it depends on are drawn as "ghost" nodes, one column before
 * their first user. Rows are ordered by a few barycentre sweeps so edges cross
 * less.
 */

export interface Box { id: string; x: number; y: number; col: number; ghost: boolean }
export interface Edge { from: string; to: string; ghost: boolean }
export interface Layout { nodes: Map<string, Box>; edges: Edge[]; width: number; height: number; nodeW: number; nodeH: number }

const W = 210, H = 50, COL_GAP = 70, ROW_GAP = 14;

export function layoutArea(area: string): Layout {
  const inside = CURRICULUM.filter((t) => t.area === area);
  const inIds = new Set(inside.map((t) => t.id));
  const byId = new Map(CURRICULUM.map((t) => [t.id, t]));
  const ghosts = [...new Set(inside.flatMap((t) => t.deps.filter((d) => !inIds.has(d))))];
  
  // columns: longest path over in-area prerequisites
  const col = new Map<string, number>();
  const colOf = (id: string): number => {
    const c = col.get(id);
    if (c !== undefined) return c;
    const t = byId.get(id)!;
    const local = t.deps.filter((d) => inIds.has(d));
    const v = local.length ? 1 + Math.max(...local.map(colOf)) : t.deps.length ? 1 : 0;
    col.set(id, v);
    return v;
  };
  inside.forEach((t) => colOf(t.id));
  for (const g of ghosts) {
    const users = inside.filter((t) => t.deps.includes(g)).map((t) => col.get(t.id)!);
    col.set(g, Math.max(0, Math.min(...users) - 1));
  }

  // drop empty columns (order is kept, so every edge still points right)
  const used = [...new Set(col.values())].sort((a, b) => a - b);
  for (const [id, c] of col) col.set(id, used.indexOf(c));

  const edges: Edge[] = inside.flatMap((t) => t.deps.map((d) => ({ from: d, to: t.id, ghost: !inIds.has(d) })));
  const preds = new Map<string, string[]>(), succs = new Map<string, string[]>();
  for (const e of edges) {
    (preds.get(e.to) ?? preds.set(e.to, []).get(e.to)!).push(e.from);
    (succs.get(e.from) ?? succs.set(e.from, []).get(e.from)!).push(e.to);
  }

  const nCols = Math.max(...col.values()) + 1;
  const columns: string[][] = Array.from({ length: nCols }, () => []);
  // ghosts first in their column, then topics in data order
  for (const g of ghosts) columns[col.get(g)!].push(g);
  for (const t of inside) columns[col.get(t.id)!].push(t.id);

  const pos = new Map<string, number>();
  const place = (c: string[]) => c.forEach((id, i) => pos.set(id, i - (c.length - 1) / 2));
  columns.forEach(place);
  const mean = (ids: string[] | undefined) => {
    const v = (ids ?? []).map((x) => pos.get(x)!).filter((x) => x !== undefined);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : undefined;
  };
  for (let it = 0; it < 8; it++) {
    const order = it % 2 === 0 ? columns.map((_, i) => i) : columns.map((_, i) => nCols - 1 - i);
    for (const ci of order) {
      const c = columns[ci];
      const key = new Map(c.map((id) => [id, mean(it % 2 === 0 ? preds.get(id) : succs.get(id)) ?? pos.get(id)!]));
      c.sort((a, b) => key.get(a)! - key.get(b)!);
      place(c);
    }
  }

  const tallest = Math.max(...columns.map((c) => c.length));
  const nodes = new Map<string, Box>();
  columns.forEach((c, ci) => c.forEach((id, i) => {
    const offset = (tallest - c.length) / 2;
    nodes.set(id, { id, col: ci, x: 20 + ci * (W + COL_GAP), y: 20 + (i + offset) * (H + ROW_GAP), ghost: !inIds.has(id) });
  }));
  return { nodes, edges, width: 40 + nCols * W + (nCols - 1) * COL_GAP, height: 40 + tallest * H + (tallest - 1) * ROW_GAP, nodeW: W, nodeH: H };
}
