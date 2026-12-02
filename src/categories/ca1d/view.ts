import { addBookmark, thumbnail } from '../../bookmarks/store';
import { field, h, numberInput, select, toast, whenVisible } from '../../ui/dom';
import { Player } from '../../ui/player';
import { attachFocus } from '../../ui/focus';
import { href, replaceQuery } from '../../router';
import { randomSeed } from '../../lib/rng';
import { Boundary, buildInit, CASpec, ecaEquivalents, Evolution, InitKind, ruleCount, ruleTable, tableSize } from './engine';
import { evolveBatch } from './gpu';
import { BEHAVIOUR_LABEL, classify, isInteresting } from './classify';
import { interestingOnly, reroll } from '../../lib/interesting';
import { interestingToggle, rerollToast } from '../../ui/interesting';
import { Guide, guideBox } from '../../learn/guide';
import { termLink } from '../../learn/markup';

export interface CAConfig {
  id: string;
  name: string;
  k: number;
  r: number;
  totalistic: boolean;
  defaultCode: number;
  /** Rules worth a look, shown as quick links. */
  highlights: { code: number; note: string }[];
  guide: Guide;
  /** Breadcrumb trail shown above the title. */
  crumbs?: string[];
}

export const PALETTES: Record<number, [number, number, number][]> = {
  2: [[247, 244, 236], [29, 35, 51]],
  3: [[247, 244, 236], [224, 128, 58], [29, 35, 51]],
};

interface CAParams {
  code: number;
  init: InitKind;
  pattern: string;
  density: number;
  seed: number;
  width: number;
  steps: number;
  boundary: Boundary;
}

function readParams(cfg: CAConfig, q: URLSearchParams): CAParams {
  const num = (k: string, d: number) => (q.has(k) && Number.isFinite(Number(q.get(k))) ? Number(q.get(k)) : d);
  const max = ruleCount(cfg.k, cfg.r, cfg.totalistic) - 1;
  const init = (q.get('init') as InitKind) || 'single';
  return {
    code: Math.max(0, Math.min(max, Math.floor(num('code', cfg.defaultCode)))),
    init: ['single', 'random', 'pattern'].includes(init) ? init : 'single',
    pattern: q.get('pat') ?? '1101',
    density: num('d', 0.5),
    seed: num('seed', 1),
    width: num('w', init === 'random' ? 300 : 0),
    steps: Math.max(1, Math.min(2000, num('t', 150))),
    boundary: q.get('bc') === 'wrap' || (!q.has('bc') && init === 'random') ? 'wrap' : 'infinite',
  };
}

function toQuery(p: CAParams): URLSearchParams {
  const q = new URLSearchParams({ code: String(p.code), init: p.init, t: String(p.steps), bc: p.boundary });
  if (p.init === 'pattern') q.set('pat', p.pattern);
  if (p.init === 'random') { q.set('d', String(p.density)); q.set('seed', String(p.seed)); }
  if (p.width) q.set('w', String(p.width));
  return q;
}

export function specOf(cfg: CAConfig, code: number): CASpec {
  return { k: cfg.k, r: cfg.r, totalistic: cfg.totalistic, code };
}

