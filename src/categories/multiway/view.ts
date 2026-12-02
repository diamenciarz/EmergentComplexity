import { field, h, numberInput, select } from '../../ui/dom';
import { Player } from '../../ui/player';
import { href, replaceQuery } from '../../router';
import { termLink } from '../../learn/markup';
import { Guide } from '../../learn/guide';
import { plot } from '../conv/plot';
import { machineFrame } from '../machines/frame';
import { chunked, mountSpaceGallery } from '../machines/gallery';
import { classifyMultiway, formatMWRules, MergeMode, MW_LABEL, MWBehaviour, MWGraph, parseMWRules, rulesFromNumber, runMultiway, SINGLE } from './model';

interface MWParams { rules: string; init: string; gens: number; merge: MergeMode; labels: boolean }

export const MW_PRESETS: { label: string; note: string; p: Partial<MWParams> }[] = [
  { label: 'A → AB, B → A', note: 'Every A can grow and every B can turn back into A: the number of states grows like the Fibonacci numbers', p: { rules: 'A -> AB, B -> A', init: 'A', gens: 7 } },
  { label: 'A → BBB, BB → A', note: 'A system used in the Wolfram Physics Project to explain multiway graphs: branches split and merge again', p: { rules: 'A -> BBB, BB -> A', init: 'A', gens: 8 } },
  { label: 'AB → BA', note: 'Sorting by swapping neighbours: every path leads to the same sorted string, so the graph closes up', p: { rules: 'AB -> BA', init: 'ABABAB', gens: 10 } },
  { label: 'A → AA, B → A', note: 'Two new states every generation: the strings grow by one A at a time', p: { rules: 'A -> AA, B -> A', init: 'AB', gens: 6 } },
  { label: 'AB → BAB, BA → A', note: 'Exactly two new states every generation', p: { rules: 'AB -> BAB, BA -> A', init: 'ABA', gens: 8 } },
];

const GUIDE: Guide = {
  intro: 'A [[multiway-system]] applies string rewriting rules in **every** possible way at once. Each box is a state (a string, drawn as cells: A white, B dark, C orange). Arrows go from a string to every string one rule application away. Each row is a generation: the states first reached after that many steps. Where different paths reach the same string, the branches merge.',
  tries: [
    { label: 'A → BBB, BB → A: branching and merging', href: '#/multiway?r=' + encodeURIComponent('A -> BBB, BB -> A') + '&w=A&g=8' },
    { label: 'Sorting AB → BA: all paths lead to one result', href: '#/multiway?r=' + encodeURIComponent('AB -> BA') + '&w=ABABAB&g=10' },
    { label: 'Same, without merging across generations', href: '#/multiway?r=' + encodeURIComponent('AB -> BA') + '&w=ABAB&g=6&merge=generation' },
    { label: 'Every one-rule system on A and B', href: '#/multiway/gallery?count=1' },
  ],
  learn: [{ label: 'Multiway systems', topic: 'multiway' }],
};

function readParams(q: URLSearchParams): MWParams {
  const num = (key: string, d: number) => (q.has(key) && Number.isFinite(Number(q.get(key))) ? Number(q.get(key)) : d);
  const def = MW_PRESETS[1].p;
  return {
    rules: q.get('r') ?? def.rules!,
    init: (q.get('w') ?? def.init!).toUpperCase().replace(/[^ABC]/g, '') || 'A',
    gens: Math.max(1, Math.min(30, num('g', def.gens!))),
    merge: q.get('merge') === 'generation' ? 'generation' : 'all',
    labels: q.get('labels') !== '0',
  };
}

function toQuery(p: MWParams): URLSearchParams {
  const q = new URLSearchParams({ r: p.rules, w: p.init, g: String(p.gens) });
  if (p.merge === 'generation') q.set('merge', 'generation');
  if (!p.labels) q.set('labels', '0');
  return q;
}

const CELL = ['#f7f4ec', '#1d2333', '#e0803a'];

