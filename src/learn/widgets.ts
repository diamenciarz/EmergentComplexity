import { h } from '../ui/dom';
import { href } from '../router';
import { buildInit, evolve, InitKind } from '../categories/ca1d/engine';
import { CAConfig, PALETTES, paintCA, specOf } from '../categories/ca1d/view';
import { BEHAVIOUR_LABEL, classify } from '../categories/ca1d/classify';
import { ECA, TCA3 } from '../categories/registry';
import { ForceLayout } from '../categories/hypergraph/layout';
import { drawHypergraph, fitView } from '../categories/hypergraph/draw';
import { Edge, evolveHypergraph, formatEdges, parseRules, parseState, signature, step } from '../categories/hypergraph/model';
import { estimateDimension } from '../categories/hypergraph/dimension';
import { md } from './markup';
import { setExpander } from '../ui/expand';

function rgb(c: [number, number, number]): string { return `rgb(${c.join(',')})`; }

interface StripOptions { init?: InitKind; steps?: number; width?: number; seed?: number; caption?: string }

/** A small spacetime picture of one rule with a caption and a link to open it. */
export function caFigure(cfg: CAConfig, code: number, o: StripOptions = {}): HTMLElement {
  const steps = o.steps ?? 40;
  const kind = o.init ?? 'single';
  const boundary = kind === 'random' ? 'wrap' : 'infinite';
  const init = buildInit({ kind, pattern: '1', density: 0.5, seed: o.seed ?? 3, width: kind === 'random' ? (o.width ?? 2 * steps + 1) : 0 }, cfg.k, cfg.r, steps, boundary);
  const c = h('canvas', { class: 'fig-canvas' });
  paintCA(c, evolve(specOf(cfg, code), init, steps, boundary), cfg.k);
  const q: Record<string, string | number> = { code, init: kind, t: Math.max(150, steps) };
  if (kind === 'random') q.seed = o.seed ?? 3;
  return h('figure', { class: 'fig' }, c, h('figcaption', {}, h('a', { href: href(cfg.id, q) }, `${cfg.totalistic ? 'Code' : 'Rule'} ${code}`), o.caption ? h('span', {}, ' · ', ...md(o.caption)) : ''));
}

export function figureRow(...figs: HTMLElement[]): HTMLElement {
  return h('div', { class: 'fig-row' }, figs);
}

/** Click the eight outputs to build an elementary rule and watch its number and picture change. */
export function ecaBuilder(start = 30): HTMLElement {
  let rule = start;
  const cases = h('div', { class: 'builder-cases' });
  const bits = h('div', { class: 'builder-bits' });
  const num = h('div', { class: 'builder-num' });
  const fig = h('div', {});
  const pal = PALETTES[2];
  const render = () => {
    cases.replaceChildren(...Array.from({ length: 8 }, (_, j) => {
      const idx = 7 - j;
      const out = (rule >> idx) & 1;
      const top = [(idx >> 2) & 1, (idx >> 1) & 1, idx & 1];
      return h('button', { class: 'builder-case', title: `Neighbourhood ${top.join('')}: click to flip the output`, onclick: () => { rule ^= 1 << idx; render(); } },
        h('div', { class: 'ri-top' }, top.map((v) => h('i', { style: { background: rgb(pal[v]) } }))),
        h('div', { class: 'ri-out' }, h('i', { style: { background: rgb(pal[out]) } })),
        h('small', {}, `2${sup(idx)}`));
    }));
    bits.replaceChildren(...Array.from({ length: 8 }, (_, j) => {
      const idx = 7 - j;
      const on = (rule >> idx) & 1;
      return h('span', { class: on ? 'bit on' : 'bit' }, on ? String(1 << idx) : '·');
    }));
    const terms = Array.from({ length: 8 }, (_, j) => 7 - j).filter((i) => (rule >> i) & 1).map((i) => String(1 << i));
    num.replaceChildren(h('span', { class: 'muted' }, `${rule.toString(2).padStart(8, '0')}₂ = ${terms.length ? terms.join(' + ') : '0'} = `), h('strong', {}, `rule ${rule}`));
    fig.replaceChildren(caFigure(ECA, rule, { steps: 48, caption: 'from a single black cell' }));
  };
  render();
  return h('div', { class: 'widget' }, h('div', { class: 'widget-title' }, 'Rule builder: click the bottom squares'), cases, bits, num, fig);
}

function sup(n: number): string { return String(n).replace(/\d/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(d)]); }

