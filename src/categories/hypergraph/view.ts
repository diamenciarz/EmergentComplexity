import { addBookmark, thumbnail } from '../../bookmarks/store';
import { field, h, numberInput, select, toast, whenVisible } from '../../ui/dom';
import { Player } from '../../ui/player';
import { href, replaceQuery } from '../../router';
import { randomSeed } from '../../lib/rng';
import { ForceLayout } from './layout';
import { drawHypergraph, fitView, View } from './draw';
import { Edge, evolveHypergraph, formatEdges, formatRule, Generation, minimalInit, parseRules, parseState, randomRule, Rule, RuleSignature, signature } from './model';
import { PRESETS } from './presets';

const MAX_EDGES = 6000;

function isDark(): boolean {
  return document.documentElement.dataset.theme === 'dark' ||
    (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
}

// ------------------------------------------------------------------ explorer

export function mountHypergraphExplorer(root: HTMLElement, q: URLSearchParams): () => void {
  const preset = PRESETS[0];
  const p = {
    rule: q.get('rule') ?? preset.rule,
    init: q.get('init') ?? preset.init,
    steps: Math.max(0, Math.min(2000, Number(q.get('t') ?? preset.steps) || 0)),
  };
  let generations: Generation[] = [];
  let current: Edge[] = [];
  let truncated = false;
  const layout = new ForceLayout();
  let view: View = { scale: 20, ox: 0, oy: 0 };
  let autoFit = true;
  const opts = { arrows: true, vertices: true, dark: isDark() };

  const canvas = h('canvas', { class: 'hg-canvas' });
  const wrap = h('div', { class: 'canvas-wrap hg-wrap' }, canvas);
  const ctx = canvas.getContext('2d')!;
  const stats = h('div', { class: 'stats' });
  const errorBox = h('div', { class: 'error', hidden: true });
  const sigLabel = h('span', { class: 'tag' });

  const player = new Player((t) => {
    const g = generations[t];
    if (!g) return;
    current = g.edges;
    layout.sync(current);
    stats.replaceChildren(
      h('span', {}, `generation ${t}`), h('span', {}, `${g.vertexCount} vertices`), h('span', {}, `${g.edges.length} edges`),
      h('span', {}, `${g.events} events`),
      truncated && t === generations.length - 1 ? h('span', { class: 'warn' }, 'stopped early (size limit)') : '',
    );
  }, 'generation');

  const ruleInput = h('textarea', { rows: 3, spellcheck: false, value: p.rule });
  const initInput = h('textarea', { rows: 2, spellcheck: false, value: p.init });

  const run = (animate = false) => {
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
    p.rule = ruleInput.value.trim();
    p.init = initInput.value.trim();
    sigLabel.textContent = rules.map(signature).join(' ; ');
    const res = evolveHypergraph(init, rules, { steps: p.steps, maxEdges: MAX_EDGES });
    generations = res.generations;
    truncated = res.truncated;
    layout.ids = [];
    layout.temperature = 1;
    autoFit = true;
    replaceQuery('hypergraph', new URLSearchParams({ rule: p.rule, init: p.init, t: String(p.steps) }));
    const last = generations.length - 1;
    if (animate) { player.setTotal(last, 0); player.play(true); }
    else {
      // Grow the layout through the generations so the final picture is settled and stable.
      const per = Math.max(2, Math.min(40, Math.round(4000 / generations.length)));
      for (const g of generations) { layout.sync(g.edges); layout.tick(g.edges.length > 2000 ? Math.min(per, 15) : per); }
      layout.temperature = 0.3;
      player.setTotal(last, last);
    }
  };

  // --- animation loop: relax the layout and redraw
  let raf = 0;
  const frame = () => {
    raf = requestAnimationFrame(frame);
    const n = layout.ids.length;
    if (layout.temperature > 0.02) layout.tick(n > 3000 ? 1 : n > 800 ? 2 : 4);
    const dpr = window.devicePixelRatio || 1;
    const w = wrap.clientWidth, hgt = wrap.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(hgt * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(hgt * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${hgt}px`;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (autoFit) {
      const target = fitView(layout, w, hgt);
      const a = 0.2;
      view = { scale: view.scale + (target.scale - view.scale) * a, ox: view.ox + (target.ox - view.ox) * a, oy: view.oy + (target.oy - view.oy) * a };
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    // drawHypergraph clears using canvas pixel size, so draw in CSS pixels via transform
    drawHypergraph(ctx, layout, current, view, opts);
  };
  raf = requestAnimationFrame(frame);

  // --- pan & zoom
  let drag: { x: number; y: number } | null = null;
  canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    view.ox += e.clientX - drag.x; view.oy += e.clientY - drag.y;
    drag = { x: e.clientX, y: e.clientY };
    autoFit = false;
  });
  canvas.addEventListener('pointerup', () => { drag = null; });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left, my = e.clientY - rect.top;
    const f = Math.exp(-e.deltaY * 0.0015);
    view = { scale: view.scale * f, ox: mx - (mx - view.ox) * f, oy: my - (my - view.oy) * f };
    autoFit = false;
  }, { passive: false });

  // --- controls
  const presetSel = h('select', {}, h('option', { value: '' }, 'Choose a preset…'), PRESETS.map((pr, i) => h('option', { value: String(i) }, pr.name)));
  const presetNote = h('small', { class: 'hint' });
  presetSel.addEventListener('change', () => {
    const pr = PRESETS[Number(presetSel.value)];
    if (!pr) return;
    ruleInput.value = pr.rule; initInput.value = pr.init; p.steps = pr.steps; stepsInput.value = String(pr.steps);
    presetNote.textContent = pr.note;
    run();
  });
  const match = PRESETS.findIndex((pr) => pr.rule === p.rule && pr.init === p.init);
  if (match >= 0) { presetSel.value = String(match); presetNote.textContent = PRESETS[match].note; }

  const stepsInput = numberInput(p.steps, 0, 2000, (v) => { p.steps = v; run(); });

  const save = () => {
    const name = prompt('Bookmark name', match >= 0 && p.rule === PRESETS[match].rule ? PRESETS[match].name : `Hypergraph ${sigLabel.textContent}`);
    if (name === null) return;
    addBookmark({ category: 'hypergraph', title: name || 'Hypergraph', query: new URLSearchParams({ rule: p.rule, init: p.init, t: String(p.steps) }).toString(), thumb: thumbnail(canvas) });
    toast('Bookmarked');
  };

  const toggle = (label: string, key: 'arrows' | 'vertices') => {
    const cb = h('input', { type: 'checkbox', checked: opts[key] });
    cb.addEventListener('change', () => { opts[key] = cb.checked; });
    return h('label', { class: 'check' }, cb, label);
  };

  const panel = h('aside', { class: 'panel' },
    h('section', {}, h('h3', {}, 'Preset'), presetSel, presetNote),
    h('section', {},
      h('h3', {}, 'Rule ', sigLabel),
      ruleInput,
      h('small', { class: 'hint' }, 'One rule per line. Variables only on the right become new vertices.'),
      h('h3', {}, 'Initial state'),
      initInput,
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => { try { initInput.value = formatEdges(minimalInit(parseRules(ruleInput.value))); run(); } catch (e) { toast((e as Error).message); } } }, 'Self-loops'),
        h('button', { class: 'btn primary', onclick: () => run() }, 'Run')),
      errorBox),
    h('section', {}, h('h3', {}, 'Evolution'), field('Generations', stepsInput, `Stops early past ${MAX_EDGES} edges or when nothing matches`)),
    h('section', {}, h('h3', {}, 'Display'), toggle('Arrows', 'arrows'), toggle('Vertices', 'vertices'),
      h('button', { class: 'btn', onclick: () => { autoFit = true; } }, 'Fit to view'),
      h('button', { class: 'btn', onclick: () => { layout.temperature = 1; } }, 'Shake layout')),
  );

  const stage = h('section', { class: 'stage' },
    h('div', { class: 'stage-head' },
      h('div', {}, h('h2', {}, 'Spatial hypergraph'), stats),
      h('div', { class: 'actions' },
        h('button', { class: 'btn primary', onclick: save }, '★ Bookmark'),
        h('button', { class: 'btn', onclick: () => { navigator.clipboard?.writeText(location.href); toast('Link copied'); } }, 'Copy link'),
        h('a', { class: 'btn', href: href('hypergraph/gallery') }, 'Browse rules'))),
    player.el,
    wrap);

  root.append(h('div', { class: 'explorer' }, panel, stage));

  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input,select,textarea')) return;
    if (e.key === ' ') { e.preventDefault(); player.toggle(); }
  };
  window.addEventListener('keydown', onKey);
  const mq = matchMedia('(prefers-color-scheme: dark)');
  const onTheme = () => { opts.dark = isDark(); };
  mq.addEventListener('change', onTheme);
  window.addEventListener('themechange', onTheme);

  run(q.get('play') === '1');
  return () => {
    cancelAnimationFrame(raf);
    player.destroy();
    window.removeEventListener('keydown', onKey);
    mq.removeEventListener('change', onTheme);
    window.removeEventListener('themechange', onTheme);
  };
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

  const renderRandom = () => {
    replaceQuery('hypergraph/gallery', new URLSearchParams({ sig: String(state.sig), page: String(state.page) }));
    const sig = SIGNATURES[state.sig][1];
    const tiles: HTMLElement[] = [];
    for (let i = 0; i < PER_PAGE; i++) {
      const seed = state.page * PER_PAGE + i + 1;
      const rule = randomRule(sig, seed);
      const rules = [rule];
      const init = minimalInit(rules);
      tiles.push(tile(`#${seed}`, formatRule(rule), href('hypergraph', { rule: formatRule(rule), init: formatEdges(init), t: 10 }), (c) => renderThumb(c, rules, init, 10)));
    }
    randomGrid.replaceChildren(...tiles);
    pageLabel.textContent = `rules ${state.page * PER_PAGE + 1}–${(state.page + 1) * PER_PAGE}`;
  };

  const pageLabel = h('span', { class: 'muted' });
  root.append(h('div', { class: 'gallery-page' },
    h('div', { class: 'toolbar' }, h('h2', {}, 'Hypergraph rules: curated examples')),
    presetGrid,
    h('div', { class: 'toolbar' },
      h('h2', {}, 'Random rules by signature'),
      field('Signature', select(String(state.sig), SIGNATURES.map(([label], i) => [String(i), label] as [string, string]), (v) => { state.sig = Number(v); state.page = 0; renderRandom(); })),
      h('button', { class: 'btn', onclick: () => { if (state.page > 0) { state.page--; renderRandom(); } } }, '◀ Prev'),
      h('button', { class: 'btn', onclick: () => { state.page++; renderRandom(); } }, 'Next ▶'),
      h('button', { class: 'btn', onclick: () => { state.page = Math.floor(randomSeed() / PER_PAGE); renderRandom(); } }, '🎲 Jump'),
      pageLabel),
    h('p', { class: 'muted' }, 'Each tile is a reproducible random rule with this signature (counts and arities of edges on each side), run from self-loops. Many die out or stay trivial; the interesting ones are worth bookmarking.'),
    randomGrid));
  renderRandom();
  return () => cleanups.forEach((c) => c());
}
