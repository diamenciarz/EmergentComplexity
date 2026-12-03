/** Small SVG line plots for activation, growth and kernel curves. */

const SVG = 'http://www.w3.org/2000/svg';

export interface PlotOptions {
  width?: number;
  height?: number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  xLabel?: string;
  yLabel?: string;
  /** Shaded band on the x axis, e.g. the range of sums the kernel can produce. */
  band?: [number, number];
  bandLabel?: string;
  /** Vertical marker lines with labels. */
  marks?: { x: number; label: string }[];
  colour?: string;
  /** Plot isolated points instead of a line (for functions only defined on integers). */
  integers?: boolean;
  /** Extra curves drawn over the main one (dashed ones read as references). */
  lines?: { fn: (x: number) => number; colour: string; dash?: boolean }[];
  /** Labelled dots, e.g. individual codes on a rate–error plot. */
  points?: { x: number; y: number; colour?: string; label?: string; r?: number }[];
  /** Skip the main curve (when everything is in `lines` or `points`). */
  noMain?: boolean;
}

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, text?: string): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (text !== undefined) e.textContent = text;
  return e;
}

export function plot(fn: (x: number) => number, o: PlotOptions): SVGSVGElement {
  const W = o.width ?? 280, H = o.height ?? 140;
  const yTicks = [o.y0, (o.y0 + o.y1) / 2, o.y1];
  // the left margin grows with the widest y label; x labels get spaced by their own width
  const L = Math.max(30, Math.max(...yTicks.map((y) => labelWidth(fmtTick(y)))) + 8), R = 8, T = 8, B = o.xLabel ? 26 : 22;
  const sx = (x: number) => L + ((x - o.x0) / (o.x1 - o.x0)) * (W - L - R);
  const sy = (y: number) => T + (1 - (y - o.y0) / (o.y1 - o.y0)) * (H - T - B);
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'cv-plot', role: 'img' });
  if (o.band) {
    const a = Math.max(o.x0, o.band[0]), b = Math.min(o.x1, o.band[1]);
    if (b > a) {
      const r = el('rect', { x: sx(a), y: T, width: sx(b) - sx(a), height: H - T - B, class: 'band' });
      if (o.bandLabel) r.append(el('title', {}, o.bandLabel));
      svg.append(r);
    }
  }
  // axes and grid
  for (const y of yTicks) {
    svg.append(el('line', { x1: L, x2: W - R, y1: sy(y), y2: sy(y), class: 'grid' }));
    svg.append(el('text', { x: L - 4, y: sy(y) + 3.5, 'text-anchor': 'end', class: 'tick' }, fmtTick(y)));
  }
  if (o.y0 < 0 && o.y1 > 0) svg.append(el('line', { x1: L, x2: W - R, y1: sy(0), y2: sy(0), class: 'zero' }));
  if (o.x0 < 0 && o.x1 > 0) svg.append(el('line', { x1: sx(0), x2: sx(0), y1: T, y2: H - B, class: 'zero' }));
  for (const x of axisTicks(o.x0, o.x1, W - L - R)) {
    // a label that would stick out past the right edge is right-aligned instead
    const t = fmtTick(x), past = sx(x) + labelWidth(t) / 2 > W - 1;
    svg.append(el('text', { x: past ? W - 1 : sx(x), y: H - B + 13, 'text-anchor': past ? 'end' : 'middle', class: 'tick' }, t));
  }
  if (o.xLabel) svg.append(el('text', { x: W - R, y: H - 1, 'text-anchor': 'end', class: 'axis' }, o.xLabel));
  for (const m of o.marks ?? []) {
    if (m.x < o.x0 || m.x > o.x1) continue;
    svg.append(el('line', { x1: sx(m.x), x2: sx(m.x), y1: T, y2: H - B, class: 'mark' }));
    svg.append(el('text', { x: sx(m.x) + 3, y: T + 10, class: 'axis' }, m.label));
  }
  const clampY = (y: number) => Math.max(o.y0 - (o.y1 - o.y0) * 0.05, Math.min(o.y1 + (o.y1 - o.y0) * 0.05, y));
  const curve = (f: (x: number) => number, colour: string, dash = false) => {
    let d = '';
    let pen = false;
    const N = 240;
    for (let i = 0; i <= N; i++) {
      const x = o.x0 + ((o.x1 - o.x0) * i) / N;
      const y = f(x);
      if (!Number.isFinite(y)) { pen = false; continue; }
      d += `${pen ? 'L' : 'M'}${sx(x).toFixed(1)},${sy(clampY(y)).toFixed(1)}`;
      pen = true;
    }
    svg.append(el('path', { d, fill: 'none', stroke: colour, 'stroke-width': 2, ...(dash ? { 'stroke-dasharray': '5 4' } : {}) }));
  };
  if (o.noMain) { /* only extra lines and points */ }
  else if (o.integers) {
    for (let x = Math.ceil(o.x0); x <= o.x1; x++) {
      const y = fn(x);
      if (Number.isFinite(y)) svg.append(el('circle', { cx: sx(x), cy: sy(clampY(y)), r: 2.6, fill: o.colour ?? 'var(--accent)' }));
    }
  } else curve(fn, o.colour ?? 'var(--accent)');
  for (const l of o.lines ?? []) curve(l.fn, l.colour, l.dash);
  for (const p of o.points ?? []) {
    if (p.x < o.x0 || p.x > o.x1 || !Number.isFinite(p.y)) continue;
    const c = el('circle', { cx: sx(p.x), cy: sy(clampY(p.y)), r: p.r ?? 3, fill: p.colour ?? 'var(--accent)' });
    if (p.label) {
      c.append(el('title', {}, p.label));
      const right = sx(p.x) + 5 + labelWidth(p.label) < W - R;
      svg.append(el('text', { x: right ? sx(p.x) + 5 : sx(p.x) - 5, y: sy(clampY(p.y)) - 4, 'text-anchor': right ? 'start' : 'end', class: 'axis' }, p.label));
    }
    svg.append(c);
  }
  if (o.yLabel) svg.append(el('text', { x: L + 4, y: T + 10, class: 'axis' }, o.yLabel));
  return svg;
}