/** Cycle the seven digits of a three-colour totalistic code. */
export function tcaBuilder(start = 1599): HTMLElement {
  let code = start;
  const row = h('div', { class: 'builder-cases' });
  const num = h('div', { class: 'builder-num' });
  const fig = h('div', {});
  const pal = PALETTES[3];
  const digit = (s: number) => Math.floor(code / 3 ** s) % 3;
  const render = () => {
    row.replaceChildren(...Array.from({ length: 7 }, (_, j) => {
      const s = 6 - j;
      return h('button', { class: 'builder-case', title: `Neighbourhood sum ${s}: click to change the new colour`, onclick: () => { code += (((digit(s) + 1) % 3) - digit(s)) * 3 ** s; render(); } },
        h('span', { class: 'ri-sum' }, `sum ${s}`),
        h('div', { class: 'ri-out' }, h('i', { style: { background: rgb(pal[digit(s)]) } })),
        h('small', {}, `×3${sup(s)}`));
    }));
    const digits = Array.from({ length: 7 }, (_, j) => digit(6 - j)).join('');
    num.replaceChildren(h('span', { class: 'muted' }, `digits ${digits} in base 3 = `), h('strong', {}, `code ${code}`));
    fig.replaceChildren(caFigure(TCA3, code, { steps: 60, caption: 'from a single cell of colour 1' }));
  };
  render();
  return h('div', { class: 'widget' }, h('div', { class: 'widget-title' }, 'Totalistic builder: click a colour to cycle it'), row, num, fig);
}

/** Example rules for each behaviour class, run from random rows, with the app's automatic verdict. */
export function classTable(): HTMLElement {
  const groups: [string, string, number[]][] = [
    ['Class 1', 'Everything dies out to one colour, whatever the start.', [32, 160]],
    ['Class 2', 'Settles into stripes or stable blocks that just repeat.', [108, 4]],
    ['Class 3', 'Stays random-looking forever, with triangles of all sizes.', [30, 45]],
    ['Class 4', 'Localized structures move and collide on a regular background.', [110, 54]],
  ];
  return h('div', { class: 'class-table' }, groups.map(([title, text, rules]) =>
    h('div', { class: 'class-col' },
      h('h4', {}, title), h('p', { class: 'muted' }, text),
      ...rules.map((r) => caFigure(ECA, r, { init: 'random', steps: 70, width: 120, caption: `auto: ${BEHAVIOUR_LABEL[classify(specOf(ECA, r))].split(' (')[0].toLowerCase()}` })))));
}

/** The first bits of rule 30's centre column: try to spot a pattern. */
export function centreColumn(): HTMLElement {
  const steps = 160;
  const init = buildInit({ kind: 'single', pattern: '1', density: 0.5, seed: 1, width: 0 }, 2, 1, steps, 'infinite');
  const ev = evolve(specOf(ECA, 30), init, steps, 'infinite');
  const mid = (ev.width - 1) / 2;
  const bits = Array.from({ length: steps + 1 }, (_, t) => ev.cells[t * ev.width + mid]);
  const ones = bits.filter(Boolean).length;
  return h('div', { class: 'widget' },
    h('div', { class: 'widget-title' }, 'Rule 30, centre column: the first 161 cells, top to bottom'),
    h('div', { class: 'bitstream' }, bits.map((b) => h('span', { class: b ? 'bit on' : 'bit' }, String(b)))),
    h('p', { class: 'muted' }, `${ones} ones and ${bits.length - ones} zeros. No pattern has ever been found in this sequence, even though it comes from an 8-case rule and one black cell.`));
}

function drawSmall(canvas: HTMLCanvasElement, edges: Edge[], w = 170, hgt = 130, given?: ForceLayout): void {
  const layout = given ?? new ForceLayout();
  if (!given) { layout.sync(edges); layout.tick(400); }
  // Expanding redraws the same layout at full size.
  setExpander(canvas, (ew, eh) => { const c = h('canvas', {}); drawSmall(c, edges, ew, eh, layout); return c; });
  const dpr = window.devicePixelRatio || 1;
  canvas.width = w * dpr; canvas.height = hgt * dpr;
  canvas.style.width = `${w}px`; canvas.style.height = `${hgt}px`;
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const dark = document.documentElement.dataset.theme === 'dark' || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
  drawHypergraph(ctx, layout, edges, fitView(layout, w, hgt, 16), { arrows: true, vertices: true, dark });
}

