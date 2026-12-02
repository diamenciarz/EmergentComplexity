import type { Edge } from './model';
import type { ForceLayout } from './layout';

export interface View {
  scale: number;
  ox: number;
  oy: number;
}

export interface DrawOptions {
  arrows: boolean;
  vertices: boolean;
  dark: boolean;
}

export function fitView(layout: ForceLayout, w: number, h: number, pad = 24): View {
  const b = layout.bounds();
  const bw = Math.max(b.maxX - b.minX, 1e-3), bh = Math.max(b.maxY - b.minY, 1e-3);
  const scale = Math.min((w - 2 * pad) / bw, (h - 2 * pad) / bh, 60);
  return { scale, ox: w / 2 - ((b.minX + b.maxX) / 2) * scale, oy: h / 2 - ((b.minY + b.maxY) / 2) * scale };
}

const HUES = [210, 20, 150, 280, 50, 330];

export function drawHypergraph(ctx: CanvasRenderingContext2D, layout: ForceLayout, edges: Edge[], view: View, opts: DrawOptions): void {
  const { width, height } = ctx.canvas;
  ctx.clearRect(0, 0, width, height);
  const P = (id: number): [number, number] => {
    const p = layout.position(id) ?? [0, 0];
    return [p[0] * view.scale + view.ox, p[1] * view.scale + view.oy];
  };
  const n = layout.ids.length;
  const r = Math.max(1.2, Math.min(4, view.scale * 0.12));
  const lw = Math.max(0.6, Math.min(2, view.scale * 0.05));
  const ink = opts.dark ? 'rgba(220,228,240,0.75)' : 'rgba(30,40,60,0.75)';

  // Filled polygons for hyperedges of arity >= 3.
  for (const e of edges) {
    if (e.length < 3) continue;
    const hue = HUES[(e.length - 3) % HUES.length];
    ctx.beginPath();
    e.forEach((v, j) => { const [x, y] = P(v); j ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.closePath();
    ctx.fillStyle = `hsla(${hue},70%,55%,0.10)`;
    ctx.fill();
  }

  ctx.lineWidth = lw;
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  for (const e of edges) {
    if (e.length === 1) {
      const [x, y] = P(e[0]);
      ctx.beginPath();
      ctx.arc(x, y, r * 2.2, 0, Math.PI * 2);
      ctx.stroke();
      continue;
    }
    for (let j = 0; j + 1 < e.length; j++) {
      const [x1, y1] = P(e[j]);
      const [x2, y2] = P(e[j + 1]);
      if (e[j] === e[j + 1]) {
        ctx.beginPath();
        ctx.arc(x1 + r * 2, y1 - r * 2, r * 2, 0, Math.PI * 2);
        ctx.stroke();
        continue;
      }
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      if (opts.arrows) arrowHead(ctx, x1, y1, x2, y2, r + lw, Math.max(3, Math.min(8, view.scale * 0.2)));
    }
  }

  if (opts.vertices) {
    ctx.fillStyle = opts.dark ? '#ffb454' : '#c2410c';
    for (let i = 0; i < n; i++) {
      const x = layout.xs[i] * view.scale + view.ox, y = layout.ys[i] * view.scale + view.oy;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function arrowHead(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, inset: number, size: number): void {
  const d = Math.hypot(x2 - x1, y2 - y1);
  if (d < size * 2) return;
  const ux = (x2 - x1) / d, uy = (y2 - y1) / d;
  const tx = x2 - ux * inset, ty = y2 - uy * inset;
  ctx.beginPath();
  ctx.moveTo(tx, ty);
  ctx.lineTo(tx - ux * size - uy * size * 0.5, ty - uy * size + ux * size * 0.5);
  ctx.lineTo(tx - ux * size + uy * size * 0.5, ty - uy * size - ux * size * 0.5);
  ctx.closePath();
  ctx.fill();
}