/** Approximate width of a tick label in the plot's units (10px tick font). */
export function labelWidth(text: string): number {
  return text.length * 6.2;
}

/**
 * Round tick values from a to b, at most `max` of them: steps of 1, 2, 2.5 or
 * 5 times a power of ten.
 */
export function niceTicks(a: number, b: number, max = 6): number[] {
  const span = b - a;
  if (!(span > 0) || !Number.isFinite(span)) return [a];
  const raw = span / Math.max(1, max - 1);
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw * (1 - 1e-9)) ?? 10 * p;
  const out: number[] = [];
  const digits = Math.max(0, -Math.floor(Math.log10(step)) + 2);
  for (let x = Math.ceil(a / step - 1e-9) * step; x <= b + step * 1e-9; x += step) out.push(Number(x.toFixed(digits)));
  return out;
}

/**
 * Ticks for an axis `length` units long whose labels never overlap: the
 * longer the labels, the fewer the ticks (at least a label's width plus a
 * gap between neighbours).
 */
export function axisTicks(a: number, b: number, length: number): number[] {
  for (let max = 12; max > 2; max--) {
    const ticks = niceTicks(a, b, max);
    const widest = Math.max(...ticks.map((t) => labelWidth(fmtTick(t))));
    const spacing = ticks.length > 1 ? length / ((b - a) / (ticks[1] - ticks[0])) : length;
    if (spacing >= widest + 12) return ticks;
  }
  return niceTicks(a, b, 2);
}

export const fmtTick = (v: number) => (Math.abs(v) >= 10 || Number.isInteger(v) ? String(Math.round(v)) : String(Number(v.toFixed(2)))).replace('-', '−');