/** Walks through a few generations of a hypergraph rule, marking what each one removed and added. */
export function rewriteSteps(ruleSrc: string, initSrc: string, gens = 3): HTMLElement {
  const rules = parseRules(ruleSrc);
  let edges = parseState(initSrc);
  let nextId = 0;
  for (const e of edges) for (const v of e) nextId = Math.max(nextId, v + 1);
  const cols: HTMLElement[] = [];
  const show = (title: string, list: Edge[], removed: Set<Edge>, added: Set<Edge>, note: string) => {
    const c = h('canvas', {});
    drawSmall(c, list);
    cols.push(h('div', { class: 'step-col' }, h('h4', {}, title), c,
      h('div', { class: 'edge-list' }, list.map((e) => h('code', { class: added.has(e) ? 'added' : removed.has(e) ? 'removed' : '' }, `{${e.join(',')}}`))),
      h('small', { class: 'muted' }, note)));
  };
  show('Start', edges, new Set(), new Set(), 'the initial state');
  for (let g = 1; g <= gens; g++) {
    const res = step(edges, rules, nextId);
    const before = new Set(edges);
    const after = new Set(res.edges);
    const removed = new Set(edges.filter((e) => !after.has(e)));
    const added = new Set(res.edges.filter((e) => !before.has(e)));
    // Show the previous state's consumed edges struck through on the previous column
    const prev = cols[cols.length - 1];
    prev.querySelectorAll('.edge-list code').forEach((el, i) => { if (removed.has(edges[i])) el.classList.add('removed'); });
    edges = res.edges;
    nextId = res.nextId;
    show(`Generation ${g}`, edges, new Set(), added, `${res.events} event${res.events === 1 ? '' : 's'}`);
  }
  return h('div', { class: 'widget' },
    h('div', { class: 'widget-title' }, md(`Step by step: \`${ruleSrc}\``)),
    h('div', { class: 'steps' }, cols),
    h('p', { class: 'muted' }, md('Struck-through edges were matched and removed; highlighted edges were just created. New vertex numbers are [[fresh-vertex|fresh vertices]].')),
    h('a', { class: 'btn', href: href('hypergraph', { rule: ruleSrc, init: initSrc, t: 8 }) }, 'Open in the explorer'));
}

/** Type a rule and get its signature explained. */
export function signatureLab(start = '{{x,y},{x,z}} -> {{x,z},{x,w},{y,w},{z,w}}'): HTMLElement {
  const input = h('input', { type: 'text', value: start, spellcheck: false, class: 'wide' });
  const out = h('div', { class: 'sig-out' });
  const render = () => {
    try {
      const [r] = parseRules(input.value);
      const describe = (side: string[][]) => {
        const counts = new Map<number, number>();
        for (const e of side) counts.set(e.length, (counts.get(e.length) ?? 0) + 1);
        return [...counts.entries()].sort((a, b) => b[0] - a[0]).map(([a, n]) => `${n} edge${n > 1 ? 's' : ''} of arity ${a}`).join(' and ');
      };
      const lhsVars = new Set(r.lhs.flat());
      const fresh = [...new Set(r.rhs.flat())].filter((v) => !lhsVars.has(v));
      const lost = [...lhsVars].filter((v) => !r.rhs.flat().includes(v));
      out.replaceChildren(
        h('div', { class: 'sig-big' }, signature(r)),
        h('ul', {},
          h('li', {}, `Reads ${describe(r.lhs)}.`),
          h('li', {}, `Writes ${describe(r.rhs)}, so each event changes the edge count by ${r.rhs.length - r.lhs.length >= 0 ? '+' : ''}${r.rhs.length - r.lhs.length}.`),
          h('li', {}, fresh.length ? `Creates ${fresh.length} fresh vertex${fresh.length > 1 ? 'es' : ''} per event (${fresh.join(', ')}).` : 'Creates no new vertices, so it can only rewire existing ones.'),
          lost.length ? h('li', {}, `Drops ${lost.join(', ')} from the rewritten edges (it may survive in other edges).`) : '',
          h('li', {}, md(`Starting state that always matches: \`${formatEdges(r.lhs.map((e) => e.map(() => 0)))}\``))),
        h('a', { class: 'btn', href: href('hypergraph', { rule: input.value.trim(), init: formatEdges(r.lhs.map((e) => e.map(() => 0))), t: 10 }) }, 'Run it'),
        h('p', { class: 'muted' }, md('Not sure what arity means, or how one edge can hold three vertices? See [Arity, with pictures](#/learn/arity).')));
    } catch (e) {
      out.replaceChildren(h('div', { class: 'error' }, (e as Error).message));
    }
  };
  input.addEventListener('input', render);
  render();
  return h('div', { class: 'widget' }, h('div', { class: 'widget-title' }, 'Signature lab: edit the rule'), input, out);
}

