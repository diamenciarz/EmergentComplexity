import { h } from '../ui/dom';
import { Edge } from '../categories/hypergraph/model';
import { md } from './markup';

/**
 * Pictures for the "What is arity?" page: one small SVG renderer that can draw
 * the same list of hyperedges in three ways (as the explorer does, as blobs, and
 * as hubs with numbered spokes), plus the widgets built from it.
 */

export type EdgeStyle = 'app' | 'blob' | 'hub';
type Pt = [number, number];

const SVG = 'http://www.w3.org/2000/svg';
function s(tag: string, attrs: Record<string, string | number> = {}, ...children: (SVGElement | string)[]): SVGElement {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  for (const c of children) el.append(c);
  return el;
}

/** Edge colours: distinct hues so every edge can be told apart in every style. */
const HUES = [24, 210, 140, 285, 350, 50, 180];
export const edgeColour = (i: number, a = 1): string => `hsla(${HUES[i % HUES.length]},70%,48%,${a})`;


/** Vertices on a circle, sorted by name; a single vertex sits in the middle. */
export function circleLayout(edges: Edge[], w: number, hgt: number): Map<number, Pt> {
  const ids = [...new Set(edges.flat())].sort((a, b) => a - b);
  const pos = new Map<number, Pt>();
  const cx = w / 2, cy = hgt / 2, r = Math.min(w, hgt) / 2 - 34;
  ids.forEach((v, i) => {
    if (ids.length === 1) { pos.set(v, [cx, cy]); return; }
    // Two vertices sit left-to-right; more go clockwise from the top.
    const a = ids.length === 2 ? Math.PI * (1 + i) : -Math.PI / 2 + (2 * Math.PI * i) / ids.length;
    pos.set(v, [cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  });
  return pos;
}

interface DrawOpts { w?: number; h?: number; pos?: Map<number, Pt>; colour?: boolean; labels?: boolean }

/** Draws a list of hyperedges as a standalone SVG. */
export function drawEdges(edges: Edge[], style: EdgeStyle, o: DrawOpts = {}): SVGElement {
  const w = o.w ?? 220, hgt = o.h ?? 170;
  const pos = o.pos ?? circleLayout(edges, w, hgt);
  const colour = o.colour ?? true;
  const P = (v: number): Pt => pos.get(v) ?? [w / 2, hgt / 2];
  const centre: Pt = [w / 2, hgt / 2];
  const ink = (i: number, a = 1) => (colour ? edgeColour(i, a) : `rgba(127,127,127,${a})`);
  const svg = s('svg', { viewBox: `0 0 ${w} ${hgt}`, class: 'arity-svg', role: 'img' });
  const defs = s('defs');
  svg.append(defs);
  const back = s('g'), mid = s('g'), front = s('g');
  svg.append(back, mid, front);

  // Away-from-centre direction for a vertex, used to place loops, rings and hubs.
  const outward = (p: Pt): Pt => {
    const dx = p[0] - centre[0], dy = p[1] - centre[1], d = Math.hypot(dx, dy);
    return d < 1 ? [0, -1] : [dx / d, dy / d];
  };
  const marker = (i: number) => {
    const id = `ah-${Math.random().toString(36).slice(2, 8)}-${i}`;
    defs.append(s('marker', { id, viewBox: '0 0 10 10', refX: 10, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' },
      s('path', { d: 'M0,0 L10,5 L0,10 z', fill: ink(i) })));
    return `url(#${id})`;
  };
  const VR = 6; // vertex radius
  const unaryCount = new Map<number, number>();
  const loopCount = new Map<number, number>();
  const hubSlots = new Map<string, number>();
  const singleHubs = new Map<number, number>();
  const blobLabels = new Map<number, number>();

  edges.forEach((e, i) => {
    const distinct = [...new Set(e)];
    if (style === 'app') {
      if (e.length >= 3) back.append(s('polygon', { points: e.map((v) => P(v).join(',')).join(' '), fill: ink(i, 0.16) }));
      if (e.length === 1) {
        const k = unaryCount.get(e[0]) ?? 0; unaryCount.set(e[0], k + 1);
        const [x, y] = P(e[0]);
        mid.append(s('circle', { cx: x, cy: y, r: VR + 6 + 5 * k, fill: 'none', stroke: ink(i), 'stroke-width': 2 }));
        return;
      }
      const m = marker(i);
      for (let j = 0; j + 1 < e.length; j++) {
        const a = P(e[j]), b = P(e[j + 1]);
        if (e[j] === e[j + 1]) {
          const k = loopCount.get(e[j]) ?? 0; loopCount.set(e[j], k + 1);
          const [ux, uy] = outward(a);
          const rr = 9 + 4 * k;
          mid.append(s('circle', { cx: a[0] + ux * (VR + rr), cy: a[1] + uy * (VR + rr), r: rr, fill: 'none', stroke: ink(i), 'stroke-width': 2 }));
          continue;
        }
        const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const ux = (b[0] - a[0]) / d, uy = (b[1] - a[1]) / d;
        mid.append(s('line', { x1: a[0] + ux * VR, y1: a[1] + uy * VR, x2: b[0] - ux * (VR + 2), y2: b[1] - uy * (VR + 2), stroke: ink(i), 'stroke-width': 2, 'marker-end': m }));
      }
    } else if (style === 'blob') {
      const pts = distinct.map(P);
      const k = i % 3;
      const width = 30 + 8 * k;
      if (pts.length === 1) back.append(s('circle', { cx: pts[0][0], cy: pts[0][1], r: width / 2 + 2, fill: ink(i, 0.18), stroke: ink(i, 0.55), 'stroke-width': 1.5 }));
      else {
        const path = pts.map((p, j) => `${j ? 'L' : 'M'}${p[0]},${p[1]}`).join(' ') + (pts.length > 2 ? ' Z' : '');
        back.append(s('path', { d: path, fill: pts.length > 2 ? ink(i, 0.18) : 'none', stroke: ink(i, 0.18), 'stroke-width': width, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
      }
      // Slot numbers next to each vertex, towards the blob's middle.
      const c: Pt = [pts.reduce((t, p) => t + p[0], 0) / pts.length, pts.reduce((t, p) => t + p[1], 0) / pts.length];
      for (const v of distinct) {
        const p = P(v);
        const slots = e.map((x, j) => (x === v ? j + 1 : 0)).filter(Boolean).join('·');
        let dx = c[0] - p[0], dy = c[1] - p[1];
        const d = Math.hypot(dx, dy);
        let extra = 0;
        if (d < 1) { const n = blobLabels.get(v) ?? 0; blobLabels.set(v, n + 1); [dx, dy] = [0, 1]; extra = 12 * n; } else { dx /= d; dy /= d; }
        front.append(s('text', { x: p[0] + dx * (15 + extra), y: p[1] + dy * (15 + extra) + 4, class: 'arity-slot', fill: ink(i), 'text-anchor': 'middle' }, slots));
      }
    } else {
      // Hub: a small square for the edge itself, with one numbered spoke per slot.
      const pts = distinct.map(P);
      let hub: Pt = [pts.reduce((t, p) => t + p[0], 0) / pts.length, pts.reduce((t, p) => t + p[1], 0) / pts.length];
      if (pts.length === 1) {
        // Fan hubs of edges that sit on a single vertex around it, away from the centre.
        const [ux, uy] = outward(pts[0]);
        const n = singleHubs.get(e[0]) ?? 0; singleHubs.set(e[0], n + 1);
        const a = Math.atan2(uy, ux) + (n % 2 ? 1 : -1) * Math.ceil(n / 2) * 0.9;
        hub = [pts[0][0] + Math.cos(a) * 58, pts[0][1] + Math.sin(a) * 58];
      }
      const key = `${Math.round(hub[0] / 6)},${Math.round(hub[1] / 6)}`;
      const k = hubSlots.get(key) ?? 0; hubSlots.set(key, k + 1);
      if (k && pts.length > 1) {
        const [ux, uy] = pts.length === 1 ? outward(pts[0]) : [0, 1];
        const sign = k % 2 ? 1 : -1;
        const amt = 20 * Math.ceil(k / 2) * sign;
        hub = pts.length === 1 ? [hub[0] - uy * amt, hub[1] + ux * amt] : [hub[0] + amt, hub[1] + amt * 0.4];
      }
      hub = [Math.min(w - 12, Math.max(12, hub[0])), Math.min(hgt - 12, Math.max(12, hub[1]))];
      const used = new Map<number, number>();
      e.forEach((v, j) => {
        const p = P(v);
        const n = used.get(v) ?? 0; used.set(v, n + 1);
        // Repeated vertices get curved spokes so both stay visible.
        const mx = (hub[0] + p[0]) / 2, my = (hub[1] + p[1]) / 2;
        const dx = p[0] - hub[0], dy = p[1] - hub[1], d = Math.hypot(dx, dy) || 1;
        const bend = n === 0 ? 0 : (n % 2 ? 1 : -1) * 24 * Math.ceil(n / 2);
        const qx = mx - (dy / d) * bend, qy = my + (dx / d) * bend;
        mid.append(s('path', { d: `M${hub[0]},${hub[1]} Q${qx},${qy} ${p[0]},${p[1]}`, fill: 'none', stroke: ink(i), 'stroke-width': 2 }));
        const lx = 0.25 * hub[0] + 0.5 * qx + 0.25 * p[0], ly = 0.25 * hub[1] + 0.5 * qy + 0.25 * p[1];
        front.append(s('circle', { cx: lx, cy: ly, r: 7, class: 'arity-badge', stroke: ink(i) }));
        front.append(s('text', { x: lx, y: ly + 3.5, class: 'arity-slot', fill: ink(i), 'text-anchor': 'middle' }, String(j + 1)));
      });
      front.append(s('rect', { x: hub[0] - 6, y: hub[1] - 6, width: 12, height: 12, rx: 2, fill: ink(i), class: 'arity-hub' }));
    }
  });

  for (const [v, p] of pos) {
    front.append(s('circle', { cx: p[0], cy: p[1], r: VR, class: 'arity-vertex' }));
    if (o.labels ?? true) {
      const [ux, uy] = outward(p);
      const off = pos.size === 1 ? [0, 0] : [ux * 16, uy * 16];
      if (pos.size === 1) front.append(s('text', { x: p[0] - 16, y: p[1] + 4, class: 'arity-label', 'text-anchor': 'middle' }, String(v)));
      else front.append(s('text', { x: p[0] + off[0], y: p[1] + off[1] + 4, class: 'arity-label', 'text-anchor': 'middle' }, String(v)));
    }
  }
  return svg;
}

const STYLE_NAME: Record<EdgeStyle, string> = { app: 'As the explorer draws it', blob: 'As a blob', hub: 'As a hub with numbered spokes' };

function panel(edges: Edge[], style: EdgeStyle, caption: string, o: DrawOpts = {}): HTMLElement {
  return h('figure', { class: 'arity-fig' }, drawEdges(edges, style, o) as unknown as HTMLElement, h('figcaption', {}, ...md(caption)));
}

/** One ternary edge drawn three ways, next to two separate binary edges for contrast. */
export function ternaryFigure(): HTMLElement {
  const one: Edge[] = [[1, 2, 3]];
  const two: Edge[] = [[1, 2], [2, 3]];
  return h('div', { class: 'widget' },
    h('div', { class: 'widget-title' }, md('One edge `{1,2,3}`, three ways to draw it')),
    h('div', { class: 'arity-row' },
      panel(one, 'app', '**Explorer:** arrows 1→2→3 show the order; the shaded triangle says they are *one* edge.'),
      panel(one, 'blob', '**Blob:** one region holding all three. Small numbers give each vertex’s slot.'),
      panel(one, 'hub', '**Hub:** the square *is* the edge; spoke *n* goes to the vertex in slot *n*.'),
      panel(two, 'app', '**Not the same:** `{1,2},{2,3}` is two separate edges. No shading, two colours.')));
}

/** Arity 1 to 4, each in the explorer's style and as a hub. */
export function arityLadder(): HTMLElement {
  const rows: [Edge, string][] = [
    [[1], '**Arity 1** `{1}`: a mark on vertex 1'],
    [[1, 2], '**Arity 2** `{1,2}`: an ordinary arrow'],
    [[1, 2, 3], '**Arity 3** `{1,2,3}`'],
    [[1, 2, 3, 4], '**Arity 4** `{1,2,3,4}`'],
  ];
  return h('div', { class: 'widget' },
    h('div', { class: 'widget-title' }, 'The arity ladder: top row as the explorer draws it, bottom row as hubs'),
    h('div', { class: 'arity-ladder' }, rows.map(([e, cap]) => h('div', { class: 'arity-rung' },
      drawEdges([e], 'app', { w: 150, h: 130, colour: true }) as unknown as HTMLElement,
      drawEdges([e], 'hub', { w: 150, h: 130 }) as unknown as HTMLElement,
      h('div', { class: 'arity-cap' }, ...md(cap))))),
    h('p', { class: 'muted' }, md('In the hub drawing every edge looks alike: a square with one spoke per slot. Arity is simply the number of spokes, and arity 1 is a square with a single spoke, which is clearly something *attached* to the vertex rather than the vertex itself.')));
}

/** A vertex alone, the same vertex with one mark, with two marks, and with a self-loop. */
export function unaryFigure(): HTMLElement {
  const o = (): DrawOpts => ({ w: 150, h: 130, pos: new Map<number, Pt>([[1, [75, 70]]]) });
  const cases: [Edge[], string][] = [
    [[], 'Vertex 1 with no edges. (A state is a list of edges, so a bare vertex like this can’t actually occur.)'],
    [[[1]], '`{1}`: one unary edge. Vertex 1 now carries a mark.'],
    [[[1], [1]], '`{1},{1}`: two marks. Each one can be matched and removed separately.'],
    [[[1, 1]], '`{1,1}`: a binary self-loop. Different arity, different thing.'],
  ];
  return h('div', { class: 'widget' },
    h('div', { class: 'widget-title' }, 'A vertex vs. a unary edge on it'),
    h('div', { class: 'arity-row' }, cases.map(([e, cap]) => panel(e, 'app', cap, o()))));
}

interface Preset { label: string; src: string }
const PRESETS: Preset[] = [
  { label: 'One ternary edge', src: '{{1,2,3}}' },
  { label: 'Two binary edges', src: '{{1,2},{2,3}}' },
  { label: 'Order matters', src: '{{1,2,3},{3,2,1}}' },
  { label: 'Marks (unary)', src: '{{1},{1},{2},{1,2}}' },
  { label: 'Self-loops', src: '{{1,1},{1,1,2}}' },
  { label: 'Explorer’s start state', src: '{{0,0,0},{0,0,0}}' },
  { label: 'Mixed', src: '{{1,2,3},{3,4},{4},{4,5,5,1}}' },
];

/** Parses `{{1,2,3},{3,4}}` keeping the vertex names as typed (the model renumbers them). */
export function parseEdgeList(src: string): Edge[] {
  const body = src.trim().replace(/^\{/, '').replace(/\}$/, '');
  const edges: Edge[] = [];
  const rest = body.replace(/\{([^{}]*)\}/g, (_, inner: string) => {
    const vs = inner.split(',').map((x) => x.trim());
    if (vs.some((x) => !/^\d+$/.test(x))) throw new Error(`Vertices must be whole numbers: {${inner}}`);
    edges.push(vs.map(Number));
    return '';
  });
  if (rest.replace(/[\s,]/g, '')) throw new Error('Write edges like {{1,2,3},{3,4},{4}}');
  return edges;
}

/** Explains one edge in words. */
export function describeEdge(e: Edge): string {
  const n = e.length;
  const name = n === 1 ? 'unary' : n === 2 ? 'binary' : n === 3 ? 'ternary' : `${n}-ary`;
  const distinct = [...new Set(e)];
  const head = `\`{${e.join(',')}}\`: arity ${n} (${name}).`;
  if (n === 1) return `${head} A mark or tag on vertex ${e[0]}. The vertex exists because of this edge, but the edge is a separate thing a rule can match, delete or create.`;
  if (distinct.length === 1) return `${head} Every slot holds vertex ${e[0]}, so it is a [[self-loop]] that collapses onto one point.`;
  const repeats = distinct.filter((v) => e.filter((x) => x === v).length > 1);
  const order = e.map((v, j) => `${v} in slot ${j + 1}`).join(', ');
  return `${head} Relates ${distinct.length} vertices in order: ${order}.${repeats.length ? ` Vertex ${repeats.join(' and ')} fills more than one slot.` : ''}`;
}

/** Type any edges and see them drawn every way, with an explanation of each. */
export function edgeLab(start = '{{1,2,3},{3,4},{4}}'): HTMLElement {
  const input = h('input', { type: 'text', value: start, spellcheck: false, class: 'wide' });
  const out = h('div', { class: 'arity-row' });
  const words = h('ul', { class: 'arity-words' });
  const render = () => {
    try {
      const edges = parseEdgeList(input.value);
      if (!edges.length) throw new Error('Type at least one edge, e.g. {{1,2,3}}');
      if (edges.length > 12) throw new Error('Keep it to 12 edges or fewer here.');
      out.replaceChildren(...(['app', 'blob', 'hub'] as EdgeStyle[]).map((st) => panel(edges, st, STYLE_NAME[st], { w: 240, h: 190 })));
      words.replaceChildren(...edges.map((e, i) => h('li', {}, h('i', { class: 'arity-key', style: `background:${edgeColour(i)}` }), ...md(describeEdge(e)))));
    } catch (err) {
      out.replaceChildren(h('div', { class: 'error' }, (err as Error).message));
      words.replaceChildren();
    }
  };
  input.addEventListener('input', render);
  const presets = h('div', { class: 'chips' }, PRESETS.map((p) => h('button', { class: 'chip', type: 'button', onclick: () => { input.value = p.src; render(); } }, p.label)));
  render();
  return h('div', { class: 'widget' },
    h('div', { class: 'widget-title' }, 'Edge lab: type a list of edges'),
    presets, input, out, words);
}
