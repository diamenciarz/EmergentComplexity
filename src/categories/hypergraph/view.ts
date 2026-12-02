import { addBookmark, thumbnail } from '../../bookmarks/store';
import { field, h, numberInput, select, toast, whenVisible } from '../../ui/dom';
import { Player } from '../../ui/player';
import { href, replaceQuery } from '../../router';
import { randomSeed } from '../../lib/rng';
import { interestingOnly, pagedSeeds, seedPageText } from '../../lib/interesting';
import { interestingToggle } from '../../ui/interesting';
import { classifyHypergraph, HG_LABEL } from './interesting';
import { ForceLayout } from './layout';
import { drawHypergraph, fitView, View } from './draw';
import { Edge, evolveHypergraph, formatEdges, formatRule, Generation, minimalInit, parseRules, parseState, randomRule, Rule, RuleSignature, signature } from './model';
import { PRESETS } from './presets';
import { Camera, GpuGraph } from './gpuGraph';
import { estimateDimension } from './dimension';
import { getDevice } from '../../gpu/device';
import { guideBox } from '../../learn/guide';
import { attachFocus } from '../../ui/focus';
import { setExpander } from '../../ui/expand';
import { md, termLink } from '../../learn/markup';

const MAX_EDGES = 6000;

function isDark(): boolean {
  return document.documentElement.dataset.theme === 'dark' ||
    (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
}

// ------------------------------------------------------------------ explorer

/** Resolves a CSS custom property to an RGB triple in [0, 1]. */
function cssRgb(varName: string): [number, number, number] {
  const probe = document.createElement('div');
  probe.style.color = `var(${varName})`;
  document.body.append(probe);
  const m = getComputedStyle(probe).color.match(/[\d.]+/g) ?? ['0', '0', '0'];
  probe.remove();
  return [Number(m[0]) / 255, Number(m[1]) / 255, Number(m[2]) / 255];
}

export function mountHypergraphExplorer(root: HTMLElement, q: URLSearchParams): () => void {
  const preset = PRESETS[0];
  const p = {
    rule: q.get('rule') ?? preset.rule,
    init: q.get('init') ?? preset.init,
    steps: Math.max(0, Math.min(2000, Number(q.get('t') ?? preset.steps) || 0)),
    dims: (q.get('d') === '3' ? 3 : 2) as 2 | 3,
  };
  let generations: Generation[] = [];
  let current: Edge[] = [];
  let truncated = false;
  let disposed = false;
  const opts = { arrows: true, vertices: true, dark: isDark(), spin: false };

  // Rendering backends: WebGPU (layout + drawing on the GPU, 2D or 3D) or the CPU/canvas fallback (2D).
  let gpu: GpuGraph | null = null;
  const cpuLayout = new ForceLayout();
  let cpuView: View = { scale: 20, ox: 0, oy: 0 };
  const cam: Camera = { dims: p.dims, yaw: 0.6, pitch: -0.35, scale: 20, panX: 0, panY: 0, centre: [0, 0, 0] };
  let autoFit = true;
  let background = cssRgb('--canvas-bg');

  const wrap = h('div', { class: 'canvas-wrap hg-wrap' });
  let canvas: HTMLCanvasElement = h('canvas', { class: 'hg-canvas' });
  wrap.append(canvas);
  const stats = h('div', { class: 'stats' });
  const dimBox = h('div', { class: 'dim-readout', title: 'Growth of graph-distance balls: V(r) ~ r^d' }, h('span', { class: 'dim-label' }, 'Estimated dimension'), h('strong', {}, '…'));
  const errorBox = h('div', { class: 'error', hidden: true });
  const sigLabel = h('a', { class: 'tag', href: '#/learn/signatures', title: 'Rule signature: how many edges of each arity the rule reads and writes. Click to learn more.' });
  const backendLabel = h('span', { class: 'perf' }, 'starting…');
  const busy = h('div', { class: 'busy', hidden: true }, 'Laying out…');
  wrap.append(busy);

  let dimTimer = 0;
  const updateDimension = (edges: Edge[]) => {
    window.clearTimeout(dimTimer);
    dimTimer = window.setTimeout(() => {
      const est = estimateDimension(edges);
      dimBox.replaceChildren(
        h('a', { class: 'dim-label', href: '#/learn/dimension' }, 'Estimated dimension ⓘ'),
        est ? h('strong', {}, `≈ ${est.dimension.toFixed(2)}`) : h('strong', {}, '—'),
        h('small', { class: 'muted' }, est ? `from ball growth, r = ${est.rMin}–${est.rMax}, ${est.samples} centres` : 'needs a bigger, more spread-out graph'),
      );
    }, 30);
  };

  const showFrame = (t: number) => {
    const g = generations[t];
    if (!g) return;
    current = g.edges;
    if (gpu) void gpu.sync(current); else cpuLayout.sync(current);
    updateDimension(current);
    stats.replaceChildren(
      h('span', {}, `generation ${t}`), h('span', {}, `${g.vertexCount} vertices`), h('span', {}, `${g.edges.length} edges`),
      h('span', {}, `${g.events} events`),
      truncated && t === generations.length - 1 ? h('span', { class: 'warn' }, 'stopped early (size limit)') : '',
    );
  };
  const player = new Player(showFrame, 'generation');

  const ruleInput = h('textarea', { rows: 3, spellcheck: false, value: p.rule });
  const initInput = h('textarea', { rows: 2, spellcheck: false, value: p.init });
  const query = () => new URLSearchParams({ rule: p.rule, init: p.init, t: String(p.steps), ...(p.dims === 3 ? { d: '3' } : {}) });

  let runId = 0;
  const run = async (animate = false) => {
    let rules: Rule[];
    let init: Edge[];
    try {
      rules = parseRules(ruleInput.value);
      init = parseState(initInput.value);
      errorBox.hidden = true;
    } catch (e) {
      errorBox.textContent = (e as Error).message;
      errorBox.hidden = false;
      return;
    }
    const id = ++runId;
    p.rule = ruleInput.value.trim();
    p.init = initInput.value.trim();
    sigLabel.textContent = rules.map(signature).join(' ; ');
    const res = evolveHypergraph(init, rules, { steps: p.steps, maxEdges: MAX_EDGES });
    generations = res.generations;
    truncated = res.truncated;
    autoFit = true;
    replaceQuery('hypergraph', query());
    const last = generations.length - 1;
    player.pause();
    if (gpu) {
      await gpu.sync([]); // start from a clean slate
      gpu.temperature = 1;
    } else {
      cpuLayout.ids = [];
      cpuLayout.temperature = 1;
    }
    if (animate) { player.setTotal(last, 0); player.play(true); return; }
    // Grow the layout through the generations so the final picture starts settled.
    busy.hidden = false;
    const picks = pickGenerations(generations.length, gpu ? 30 : 200);
    for (const gi of picks) {
      const g = generations[gi];
      if (gpu) {
        await gpu.sync(g.edges);
        gpu.temperature = Math.max(gpu.temperature, 0.6);
        gpu.tick(Math.min(60, gpu.iterationsPerFrame() * 4));
      } else {
        cpuLayout.sync(g.edges);
        const per = Math.max(2, Math.min(40, Math.round(4000 / picks.length)));
        cpuLayout.tick(g.edges.length > 2000 ? Math.min(per, 15) : per);
      }
      if (id !== runId || disposed) return;
    }
    if (!gpu) cpuLayout.temperature = 0.3;
    busy.hidden = true;
    player.setTotal(last, last);
  };

  // --- animation loop: relax the layout and redraw
  let raf = 0;
  let frameNo = 0;
  const frame = () => {
    raf = requestAnimationFrame(frame);
    frameNo++;
    const w = wrap.clientWidth, hgt = wrap.clientHeight;
    if (gpu) {
      gpu.tick(gpu.iterationsPerFrame());
      if (opts.spin && cam.dims === 3) cam.yaw += 0.004;
      if (autoFit) {
        if (frameNo % 6 === 0) gpu.refreshBounds();
        const b = gpu.bounds;
        if (b) {
          const pad = 28;
          const target = cam.dims === 3
            ? (Math.min(w, hgt) / 2 - pad) / Math.max(b.radius, 1e-3)
            : Math.min((w / 2 - pad) / Math.max(b.halfX, 1e-3), (hgt / 2 - pad) / Math.max(b.halfY, 1e-3));
          const goal = Math.min(target, 60);
          // Ease towards the fitted view, but jump when far off (e.g. right after a new run).
          const a = goal / cam.scale > 2 || goal / cam.scale < 0.5 ? 1 : 0.15;
          cam.scale += (goal - cam.scale) * a;
          cam.centre = cam.centre.map((c, i) => c + (b.centre[i] - c) * a) as [number, number, number];
          cam.panX *= 1 - a;
          cam.panY *= 1 - a;
        }
      }
      gpu.draw(cam, { arrows: opts.arrows, vertices: opts.vertices, dark: opts.dark, background });
      return;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const n = cpuLayout.ids.length;
    if (cpuLayout.temperature > 0.02) cpuLayout.tick(n > 3000 ? 1 : n > 800 ? 2 : 4);
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(hgt * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(hgt * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (autoFit) {
      const target = fitView(cpuLayout, w, hgt);
      const a = 0.2;
      cpuView = { scale: cpuView.scale + (target.scale - cpuView.scale) * a, ox: cpuView.ox + (target.ox - cpuView.ox) * a, oy: cpuView.oy + (target.oy - cpuView.oy) * a };
    }
    drawHypergraph(ctx, cpuLayout, current, cpuView, opts);
  };

  // --- pan, rotate & zoom
  let drag: { x: number; y: number; pan: boolean } | null = null;
  const attachPointer = (el: HTMLCanvasElement) => {
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('pointerdown', (e) => {
      drag = { x: e.clientX, y: e.clientY, pan: cam.dims === 2 || !gpu || e.shiftKey || e.button === 2 };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.x = e.clientX; drag.y = e.clientY;
      if (!gpu) { cpuView.ox += dx; cpuView.oy += dy; autoFit = false; return; }
      if (drag.pan) { cam.panX += dx; cam.panY += dy; autoFit = false; }
      else { cam.yaw += dx * 0.008; cam.pitch = Math.max(-1.55, Math.min(1.55, cam.pitch + dy * 0.008)); }
    });
    el.addEventListener('pointerup', () => { drag = null; });
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left, my = e.clientY - rect.top;
      const f = Math.exp(-e.deltaY * 0.0015);
      autoFit = false;
      if (!gpu) { cpuView = { scale: cpuView.scale * f, ox: mx - (mx - cpuView.ox) * f, oy: my - (my - cpuView.oy) * f }; return; }
      // zoom about the cursor: keep the point under it fixed
      const cx = rect.width / 2 + cam.panX, cy = rect.height / 2 + cam.panY;
      cam.panX += (mx - cx) * (1 - f);
      cam.panY += (my - cy) * (1 - f);
      cam.scale *= f;
    }, { passive: false });
  };
  attachPointer(canvas);

  // --- controls
  const presetSel = h('select', {}, h('option', { value: '' }, 'Choose a preset…'), PRESETS.map((pr, i) => h('option', { value: String(i) }, pr.name)));
  const presetNote = h('small', { class: 'hint' });
  presetSel.addEventListener('change', () => {
    const pr = PRESETS[Number(presetSel.value)];
    if (!pr) return;
    ruleInput.value = pr.rule; initInput.value = pr.init; p.steps = pr.steps; stepsInput.value = String(pr.steps);
    presetNote.textContent = pr.note;
    void run();
  });
  const match = PRESETS.findIndex((pr) => pr.rule === p.rule && pr.init === p.init);
  if (match >= 0) { presetSel.value = String(match); presetNote.textContent = PRESETS[match].note; }

  const stepsInput = numberInput(p.steps, 0, 2000, (v) => { p.steps = v; void run(); });

  const save = async () => {
    const name = prompt('Bookmark name', match >= 0 && p.rule === PRESETS[match].rule ? PRESETS[match].name : `Hypergraph ${sigLabel.textContent}`);
    if (name === null) return;
    addBookmark({ category: 'hypergraph', title: name || 'Hypergraph', query: query().toString(), thumb: thumbnail(canvas) });
    toast('Bookmarked');
  };

  const toggle = (label: string, key: 'arrows' | 'vertices' | 'spin') => {
    const cb = h('input', { type: 'checkbox', checked: opts[key] });
    cb.addEventListener('change', () => { opts[key] = cb.checked; });
    return h('label', { class: 'check' }, cb, label);
  };
  const spinToggle = toggle('Auto-rotate', 'spin');
  const dimsSel = select<'2' | '3'>(String(p.dims) as '2' | '3', [['2', '2D layout'], ['3', '3D layout (drag to rotate)']], async (v) => {
    p.dims = Number(v) as 2 | 3;
    cam.dims = p.dims;
    autoFit = true;
    spinToggle.hidden = p.dims !== 3;
    replaceQuery('hypergraph', query());
    if (gpu) await gpu.setDims(p.dims);
  });
  spinToggle.hidden = p.dims !== 3;

  const panel = h('aside', { class: 'panel' },
    guideBox({
      intro: 'The state is a set of relations ([[hyperedge|hyperedges]]) between numbered points. Each [[generation]], every non-overlapping place where the rule’s left side matches is replaced by its right side; letters that appear only on the right become new points. The picture is just a layout: only the connections are real.',
      tries: [
        { label: 'Press ▶ and watch a rule grow from two self-loops', href: '#/hypergraph?play=1' },
        { label: 'Switch to 3D and turn on auto-rotate', href: '#/hypergraph?d=3' },
        { label: 'Change one letter of the rule and press Run', href: '#/hypergraph' },
        { label: 'Browse random rules with the same signature', href: '#/hypergraph/gallery' },
      ],
      learn: [{ label: 'Hypergraphs and rewriting', topic: 'hypergraphs' }, { label: 'Signatures', topic: 'signatures' }, { label: 'Dimension', topic: 'dimension' }],
    }),
    h('section', {}, h('h3', {}, 'Preset'), presetSel, presetNote),
    h('section', {},
      h('h3', {}, termLink('rule', 'Rule'), ' ', sigLabel),
      ruleInput,
      h('small', { class: 'hint' }, 'One rule per line. Variables only on the right become new vertices.'),
      h('h3', {}, termLink('initial-condition', 'Initial state')),
      initInput,
      h('div', { class: 'row' },
        h('button', { class: 'btn', title: 'One self-loop per left-hand edge: the simplest state the rule can match', onclick: () => { try { initInput.value = formatEdges(minimalInit(parseRules(ruleInput.value))); void run(); } catch (e) { toast((e as Error).message); } } }, 'Self-loops'),
        h('button', { class: 'btn primary', onclick: () => void run() }, 'Run')),
      errorBox),
    h('section', {}, h('h3', {}, 'Evolution'), field('Generations', stepsInput, `Stops early past ${MAX_EDGES} edges or when nothing matches`)),
    h('section', {}, h('h3', {}, 'Display'),
      field('Layout', dimsSel),
      spinToggle, toggle('Arrows', 'arrows'), toggle('Vertices', 'vertices'),
      h('button', { class: 'btn', onclick: () => { autoFit = true; } }, 'Fit to view'),
      h('button', { class: 'btn', onclick: () => { if (gpu) gpu.temperature = 1; else cpuLayout.temperature = 1; } }, 'Shake layout'),
      h('small', { class: 'hint' }, 'Drag to pan (2D) or rotate (3D); shift-drag pans; scroll zooms.')),
  );

  const stage = h('section', { class: 'stage' },
    h('div', { class: 'stage-head' },
      h('div', {}, h('div', { class: 'crumbs' }, 'Rewriting systems › Graphs and hypergraphs'), h('h2', {}, 'Spatial hypergraph'), stats, backendLabel),
      dimBox,
      h('div', { class: 'actions' },
        h('button', { class: 'btn primary', onclick: save }, '★ Bookmark'),
        h('button', { class: 'btn', onclick: () => { navigator.clipboard?.writeText(location.href); toast('Link copied'); } }, 'Copy link'),
        h('a', { class: 'btn', href: href('hypergraph/gallery') }, 'Browse rules'))),
    player.el,
    wrap);

  const explorer = h('div', { class: 'explorer' }, panel, stage);
  root.append(explorer);
  const unfocus = attachFocus(explorer);

  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input,select,textarea')) return;
    if (e.key === ' ') { e.preventDefault(); player.toggle(); }
  };
  window.addEventListener('keydown', onKey);
  const mq = matchMedia('(prefers-color-scheme: dark)');
  const onTheme = () => { opts.dark = isDark(); background = cssRgb('--canvas-bg'); };
  mq.addEventListener('change', onTheme);
  window.addEventListener('themechange', onTheme);

  // Pick the backend, then start.
  void getDevice().then((device) => {
    if (disposed) return;
    if (device) {
      try {
        gpu = new GpuGraph(device, canvas);
        gpu.dims = p.dims;
        backendLabel.textContent = 'Layout and rendering: WebGPU';
        backendLabel.className = 'perf gpu';
      } catch (e) {
        console.warn('WebGPU graph renderer unavailable, using canvas', e);
        gpu = null;
        const fresh = h('canvas', { class: 'hg-canvas' });
        canvas.replaceWith(fresh);
        canvas = fresh;
        attachPointer(canvas);
      }
    }
    if (!gpu) {
      backendLabel.textContent = 'Layout and rendering: CPU (2D only; WebGPU unavailable)';
      backendLabel.className = 'perf cpu';
      p.dims = 2; cam.dims = 2; dimsSel.value = '2'; dimsSel.disabled = true; spinToggle.hidden = true;
    }
    raf = requestAnimationFrame(frame);
    void run(q.get('play') === '1');
  });

  return () => {
    unfocus();
    disposed = true;
    runId++;
    cancelAnimationFrame(raf);
    window.clearTimeout(dimTimer);
    player.destroy();
    gpu?.destroy();
    window.removeEventListener('keydown', onKey);
    mq.removeEventListener('change', onTheme);
    window.removeEventListener('themechange', onTheme);
  };
}

/** Up to `max` generation indices, evenly spread and always including the last. */
function pickGenerations(count: number, max: number): number[] {
  if (count <= max) return Array.from({ length: count }, (_, i) => i);
  const out = new Set<number>();
  for (let k = 0; k < max; k++) out.add(Math.round((k * (count - 1)) / (max - 1)));
  return [...out].sort((a, b) => a - b);
}

// ------------------------------------------------------------------- gallery

const SIGNATURES: [string, RuleSignature][] = [
  ['1₂ → 2₂', { lhs: [2], rhs: [2, 2] }],
  ['1₂ → 3₂', { lhs: [2], rhs: [2, 2, 2] }],
  ['2₂ → 3₂', { lhs: [2, 2], rhs: [2, 2, 2] }],
  ['2₂ → 4₂', { lhs: [2, 2], rhs: [2, 2, 2, 2] }],
  ['1₃ → 2₃', { lhs: [3], rhs: [3, 3] }],
  ['2₃ → 3₃', { lhs: [3, 3], rhs: [3, 3, 3] }],
  ['1₂ 1₁ → 2₂ 1₁', { lhs: [2, 1], rhs: [2, 2, 1] }],
];

/** Evolves a rule a few generations and draws a settled snapshot into `canvas`. */
function renderThumb(canvas: HTMLCanvasElement, rules: Rule[], init: Edge[], steps: number): string {
  const res = evolveHypergraph(init, rules, { steps, maxEdges: 400 });
  const layout = new ForceLayout();
  for (const g of res.generations) { layout.sync(g.edges); layout.tick(25); }
  layout.tick(120);
  const last = res.generations[res.generations.length - 1];
  const dpr = window.devicePixelRatio || 1;
  const w = 180, hgt = 140;
  canvas.width = w * dpr; canvas.height = hgt * dpr;
  canvas.style.width = `${w}px`; canvas.style.height = `${hgt}px`;
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawHypergraph(ctx, layout, last.edges, fitView(layout, w, hgt, 10), { arrows: false, vertices: last.edges.length < 150, dark: isDark() });
  setExpander(canvas, (ew, eh) => {
    const c = h('canvas', {});
    c.width = ew * dpr; c.height = eh * dpr;
    const x = c.getContext('2d')!;
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawHypergraph(x, layout, last.edges, fitView(layout, ew, eh, 24), { arrows: true, vertices: true, dark: isDark() });
    return c;
  });
  return `${res.generations.length - 1} gen · ${last.edges.length} edges`;
}

export function mountHypergraphGallery(root: HTMLElement, q: URLSearchParams): () => void {
  const state = { sig: Number(q.get('sig') ?? 2) || 0, page: Number(q.get('page') ?? 0) || 0 };
  let cleanups: (() => void)[] = [];
  const presetGrid = h('div', { class: 'gallery hg-gallery' });
  const randomGrid = h('div', { class: 'gallery hg-gallery' });
  const PER_PAGE = 24;

  const tile = (title: string, sub: string, link: string, draw: (c: HTMLCanvasElement) => string) => {
    const c = h('canvas', { class: 'thumb hg-thumb' });
    const info = h('span', { class: 'tile-sub' }, '…');
    const card = h('a', { class: 'tile', href: link }, c, h('span', { class: 'tile-label' }, title), h('code', { class: 'tile-rule' }, sub), info);
    cleanups.push(whenVisible(card, () => setTimeout(() => { info.textContent = draw(c); }, 0)));
    return card;
  };

  presetGrid.append(...PRESETS.map((pr) => tile(pr.name, pr.rule, href('hypergraph', { rule: pr.rule, init: pr.init, t: pr.steps }), (c) =>
    renderThumb(c, parseRules(pr.rule), parseState(pr.init), pr.steps))));

  let gen = 0;
  const renderRandom = async () => {
    const id = ++gen;
    replaceQuery('hypergraph/gallery', new URLSearchParams({ sig: String(state.sig), page: String(state.page) }));
    const sig = SIGNATURES[state.sig][1];
    const test = (seed: number) => { const rule = randomRule(sig, seed); return classifyHypergraph([rule], minimalInit([rule])) === 'grows'; };
    if (interestingOnly()) randomGrid.replaceChildren(h('p', { class: 'muted' }, 'Looking for rules that keep growing…'));
    const res = await pagedSeeds(`hg-${state.sig}`, test, state.page, PER_PAGE, () => id !== gen, (f) => { hiddenLabel.textContent = `checked ${f.scanned.toLocaleString()} rules…`; });
    if (res.cancelled || id !== gen) return;
    hiddenLabel.textContent = seedPageText(res, 'rules');
    const tiles: HTMLElement[] = [];
    for (const seed of res.seeds) {
      const rule = randomRule(sig, seed);
      const rules = [rule];
      const init = minimalInit(rules);
      tiles.push(tile(`#${seed}`, formatRule(rule), href('hypergraph', { rule: formatRule(rule), init: formatEdges(init), t: 10 }), (c) => renderThumb(c, rules, init, 10)));
    }
    randomGrid.replaceChildren(...(tiles.length ? tiles : [h('p', { class: 'muted' }, 'No more rules that keep growing were found with this signature.')]));
    pageLabel.textContent = interestingOnly() ? `page ${state.page + 1}` : `rules ${state.page * PER_PAGE + 1}–${(state.page + 1) * PER_PAGE}`;
  };

  const pageLabel = h('span', { class: 'muted' });
  const hiddenLabel = h('span', { class: 'muted' });
  root.append(h('div', { class: 'gallery-page' },
    h('div', { class: 'toolbar' }, h('h2', {}, 'Hypergraph rules: curated examples')),
    presetGrid,
    h('div', { class: 'toolbar' },
      h('h2', {}, 'Random rules by signature'),
      field('Signature', select(String(state.sig), SIGNATURES.map(([label], i) => [String(i), label] as [string, string]), (v) => { state.sig = Number(v); state.page = 0; renderRandom(); })),
      h('button', { class: 'btn', onclick: () => { if (state.page > 0) { state.page--; renderRandom(); } } }, '◀ Prev'),
      h('button', { class: 'btn', onclick: () => { state.page++; renderRandom(); } }, 'Next ▶'),
      h('button', { class: 'btn', onclick: () => { state.page = interestingOnly() ? Math.floor(Math.random() * 8) : Math.floor(randomSeed() / PER_PAGE); renderRandom(); } }, '🎲 Jump'),
      pageLabel,
      interestingToggle(() => { state.page = 0; void renderRandom(); }, `Hide rules that ${HG_LABEL.stops}, ${HG_LABEL.scattered} or pile onto ${HG_LABEL.hub}`),
      hiddenLabel),
    h('p', { class: 'muted' }, md('Each tile is a reproducible random rule with this [[signature]]: `2₂ → 3₂` means two edges of [[arity]] 2 on the left become three on the right. Each runs from self-loops. Many stay trivial; the interesting ones are worth bookmarking. [What is a signature?](#/learn/signatures)')),
    randomGrid));
  void renderRandom();
  return () => { gen++; cleanups.forEach((c) => c()); };
}