/** Log–log plot of ball volume against radius for a few graphs, with fitted slopes. */
export function growthPlot(): HTMLElement {
  const ring: Edge[] = Array.from({ length: 600 }, (_, i) => [i, (i + 1) % 600]);
  const n = 45;
  const grid: Edge[] = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (x + 1 < n) grid.push([y * n + x, y * n + x + 1]);
    if (y + 1 < n) grid.push([y * n + x, (y + 1) * n + x]);
  }
  const m = 14;
  const cube: Edge[] = [];
  const id = (x: number, y: number, z: number) => (z * m + y) * m + x;
  for (let z = 0; z < m; z++) for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) {
    if (x + 1 < m) cube.push([id(x, y, z), id(x + 1, y, z)]);
    if (y + 1 < m) cube.push([id(x, y, z), id(x, y + 1, z)]);
    if (z + 1 < m) cube.push([id(x, y, z), id(x, y, z + 1)]);
  }
  const rule = evolveHypergraph(parseState('{{0,0},{0,0}}'), parseRules('{{x,y},{x,z}} -> {{x,z},{x,w},{y,w},{z,w}}'), { steps: 12, maxEdges: 6000 });
  const series = [
    { name: 'ring', edges: ring, color: '#2563eb' },
    { name: 'square grid', edges: grid, color: '#16a34a' },
    { name: 'cubic lattice', edges: cube, color: '#9333ea' },
    { name: 'branching-growth rule, gen. 12', edges: rule.generations[rule.generations.length - 1].edges, color: '#ea580c' },
  ].map((s) => ({ ...s, est: estimateDimension(s.edges) }));

  const W = 520, H = 300, P = 44;
  const maxR = 24, maxV = 4000;
  const X = (r: number) => P + (Math.log(r) / Math.log(maxR)) * (W - P - 10);
  const Y = (v: number) => H - P - (Math.log(v) / Math.log(maxV)) * (H - P - 10);
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'plot');
  const el = (tag: string, attrs: Record<string, string | number>, text?: string) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    if (text) e.textContent = text;
    svg.append(e);
    return e;
  };
  for (const r of [1, 2, 4, 8, 16]) { el('line', { x1: X(r), x2: X(r), y1: 10, y2: H - P, class: 'grid' }); el('text', { x: X(r), y: H - P + 16, 'text-anchor': 'middle', class: 'tick' }, String(r)); }
  for (const v of [1, 10, 100, 1000]) { el('line', { x1: P, x2: W - 10, y1: Y(v), y2: Y(v), class: 'grid' }); el('text', { x: P - 6, y: Y(v) + 4, 'text-anchor': 'end', class: 'tick' }, String(v)); }
  el('text', { x: (W + P) / 2, y: H - 6, 'text-anchor': 'middle', class: 'axis' }, 'radius r (graph steps, log scale)');
  el('text', { x: 12, y: (H - P) / 2, 'text-anchor': 'middle', class: 'axis', transform: `rotate(-90 12 ${(H - P) / 2})` }, 'ball size V(r)');
  for (const s of series) {
    if (!s.est) continue;
    const pts = s.est.volumes.map((v, r) => [r, v] as const).filter(([r, v]) => r >= 1 && r <= maxR && v <= maxV);
    el('polyline', { points: pts.map(([r, v]) => `${X(r)},${Y(v)}`).join(' '), fill: 'none', stroke: s.color, 'stroke-width': 2 });
    for (const [r, v] of pts) el('circle', { cx: X(r), cy: Y(v), r: 2.5, fill: s.color });
  }
  const legend = h('div', { class: 'legend' }, series.map((s) => h('span', {}, h('i', { style: { background: s.color } }), `${s.name}: d ≈ ${s.est ? s.est.dimension.toFixed(2) : '?'}`)));
  return h('div', { class: 'widget' }, h('div', { class: 'widget-title' }, 'Ball growth on a log–log plot: the slope is the dimension'), svg as unknown as HTMLElement, legend,
    h('p', { class: 'muted' }, 'Curves bend over at large r because the graphs are finite: the ball runs out of vertices. The estimate uses only the part before that happens, which is also why a finite grid reads a little under 2.'));
}
