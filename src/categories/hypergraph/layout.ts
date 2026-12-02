import type { Edge } from './model';

/**
 * Incremental force-directed layout (Fruchterman–Reingold style with a
 * Barnes–Hut quadtree for repulsion). Vertices keep their positions across
 * generations, so replaying an evolution looks continuous.
 */
export class ForceLayout {
  ids: number[] = [];
  xs = new Float64Array(0);
  ys = new Float64Array(0);
  private index = new Map<number, number>();
  private springs = new Int32Array(0);
  temperature = 1;

  sync(edges: Edge[]): void {
    const old = new Map<number, [number, number]>();
    this.ids.forEach((id, i) => old.set(id, [this.xs[i], this.ys[i]]));

    const ids: number[] = [];
    const index = new Map<number, number>();
    for (const e of edges) for (const v of e) if (!index.has(v)) { index.set(v, ids.length); ids.push(v); }
    const xs = new Float64Array(ids.length);
    const ys = new Float64Array(ids.length);
    const placed = new Uint8Array(ids.length);
    ids.forEach((id, i) => {
      const p = old.get(id);
      if (p) { xs[i] = p[0]; ys[i] = p[1]; placed[i] = 1; }
    });

    const pairs: number[] = [];
    for (const e of edges) {
      for (let j = 0; j + 1 < e.length; j++) {
        const a = index.get(e[j])!, b = index.get(e[j + 1])!;
        if (a !== b) pairs.push(a, b);
      }
    }

    // Place new vertices near already-placed neighbours (a few sweeps handle chains).
    let anyPlaced = placed.some((p) => p === 1);
    for (let sweep = 0; sweep < 8; sweep++) {
      let changed = false;
      for (let p = 0; p < pairs.length; p += 2) {
        for (const [a, b] of [[pairs[p], pairs[p + 1]], [pairs[p + 1], pairs[p]]]) {
          if (!placed[a] && placed[b]) {
            const ang = Math.random() * Math.PI * 2;
            xs[a] = xs[b] + Math.cos(ang) * 0.5;
            ys[a] = ys[b] + Math.sin(ang) * 0.5;
            placed[a] = 2;
            changed = true;
          }
        }
      }
      for (let i = 0; i < placed.length; i++) if (placed[i] === 2) placed[i] = 1;
      if (!changed) break;
      anyPlaced = true;
    }
    const spread = Math.sqrt(ids.length) + 1;
    for (let i = 0; i < ids.length; i++) {
      if (!placed[i]) {
        xs[i] = (Math.random() - 0.5) * (anyPlaced ? 1 : spread);
        ys[i] = (Math.random() - 0.5) * (anyPlaced ? 1 : spread);
      }
    }

    this.ids = ids;
    this.index = index;
    this.xs = xs;
    this.ys = ys;
    this.springs = Int32Array.from(pairs);
    this.temperature = Math.max(this.temperature, 0.5);
  }

  position(id: number): [number, number] | undefined {
    const i = this.index.get(id);
    return i === undefined ? undefined : [this.xs[i], this.ys[i]];
  }

  /** Runs `iterations` relaxation steps; returns true while still moving noticeably. */
  tick(iterations = 1): boolean {
    const n = this.ids.length;
    if (n === 0) return false;
    const dx = new Float64Array(n);
    const dy = new Float64Array(n);
    for (let it = 0; it < iterations; it++) {
      dx.fill(0);
      dy.fill(0);
      const tree = buildTree(this.xs, this.ys);
      for (let i = 0; i < n; i++) repulse(tree, this.xs[i], this.ys[i], i, dx, dy, this.xs, this.ys);
      const s = this.springs;
      for (let p = 0; p < s.length; p += 2) {
        const a = s[p], b = s[p + 1];
        const ex = this.xs[b] - this.xs[a], ey = this.ys[b] - this.ys[a];
        const d = Math.hypot(ex, ey) || 1e-6;
        const f = d * d * 0.5; // Fruchterman–Reingold attraction
        const fx = (ex / d) * f, fy = (ey / d) * f;
        dx[a] += fx; dy[a] += fy; dx[b] -= fx; dy[b] -= fy;
      }
      // Weak gravity keeps disconnected pieces together.
      let cx = 0, cy = 0;
      for (let i = 0; i < n; i++) { cx += this.xs[i]; cy += this.ys[i]; }
      cx /= n; cy /= n;
      // Max displacement scales with the drawing's size so big graphs can still untangle.
      const step = this.temperature * Math.max(1, Math.sqrt(n) / 3);
      for (let i = 0; i < n; i++) {
        dx[i] += (cx - this.xs[i]) * 0.002;
        dy[i] += (cy - this.ys[i]) * 0.002;
        const d = Math.hypot(dx[i], dy[i]);
        if (d > 0) {
          const m = Math.min(d, step) / d;
          this.xs[i] += dx[i] * m;
          this.ys[i] += dy[i] * m;
        }
      }
      this.temperature = Math.max(0.01, this.temperature * (n > 500 ? 0.993 : 0.985));
    }
    return this.temperature > 0.02;
  }