/** Paints rows [0, rows] of an evolution into a canvas at one pixel per cell. */
export function paintCA(canvas: HTMLCanvasElement, ev: Evolution, k: number, rows = ev.steps): void {
  canvas.width = ev.width;
  canvas.height = ev.steps + 1;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(ev.width, ev.steps + 1);
  const pal = PALETTES[k];
  const n = ev.width * (Math.min(rows, ev.steps) + 1);
  for (let i = 0; i < n; i++) {
    const c = pal[ev.cells[i]];
    img.data[i * 4] = c[0];
    img.data[i * 4 + 1] = c[1];
    img.data[i * 4 + 2] = c[2];
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

function rgb(c: [number, number, number]): string { return `rgb(${c.join(',')})`; }

/** The rule's lookup table drawn as "neighbourhood → new cell" cases, like a rule icon. */
export function ruleIcon(cfg: CAConfig, code: number): HTMLElement {
  const table = ruleTable(specOf(cfg, code));
  const pal = PALETTES[cfg.k];
  const n = 2 * cfg.r + 1;
  const size = tableSize(cfg.k, cfg.r, cfg.totalistic);
  const cases = h('div', { class: 'rule-icon' });
  for (let idx = size - 1; idx >= 0; idx--) {
    const top = h('div', { class: 'ri-top' });
    if (cfg.totalistic) {
      top.append(h('span', { class: 'ri-sum' }, `Σ${idx}`));
    } else {
      let x = idx;
      const digits: number[] = [];
      for (let i = 0; i < n; i++) { digits.unshift(x % cfg.k); x = Math.floor(x / cfg.k); }
      for (const d of digits) top.append(h('i', { style: { background: rgb(pal[d]) } }));
    }
    cases.append(h('div', { class: 'ri-case' }, top, h('div', { class: 'ri-out' }, h('i', { style: { background: rgb(pal[table[idx]]) } }))));
  }
  return cases;
}

// ------------------------------------------------------------------ explorer

export function mountCAExplorer(root: HTMLElement, cfg: CAConfig, q: URLSearchParams): () => void {
  const p = readParams(cfg, q);
  const max = ruleCount(cfg.k, cfg.r, cfg.totalistic) - 1;
  const canvas = h('canvas', { class: 'ca-canvas' });
  const wrap = h('div', { class: 'canvas-wrap ca-wrap' }, canvas);
  let ev: Evolution;

  const player = new Player((t) => paintCA(canvas, ev, cfg.k, t));

  const iconBox = h('div', { class: 'icon-box' });
  const equivBox = h('div', { class: 'equiv' });
  const title = h('h2', {});
  const perf = h('div', { class: 'perf' });
  const behaviour = h('a', { class: 'tag behaviour', href: '#/learn/classes' });
  const codeInput = numberInput(p.code, 0, max, (v) => { p.code = v; run(); });

  let runId = 0;
  const run = async (animate = false) => {
    const id = ++runId;
    const init = buildInit({ kind: p.init, pattern: p.pattern, density: p.density, seed: p.seed, width: p.width }, cfg.k, cfg.r, p.steps, p.boundary);
    const res = await evolveBatch({ k: cfg.k, r: cfg.r, totalistic: cfg.totalistic }, [p.code], init, p.steps, p.boundary);
    if (id !== runId) return; // a newer run superseded this one
    ev = res.evolutions[0];
    perf.textContent = `${ev.width} × ${ev.steps + 1} cells · ${res.backend === 'gpu' ? 'WebGPU' : 'CPU'} ${res.ms.toFixed(1)} ms`;
    perf.className = `perf ${res.backend}`;
    codeInput.value = String(p.code);
    title.textContent = `${cfg.totalistic ? 'Code' : 'Rule'} ${p.code}`;
    iconBox.replaceChildren(ruleIcon(cfg, p.code));
    const b = classify(specOf(cfg, p.code));
    behaviour.textContent = `from random: ${BEHAVIOUR_LABEL[b].toLowerCase()}`;
    behaviour.className = `tag behaviour ${b}`;
    behaviour.title = 'Automatic guess from a random start (click to learn about the classes)';
    if (cfg.id === 'eca') {
      const eq = ecaEquivalents(p.code);
      const link = (label: string, r: number) => h('a', { href: '#', onclick: (e: Event) => { e.preventDefault(); p.code = r; run(); } }, `${label} ${r}`);
      equivBox.replaceChildren(
        h('span', {}, 'Equivalent: '), link('mirror', eq.mirror), ' · ', link('complement', eq.complement), ' · ', link('both', eq.both),
        eq.minimal === p.code ? h('span', { class: 'tag' }, 'class representative') : '',
      );
    }
    canvas.style.setProperty('--cells', String(ev.width));
    fitCanvas();
    replaceQuery(cfg.id, toQuery(p));
    player.setTotal(p.steps, animate ? 0 : p.steps);
    if (animate) player.play(true);
    refreshInitControls();
  };

  const fitCanvas = () => {
    const avail = wrap.clientWidth - 2;
    if (!ev || avail <= 0) return;
    const cell = avail / ev.width;
    const s = Math.min(cell, 6);
    canvas.style.width = `${ev.width * s}px`;
    canvas.style.height = `${(ev.steps + 1) * s}px`;
  };
  const ro = new ResizeObserver(fitCanvas);
  ro.observe(wrap);

  // --- initial condition controls
  const patternInput = h('input', { type: 'text', value: p.pattern, spellcheck: false, placeholder: cfg.k === 2 ? 'e.g. 1101' : 'e.g. 1201' });
  patternInput.addEventListener('change', () => { p.pattern = patternInput.value.replace(new RegExp(`[^0-${cfg.k - 1}]`, 'g'), '') || '1'; patternInput.value = p.pattern; run(); });
  const densityInput = h('input', { type: 'range', min: '0.02', max: '0.98', step: '0.02', value: String(p.density) });
  densityInput.addEventListener('change', () => { p.density = Number(densityInput.value); run(); });
  const seedInput = numberInput(p.seed, 0, 999999999, (v) => { p.seed = v; run(); });
  const widthInput = numberInput(p.width, 0, 4000, (v) => { p.width = v; run(); });
  const patternField = field('Pattern', patternInput, 'Digits, placed in the middle of a blank row');
  const randomFields = h('div', {}, field('Density', densityInput),
    field('Seed', h('div', { class: 'row' }, seedInput, h('button', { class: 'btn', title: 'New random seed', onclick: () => { p.seed = randomSeed(); seedInput.value = String(p.seed); run(); } }, '🎲'))));
  const boundarySel = select<Boundary>(p.boundary, [['infinite', 'Infinite (blank background)'], ['wrap', 'Cyclic (wraps around)']], (v) => { p.boundary = v; run(); });
  const refreshInitControls = () => {
    patternField.hidden = p.init !== 'pattern';
    randomFields.hidden = p.init !== 'random';
    boundarySel.value = p.boundary;
    widthInput.value = String(p.width);
  };

  const initSel = select<InitKind>(p.init, [['single', 'Single cell'], ['random', 'Random row'], ['pattern', 'Custom pattern']], (v) => {
    p.init = v;
    if (v === 'random') { p.boundary = 'wrap'; if (!p.width) p.width = 300; } else if (p.width === 300) { p.width = 0; p.boundary = 'infinite'; }
    run();
  });

  const save = () => {
    const name = prompt('Bookmark name', `${cfg.name}: ${title.textContent}${p.init !== 'single' ? ` (${p.init})` : ''}`);
    if (name === null) return;
    addBookmark({ category: cfg.id, title: name || title.textContent!, query: toQuery(p).toString(), thumb: thumbnail(canvas) });
    toast('Bookmarked');
  };

  const highlights = h('div', { class: 'chips' }, cfg.highlights.map((x) =>
    h('button', { class: 'chip', title: x.note, onclick: () => { p.code = x.code; run(); } }, String(x.code))));

  const panel = h('aside', { class: 'panel' },
    guideBox(cfg.guide),
    h('section', {},
      h('h3', {}, termLink(cfg.totalistic ? 'code' : 'rule-number', cfg.totalistic ? 'Rule code' : 'Rule number')),
      h('div', { class: 'row' },
        h('button', { class: 'btn icon', title: 'Previous rule ([)', onclick: () => { p.code = (p.code + max) % (max + 1); run(); } }, '◀'),
        codeInput,
        h('button', { class: 'btn icon', title: 'Next rule (])', onclick: () => { p.code = (p.code + 1) % (max + 1); run(); } }, '▶'),
        h('button', { class: 'btn', title: 'Random rule', onclick: () => {
          const r = reroll(() => Math.floor(Math.random() * (max + 1)), (c) => isInteresting(specOf(cfg, c)));
          rerollToast(r);
          p.code = r.value; run();
        } }, '🎲')),
      h('small', { class: 'hint' }, `0 – ${max}. Notable: `), highlights),
    h('section', {},
      h('h3', {}, termLink('initial-condition', 'Initial condition')),
      field('Start from', initSel), patternField, randomFields,
      field('Width', widthInput, '0 = automatic'),
      field(termLink('boundary', 'Boundary'), boundarySel)),
    h('section', {},
      h('h3', {}, 'Evolution'),
      field('Steps', numberInput(p.steps, 1, 2000, (v) => { p.steps = v; run(); }))),
  );

  const stage = h('section', { class: 'stage' },
    h('div', { class: 'stage-head' },
      h('div', {}, cfg.crumbs ? h('div', { class: 'crumbs' }, cfg.crumbs.join(' › ')) : '', h('div', { class: 'title-row' }, title, behaviour), iconBox, equivBox, perf),
      h('div', { class: 'actions' },
        h('button', { class: 'btn primary', onclick: save }, '★ Bookmark'),
        h('button', { class: 'btn', onclick: () => { navigator.clipboard?.writeText(location.href); toast('Link copied'); } }, 'Copy link'),
        h('a', { class: 'btn', href: href(`${cfg.id}/gallery`) }, 'Browse all rules'))),
    player.el,
    wrap);

  const explorer = h('div', { class: 'explorer' }, panel, stage);
  root.append(explorer);
  const unfocus = attachFocus(explorer);

  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input,select,textarea')) return;
    if (e.key === ']') { p.code = (p.code + 1) % (max + 1); run(); }
    else if (e.key === '[') { p.code = (p.code + max) % (max + 1); run(); }
    else if (e.key === ' ') { e.preventDefault(); player.toggle(); }
  };
  window.addEventListener('keydown', onKey);
  void run(q.get('play') === '1');

  return () => { runId++; unfocus(); player.destroy(); ro.disconnect(); window.removeEventListener('keydown', onKey); };
}

// ------------------------------------------------------------------- gallery

export function mountCAGallery(root: HTMLElement, cfg: CAConfig, q: URLSearchParams): () => void {
  const max = ruleCount(cfg.k, cfg.r, cfg.totalistic) - 1;
  const state = {
    init: (q.get('init') === 'random' ? 'random' : 'single') as InitKind,
    filter: q.get('filter') ?? 'all',
    steps: Number(q.get('t')) || (cfg.k === 2 ? 40 : 50),
  };
  const grid = h('div', { class: 'gallery' });
  const count = h('span', { class: 'muted' });
  let cleanups: (() => void)[] = [];

  const codes = (): number[] => {
    const all = Array.from({ length: max + 1 }, (_, i) => i);
    if (state.filter === 'classes' && cfg.id === 'eca') return all.filter((r) => ecaEquivalents(r).minimal === r);
    if (state.filter === 'quiescent') return all.filter((r) => ruleTable(specOf(cfg, r))[0] === 0);
    if (state.filter === 'symmetric' && cfg.id === 'eca') return all.filter((r) => ecaEquivalents(r).mirror === r);
    if (state.filter === 'uniform' || state.filter === 'repetitive' || state.filter === 'irregular') return all.filter((r) => classify(specOf(cfg, r)) === state.filter);
    return all;
  };

  let renderId = 0;
  const render = async () => {
    const id = ++renderId;
    cleanups.forEach((c) => c());
    cleanups = [];
    const qs = new URLSearchParams({ init: state.init, filter: state.filter, t: String(state.steps) });
    replaceQuery(`${cfg.id}/gallery`, qs);
    const shown = codes();
    // Asking for a boring class explicitly overrides the filter.
    const filtering = interestingOnly() && state.filter !== 'uniform' && state.filter !== 'repetitive';
    const list = filtering ? shown.filter((r) => isInteresting(specOf(cfg, r))) : shown;
    const hidden = shown.length - list.length;
    const steps = state.steps;
    const boundary: Boundary = state.init === 'random' ? 'wrap' : 'infinite';
    const init = buildInit({ kind: state.init, pattern: '1', density: 0.5, seed: 1, width: state.init === 'random' ? 2 * steps + 1 : 0 }, cfg.k, cfg.r, steps, boundary);
    const n = `${list.length} rules${hidden ? ` (${hidden} boring hidden)` : ''}`;
    count.textContent = `${n} · computing…`;
    // The whole rule space evolves in one batch (a single GPU dispatch when WebGPU is available).
    const res = await evolveBatch({ k: cfg.k, r: cfg.r, totalistic: cfg.totalistic }, list, init, steps, boundary);
    if (id !== renderId) return;
    count.textContent = `${n} · ${res.backend === 'gpu' ? 'WebGPU' : 'CPU'} ${res.ms.toFixed(0)} ms`;
    grid.replaceChildren(...list.map((code, i) => {
      const c = h('canvas', { class: 'thumb' });
      const openQ = new URLSearchParams({ code: String(code), init: state.init });
      if (state.init === 'random') openQ.set('seed', '1');
      const label = h('span', { class: 'tile-label' }, String(code));
      const card = h('a', { class: 'tile', href: href(cfg.id, openQ), title: `Open ${code}` }, c, label);
      cleanups.push(whenVisible(card, () => {
        paintCA(c, res.evolutions[i], cfg.k);
        const b = classify(specOf(cfg, code));
        label.prepend(h('i', { class: `dot ${b}`, title: BEHAVIOUR_LABEL[b] }));
      }));
      return card;
    }));
  };

  const filters: [string, string][] = [['all', 'All rules'], ['quiescent', 'Blank stays blank']];
  if (cfg.id === 'eca') filters.push(['classes', 'One per symmetry class (88)'], ['symmetric', 'Left–right symmetric']);
  filters.push(['uniform', 'Behaviour: uniform (class 1)'], ['repetitive', 'Behaviour: repetitive (class 2)'], ['irregular', 'Behaviour: irregular (class 3/4)']);

  const jump = h('input', { type: 'number', min: '0', max: String(max), placeholder: 'Go to…' });
  jump.addEventListener('change', () => { location.hash = href(cfg.id, { code: Math.max(0, Math.min(max, Number(jump.value) || 0)) }); });

  root.append(h('div', { class: 'gallery-page' },
    h('div', { class: 'toolbar' },
      h('h2', {}, `${cfg.name}: all ${max + 1} rules`),
      field('Start from', select<InitKind>(state.init, [['single', 'Single cell'], ['random', 'Random row']], (v) => { state.init = v; render(); })),
      field('Show', select(state.filter, filters, (v) => { state.filter = v; render(); })),
      field('Steps', numberInput(state.steps, 10, 200, (v) => { state.steps = v; render(); })),
      interestingToggle(() => void render()),
      field('Open', jump),
      count),
    h('p', { class: 'muted legend-line' },
      h('i', { class: 'dot uniform' }), ' uniform ', h('i', { class: 'dot repetitive' }), ' repetitive ', h('i', { class: 'dot irregular' }), ' irregular: an automatic guess at each rule’s behaviour from a random start. ',
      h('a', { href: '#/learn/classes' }, 'What do these mean?')),
    grid));
  void render();
  return () => { renderId++; cleanups.forEach((c) => c()); };
}