/** Node positions: one row per generation, ordered by the average position of each node's parents. */
function layout(g: MWGraph): { x: Float64Array; y: Int32Array } {
  const x = new Float64Array(g.nodes.length), y = new Int32Array(g.nodes.length);
  const parents: number[][] = g.nodes.map(() => []);
  for (const e of g.edges) if (g.nodes[e.from].gen < g.nodes[e.to].gen) parents[e.to].push(e.from);
  g.gens.forEach((ids, gen) => {
    const key = (id: number) => (parents[id].length ? parents[id].reduce((s, p) => s + x[p], 0) / parents[id].length : 0.5);
    const order = [...ids].sort((a, b) => key(a) - key(b) || g.nodes[a].s.localeCompare(g.nodes[b].s));
    order.forEach((id, i) => { x[id] = (i + 0.5) / order.length; y[id] = gen; });
  });
  return { x, y };
}

/**
 * Draws the graph into a canvas `width` CSS pixels wide, up to generation
 * `upTo`. Strings are drawn as rows of cells when there is room, as dots
 * otherwise.
 */
export function paintMultiway(canvas: HTMLCanvasElement, g: MWGraph, upTo = g.gens.length - 1, o: { width?: number; labels?: boolean; rowGap?: number; backEdges?: boolean } = {}): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = o.width ?? 900;
  const rows = Math.min(upTo, g.gens.length - 1) + 1;
  const widest = Math.max(1, ...g.gens.slice(0, rows).map((l) => l.length));
  const maxLen = Math.max(1, ...g.nodes.filter((n) => n.gen < rows).map((n) => n.s.length));
  const slot = W / widest;
  const cell = Math.max(0, Math.min(12, Math.floor((slot - 6) / Math.max(1, maxLen))));
  const showCells = (o.labels ?? true) && cell >= 2;
  const gap = o.rowGap ?? Math.max(28, showCells ? cell + 34 : 28);
  const H = rows * gap + 10;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  canvas.style.aspectRatio = `${W} / ${H}`;
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const dark = document.documentElement.dataset.theme === 'dark' || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
  const { x, y } = layout(g);
  const px = (id: number) => x[id] * W;
  const py = (id: number) => 18 + y[id] * gap;
  ctx.lineWidth = 1;
  for (const e of g.edges) {
    if (y[e.from] >= rows || y[e.to] >= rows) continue;
    const back = y[e.to] <= y[e.from];
    if (back && o.backEdges === false) continue;
    ctx.strokeStyle = back ? (dark ? 'rgba(240,140,70,0.45)' : 'rgba(200,95,30,0.45)') : (dark ? 'rgba(220,225,235,0.35)' : 'rgba(29,35,51,0.35)');
    ctx.lineWidth = Math.min(3, e.count * 0.8 + 0.4);
    ctx.beginPath();
    const x0 = px(e.from), y0 = py(e.from), x1 = px(e.to), y1 = py(e.to);
    ctx.moveTo(x0, y0);
    if (back) ctx.bezierCurveTo(x0 + gap * 0.8, y0 - gap * 0.2, x1 + gap * 0.8, y1 + gap * 0.2, x1, y1);
    else ctx.lineTo(x1, y1);
    ctx.stroke();
  }
  for (const n of g.nodes) {
    if (n.gen >= rows) continue;
    const cx = px(n.id), cy = py(n.id);
    if (showCells) {
      const w = Math.max(1, n.s.length) * cell;
      ctx.fillStyle = dark ? '#2a3142' : '#ffffff';
      ctx.fillRect(cx - w / 2 - 2, cy - cell / 2 - 2, w + 4, cell + 4);
      ctx.strokeStyle = dark ? '#5b6478' : '#b8b2a5';
      ctx.lineWidth = 1;
      ctx.strokeRect(cx - w / 2 - 2, cy - cell / 2 - 2, w + 4, cell + 4);
      for (let i = 0; i < n.s.length; i++) {
        ctx.fillStyle = CELL['ABC'.indexOf(n.s[i])];
        ctx.fillRect(cx - w / 2 + i * cell, cy - cell / 2, cell - (cell > 4 ? 1 : 0), cell);
      }
    } else {
      ctx.fillStyle = n.gen === 0 ? '#e0803a' : dark ? '#dfe3ec' : '#1d2333';
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(1.5, Math.min(4, slot / 3)), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

export function mountMultiwayExplorer(root: HTMLElement, q: URLSearchParams): () => void {
  const p = readParams(q);
  const canvas = h('canvas', { class: 'mw-canvas' });
  let graph: MWGraph;
  const width = () => Math.max(320, Math.min(1400, (frame?.el?.querySelector('.mc-wrap') as HTMLElement | null)?.clientWidth ?? 900) - 4);
  const player = new Player((t) => { if (graph) paintMultiway(canvas, graph, t, { width: width(), labels: p.labels }); }, 'generation');
  const ruleBox = h('div', { class: 'tg-rule' });
  const error = h('div', { class: 'error' });
  const below = h('div', { class: 'tg-plot' });

  const go = (animate = false) => {
    error.textContent = '';
    let rules;
    try { rules = parseMWRules(p.rules); } catch (e) { error.textContent = (e as Error).message; return; }
    const t0 = performance.now();
    graph = runMultiway(rules, p.init, p.gens, p.merge);
    const ms = performance.now() - t0;
    const b = classifyMultiway(graph);
    frame.title.textContent = `Multiway system ${formatMWRules(rules)}`;
    frame.badge.textContent = MW_LABEL[b];
    frame.badge.className = `tag behaviour mc-${b}`;
    frame.badge.href = '#/learn/multiway';
    frame.perf.textContent = `${graph.nodes.length.toLocaleString()} states, ${graph.edges.length.toLocaleString()} edges in ${graph.complete} generations${graph.truncated ? ' (stopped at the state limit)' : ''}${graph.terminal ? ` · ${graph.terminal} dead ends` : ''} · CPU ${ms.toFixed(1)} ms`;
    ruleBox.replaceChildren(...rules.map((r) => h('code', {}, `${r.lhs} → ${r.rhs || '∅'}`)), h('span', { class: 'muted' }, ` from ${p.init}`));
    const counts = graph.gens.map((l) => l.length);
    const maxC = Math.max(2, ...counts);
    below.replaceChildren(h('div', { class: 'tryit-title' }, `New states per generation: ${counts.join(', ')}`),
      plot((x) => counts[Math.round(x)] ?? NaN, { x0: 0, x1: Math.max(1, counts.length - 1), y0: 0, y1: maxC, xLabel: 'generation', yLabel: 'states', integers: true, width: 560, height: 140 }));
    replaceQuery('multiway', toQuery(p));
    player.setTotal(graph.gens.length - 1, animate ? 0 : graph.gens.length - 1);
    if (animate) player.play(true);
  };

  const rulesInput = h('textarea', { rows: 2, value: p.rules, spellcheck: false });
  rulesInput.addEventListener('change', () => { p.rules = rulesInput.value; go(); });
  const initInput = h('input', { type: 'text', value: p.init, spellcheck: false });
  initInput.addEventListener('change', () => { p.init = initInput.value.toUpperCase().replace(/[^ABC]/g, '') || 'A'; initInput.value = p.init; go(); });

  const sections = [
    h('section', {},
      h('h3', {}, termLink('multiway-system', 'Rules')),
      field('Rules', rulesInput, 'e.g. A -> BBB, BB -> A (letters A, B, C; an empty right side deletes)'),
      error,
      h('small', { class: 'hint' }, 'Presets:'),
      h('div', { class: 'chips' }, MW_PRESETS.map((x) => h('a', { class: 'chip', title: x.note, href: href('multiway', toQuery({ ...p, ...x.p } as MWParams)) }, x.label)))),
    h('section', {},
      h('h3', {}, termLink('initial-condition', 'Start')),
      field('Initial string', initInput)),
    h('section', {},
      h('h3', {}, 'Evolution'),
      field('Generations', numberInput(p.gens, 1, 30, (v) => { p.gens = v; go(); }), 'Stops at 1,500 states'),
      field(termLink('state-merging', 'Identical states'), select<MergeMode>(p.merge, [['all', 'Merged everywhere (states graph)'], ['generation', 'Merged within a generation only']], (v) => { p.merge = v; go(); })),
      h('label', { class: 'check' }, (() => { const c = h('input', { type: 'checkbox', checked: p.labels }); c.addEventListener('change', () => { p.labels = c.checked; player.set(player.current); replaceQuery('multiway', toQuery(p)); }); return c; })(), 'Draw strings as cells')),
  ];

  let frame!: ReturnType<typeof machineFrame>;
  frame = machineFrame({
    category: 'multiway', crumbs: ['Rewriting systems', 'Strings and sequences', 'Multiway systems'], guide: GUIDE, sections,
    galleryHref: href('multiway/gallery', { count: 1 }), player, canvas, ruleBox, below,
    bookmark: () => ({ title: `Multiway ${p.rules} from ${p.init}`, query: toQuery(p).toString() }),
  });
  root.append(frame.el);
  const ro = new ResizeObserver(() => { if (graph) player.set(player.current); });
  ro.observe(frame.el.querySelector('.mc-wrap')!);
  go(q.get('play') === '1');
  return () => { ro.disconnect(); frame.destroy(); };
}

const CLASSES: { key: MWBehaviour; label: string }[] = (['finite', 'slow', 'exponential'] as MWBehaviour[]).map((key) => ({ key, label: MW_LABEL[key] }));

export function mountMultiwayGallery(root: HTMLElement, q: URLSearchParams): () => void {
  const count = q.get('count') === '2' ? 2 : 1;
  const init = (q.get('w') ?? 'ABA').toUpperCase().replace(/[^AB]/g, '') || 'A';
  const total = SINGLE ** count;
  const gens = 6;
  const graphOf = (n: number, g = gens, cap = 300) => runMultiway(rulesFromNumber(n, count), init, g, 'all', cap, 40);
  const countSel = select(String(count), [['1', `One rule (${SINGLE})`], ['2', `Two rules (${(SINGLE ** 2).toLocaleString()})`]], (v) => { location.hash = href('multiway/gallery', { count: v, w: init }); });
  const initInput = h('input', { type: 'text', value: init, spellcheck: false, class: 'num-wide' });
  initInput.addEventListener('change', () => { location.hash = href('multiway/gallery', { count, w: initInput.value.toUpperCase().replace(/[^AB]/g, '') || 'A' }); });
  return mountSpaceGallery(root, {
    path: 'multiway/gallery',
    base: { count: String(count), w: init },
    title: 'Multiway systems',
    total,
    toolbar: [h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Rules'), countSel), h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Start'), initInput)],
    intro: h('p', { class: 'muted' }, `Every system of ${count === 1 ? 'one rule' : 'two rules'} with a left side of 1–2 letters and a right side of 0–3 letters over A and B, run for ${gens} generations from ${init}. `, h('a', { href: '#/learn/multiway' }, 'About multiway systems')),
    paint: (c, n) => paintMultiway(c, graphOf(n), gens, { width: 180, labels: false, rowGap: 18, backEdges: false }),
    label: (n) => formatMWRules(rulesFromNumber(n, count)).replace(/ -> /g, '→'),
    aspect: 1,
    classes: CLASSES,
    boring: ['finite'],
    classify: (n) => classifyMultiway(graphOf(n, 8)),
    scan: async (out, progress, cancelled) => {
      await chunked(total, (n) => { out[n] = CLASSES.findIndex((c) => c.key === classifyMultiway(graphOf(n, 8))); }, progress, cancelled);
    },
    scanKey: `mw-${count}-${init}`,
    open: (n) => href('multiway', { r: formatMWRules(rulesFromNumber(n, count)), w: init, g: 7 }),
  }, q);
}