  bounds(): { minX: number; minY: number; maxX: number; maxY: number } {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < this.ids.length; i++) {
      minX = Math.min(minX, this.xs[i]); maxX = Math.max(maxX, this.xs[i]);
      minY = Math.min(minY, this.ys[i]); maxY = Math.max(maxY, this.ys[i]);
    }
    if (!Number.isFinite(minX)) return { minX: -1, minY: -1, maxX: 1, maxY: 1 };
    return { minX, minY, maxX, maxY };
  }
}

// ------------------------------------------------------------ Barnes–Hut

interface QNode {
  x0: number; y0: number; size: number;
  mass: number; cx: number; cy: number;
  point: number; // index of a single point, -1 if internal/empty
  kids: (QNode | null)[] | null;
}

function buildTree(xs: Float64Array, ys: Float64Array): QNode {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < xs.length; i++) {
    minX = Math.min(minX, xs[i]); maxX = Math.max(maxX, xs[i]);
    minY = Math.min(minY, ys[i]); maxY = Math.max(maxY, ys[i]);
  }
  const size = Math.max(maxX - minX, maxY - minY) + 1e-3;
  const root: QNode = { x0: minX, y0: minY, size, mass: 0, cx: 0, cy: 0, point: -1, kids: null };
  for (let i = 0; i < xs.length; i++) insert(root, i, xs, ys, 0);
  return root;
}

function insert(node: QNode, i: number, xs: Float64Array, ys: Float64Array, depth: number): void {
  const x = xs[i], y = ys[i];
  node.cx = (node.cx * node.mass + x) / (node.mass + 1);
  node.cy = (node.cy * node.mass + y) / (node.mass + 1);
  node.mass++;
  if (node.mass === 1) { node.point = i; return; }
  if (depth > 40) return; // coincident points: just accumulate mass
  if (!node.kids) {
    node.kids = [null, null, null, null];
    const p = node.point;
    node.point = -1;
    if (p >= 0) placeChild(node, p, xs, ys, depth);
  }
  placeChild(node, i, xs, ys, depth);
}

function placeChild(node: QNode, i: number, xs: Float64Array, ys: Float64Array, depth: number): void {
  const half = node.size / 2;
  const qx = xs[i] >= node.x0 + half ? 1 : 0;
  const qy = ys[i] >= node.y0 + half ? 1 : 0;
  const k = qy * 2 + qx;
  let child = node.kids![k];
  if (!child) {
    child = { x0: node.x0 + qx * half, y0: node.y0 + qy * half, size: half, mass: 0, cx: 0, cy: 0, point: -1, kids: null };
    node.kids![k] = child;
  }
  insert(child, i, xs, ys, depth + 1);
}

const THETA = 0.9;
const REPULSION = 1.0;

function repulse(node: QNode, x: number, y: number, self: number, dx: Float64Array, dy: Float64Array, xs: Float64Array, ys: Float64Array): void {
  if (node.mass === 0) return;
  if (node.point === self && node.mass === 1) return;
  const ex = x - node.cx, ey = y - node.cy;
  const d2 = ex * ex + ey * ey;
  if (!node.kids || (node.size * node.size) / (d2 + 1e-9) < THETA * THETA) {
    if (d2 < 1e-12) {
      // coincident: random nudge
      dx[self] += (Math.random() - 0.5) * 0.1;
      dy[self] += (Math.random() - 0.5) * 0.1;
      return;
    }
    const mass = node.point === self ? node.mass - 1 : node.mass;
    const f = (REPULSION * mass) / d2;
    dx[self] += ex * f;
    dy[self] += ey * f;
    return;
  }
  for (const k of node.kids) if (k) repulse(k, x, y, self, dx, dy, xs, ys);
}
