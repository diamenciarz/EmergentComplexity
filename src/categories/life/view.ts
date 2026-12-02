import { addBookmark, thumbnail } from '../../bookmarks/store';
import { field, h, toast, whenVisible } from '../../ui/dom';
import { href, replaceQuery } from '../../router';
import { randomSeed } from '../../lib/rng';
import { getDevice } from '../../gpu/device';
import { Guide, guideBox } from '../../learn/guide';
import { attachFocus } from '../../ui/focus';
import { md } from '../../learn/markup';
import { setExpander } from '../../ui/expand';
import { chunked, mountSpaceGallery } from '../machines/gallery';
import { GpuLife } from './gpu';
import { scanLifeOnGpu } from './scan';
import {
  classifyRule, fillInit, formatRule, InitKind, InitSpec, LIFE_LABEL, LifeBehaviour, LifeRule, LifeSim, NAMED_RULES, Nbhd, NBHD_SIZE,
  parseRLE, parseRule, PATTERNS, population, ruleFromNumber, ruleNumber, spaceSize, stampPattern,
} from './model';

const SIZES = [64, 128, 256, 512, 1024, 2048];
const CPU_MAX = 512;

// ------------------------------------------------------------------ colours

/** Same colours as the GPU render shader. */
export function cellColour(v: number, mode: 'age' | 'plain', trails: boolean, states: number): [number, number, number] {
  const s = v & 255, heat = ((v >>> 8) & 255) / 255, age = v >>> 16;
  const bg: [number, number, number] = [0.035, 0.04, 0.07];
  const mix = (a: number[], b: number[], t: number): [number, number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  if (s === 1) {
    if (mode === 'plain') return [0.93, 0.95, 1];
    const t = Math.min(1, Math.max(0, Math.log2(age + 1) / 7));
    return t < 0.5 ? mix([1, 0.93, 0.55], [0.45, 0.88, 0.75], t * 2) : mix([0.45, 0.88, 0.75], [0.33, 0.5, 1], t * 2 - 1);
  }
  if (s > 1) return mix(bg, [0.95, 0.35, 0.25], 0.25 + 0.75 * (1 - (s - 1) / Math.max(states - 1, 1)));
  if (trails && heat > 0) return mix(bg, [0.42, 0.25, 0.75], heat * 0.4);
  return bg;
}

/** Draws a grid at one pixel per cell. */
export function paintCells(canvas: HTMLCanvasElement, a: Uint32Array, n: number, states: number, mode: 'age' | 'plain' = 'age', trails = true): void {
  if (canvas.width !== n || canvas.height !== n) { canvas.width = n; canvas.height = n; }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const img = ctx.createImageData(n, n), d = img.data;
  const cache = new Map<number, [number, number, number]>();
  for (let i = 0; i < n * n; i++) {
    const v = a[i];
    const key = mode === 'age' && (v & 255) === 1 ? 1 + Math.min(v >>> 16, 1000) * 256 : v & 0xffff;
    let c = cache.get(key);
    if (!c) { c = cellColour(v, mode, trails, states); cache.set(key, c); }
    d[i * 4] = c[0] * 255; d[i * 4 + 1] = c[1] * 255; d[i * 4 + 2] = c[2] * 255; d[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

// -------------------------------------------------------------- rule editor

/** Birth and survival as two rows of toggle buttons, one per neighbour count. */
export function ruleTable(get: () => LifeRule, onChange: (r: LifeRule) => void, readOnly = false): { el: HTMLElement; render: () => void } {
  const el = h('div', { class: 'lf-table' });
  const render = () => {
    const r = get();
    const m = NBHD_SIZE[r.nbhd];
    const row = (key: 'birth' | 'survive', label: string, hint: string) => h('div', { class: 'lf-row' },
      h('span', { class: 'lf-key', title: hint }, label),
      ...Array.from({ length: m + 1 }, (_, c) => {
        const on = !!(r[key] & (1 << c));
        const b = h(readOnly ? 'span' : 'button', {
          class: `lf-bit${on ? ' on' : ''} ${key}`,
          title: `${key === 'birth' ? 'A dead cell' : 'A live cell'} with ${c} live neighbour${c === 1 ? '' : 's'} ${on ? (key === 'birth' ? 'is born' : 'survives') : (key === 'birth' ? 'stays dead' : 'dies')}${readOnly ? '' : '. Click to change'}`,
        }, String(c));
        if (!readOnly) b.addEventListener('click', () => onChange({ ...r, [key]: r[key] ^ (1 << c) }));
        return b;
      }));
    el.replaceChildren(
      h('div', { class: 'lf-row lf-head' }, h('span', { class: 'lf-key' }, 'neighbours'), ...Array.from({ length: m + 1 }, (_, c) => h('span', { class: 'lf-num' }, String(c)))),
      row('birth', 'B born', 'Dead cells with these counts come alive'),
      row('survive', 'S survive', 'Live cells with these counts stay alive; others die'));
  };
  render();
  return { el, render };
}

// ----------------------------------------------------------------- explorer

interface LifeParams extends InitSpec {
  rule: LifeRule;
  size: number;
  col: 'age' | 'plain';
  trails: boolean;
}

function readParams(q: URLSearchParams): LifeParams {
  let rule: LifeRule;
  try { rule = parseRule(q.get('r') ?? 'B3/S23'); } catch { rule = parseRule('B3/S23'); }
  const num = (k: string, d: number) => (q.has(k) && Number.isFinite(Number(q.get(k))) ? Number(q.get(k)) : d);
  const init = (['soup', 'pattern', 'empty'] as InitKind[]).includes(q.get('init') as InitKind) ? (q.get('init') as InitKind) : 'soup';
  return {
    rule,
    init,
    pattern: q.get('p') ?? 'glider',
    density: Math.min(1, Math.max(0, num('d', 0.35))),
    area: Math.min(1, Math.max(0.02, num('a', init === 'soup' && !q.has('a') ? 1 : 1))),
    seed: num('seed', 1),
    size: num('n', 0),
    col: q.get('col') === 'plain' ? 'plain' : 'age',
    trails: q.get('tr') !== '0',
  };
}

function toQuery(p: LifeParams): URLSearchParams {
  const q = new URLSearchParams({ r: formatRule(p.rule) });
  if (p.init !== 'soup') q.set('init', p.init);
  if (p.init === 'pattern') q.set('p', p.pattern);
  if (p.init === 'soup') {
    if (p.density !== 0.35) q.set('d', String(p.density));
    if (p.area !== 1) q.set('a', String(p.area));
    q.set('seed', String(p.seed));
  }
  if (p.size) q.set('n', String(p.size));
  if (p.col !== 'age') q.set('col', p.col);
  if (!p.trails) q.set('tr', '0');
  return q;
}

export function ruleName(r: LifeRule): string | undefined {
  const f = formatRule(r);
  return NAMED_RULES.find((x) => formatRule(parseRule(x.rule)) === f)?.name;
}

const GUIDE: Guide = {
  intro: 'A [[life-like|Life-like cellular automaton]]: a grid of cells, each alive (bright) or dead (dark). At every step all cells update at once by counting their live neighbours. A dead cell is **born** if the count is in the B list, and a live cell **survives** if it is in the S list; otherwise it dies. Colours show how long a cell has been alive (yellow is newborn, blue is old), and faint purple trails show where cells died recently.',
  tries: [
    { label: 'Game of Life from a random soup', href: '#/life?r=B3/S23&seed=1' },
    { label: 'The Gosper glider gun', href: '#/life?r=B3/S23&init=pattern&p=gun&n=256' },
    { label: 'HighLife’s replicator', href: '#/life?r=B36/S23&init=pattern&p=replicator&n=256' },
    { label: 'Day & Night: dark and light behave the same', href: '#/life?r=B3678/S34678&d=0.5&seed=2' },
    { label: 'Brian’s Brain (a Generations rule)', href: '#/life?r=B2/S/C3&d=0.2&seed=3' },
    { label: 'Browse the named rules', href: '#/life/gallery' },
  ],
  learn: [{ label: 'Life-like automata', topic: 'life' }, { label: 'Gliders and other creatures', topic: 'life-objects' }],
};

export function mountLifeExplorer(root: HTMLElement, q: URLSearchParams): () => void {
  const P = readParams(q);
  let disposed = false;
  let device: GPUDevice | null = null;
  let gpu: GpuLife | null = null;
  let sim: LifeSim | null = null;
  let n = P.size || 256;
  let running = true;
  let stepsPerFrame = 1;
  let stepCount = 0;
  const view = { ox: 0, oy: 0, zoom: 1 };

  const wrap = h('div', { class: 'canvas-wrap lf-wrap' });
  let canvas: HTMLCanvasElement = h('canvas', { class: 'lf-canvas' });
  wrap.append(canvas);
  const off = document.createElement('canvas');
  const stats = h('div', { class: 'stats' });
  const backendLabel = h('span', { class: 'perf' }, 'starting…');
  const readout = h('div', { class: 'dim-readout', title: 'Measured from the grid twice a second' },
    h('a', { class: 'dim-label', href: '#/learn/life' }, 'Population ⓘ'), h('strong', {}, '…'));
  const title = h('h2', {});
  const ruleLine = h('div', { class: 'muted small' });

  const syncTitle = () => {
    const name = ruleName(P.rule);
    title.textContent = name ? `${name} (${formatRule(P.rule)})` : formatRule(P.rule);
    ruleLine.textContent = `Rule ${ruleNumber(P.rule).toLocaleString()} of ${spaceSize(P.rule.nbhd).toLocaleString()} ${P.rule.nbhd === 'vn' ? 'von Neumann' : 'Moore'} rules${P.rule.states > 2 ? `, ${P.rule.states} states` : ''}`;
  };

  let urlTimer = 0;
  const syncUrl = () => { window.clearTimeout(urlTimer); urlTimer = window.setTimeout(() => replaceQuery('life', toQuery(P)), 150); };

  const restart = () => {
    const a = new Uint32Array(n * n);
    fillInit(a, n, P);
    stepCount = 0;
    lastPop = -1;
    if (gpu) {
      if (gpu.n !== n) { gpu.destroy(); gpu = new GpuLife(device!, canvas, n); }
      gpu.setRule(P.rule);
      gpu.setState(a);
    } else {
      sim = new LifeSim(n, P.rule);
      sim.a.set(a);
    }
    draw();
  };
  const ruleChanged = () => {
    if (gpu) gpu.setRule(P.rule); else if (sim) sim.rule = P.rule;
    table.render();
    ruleInput.value = formatRule(P.rule);
    ruleErr.textContent = '';
    nbhdSel.value = P.rule.nbhd;
    statesInput.value = String(P.rule.states);
    namedSel.value = NAMED_RULES.findIndex((x) => formatRule(parseRule(x.rule)) === formatRule(P.rule)).toString();
    const named = NAMED_RULES.find((x) => formatRule(parseRule(x.rule)) === formatRule(P.rule));
    namedNote.replaceChildren(...(named ? md(named.note) : []));
    syncTitle();
    syncUrl();
    if (!running) draw();
  };

  // ---- transport
  const playBtn = h('button', { class: 'btn icon', title: 'Play / pause (space)', onclick: () => togglePlay() }, '⏸');
  const togglePlay = () => { running = !running; playBtn.textContent = running ? '⏸' : '▶'; };
  const speedSel = h('select', { title: 'Steps per animation frame' }, [1, 2, 4, 8, 16, 32, 64].map((s) => h('option', { value: String(s) }, `${s} step${s > 1 ? 's' : ''}/frame`)));
  speedSel.addEventListener('change', () => { stepsPerFrame = Number(speedSel.value); });
  const stepsLabel = h('span', { class: 'frame-label' });
  const transport = h('div', { class: 'player' },
    h('button', { class: 'btn icon', title: 'Restart from the same start', onclick: () => restart() }, '⏮'),
    playBtn,
    h('button', { class: 'btn icon', title: 'One step', onclick: () => { if (running) togglePlay(); advance(1); draw(); } }, '+1'),
    h('button', { class: 'btn', title: 'New random soup (same rule)', onclick: () => { P.seed = randomSeed(); if (P.init !== 'soup') { P.init = 'soup'; startSel.value = 'soup'; showStart(); } restart(); syncUrl(); } }, 'New soup'),
    stepsLabel, speedSel);

  // ---- rule panel
  const table = ruleTable(() => P.rule, (r) => { P.rule = r; ruleChanged(); });
  const ruleInput = h('input', { type: 'text', value: formatRule(P.rule), class: 'wide mono', spellcheck: false });
  const ruleErr = h('small', { class: 'hint error' });
  ruleInput.addEventListener('change', () => {
    try { P.rule = parseRule(ruleInput.value); ruleChanged(); } catch (e) { ruleErr.textContent = (e as Error).message; }
  });
  const namedSel = h('select', {}, h('option', { value: '-1' }, 'Named rules…'), NAMED_RULES.map((r, i) => h('option', { value: String(i) }, `${r.name} (${r.rule})`)));
  const namedNote = h('small', { class: 'hint' });
  namedSel.addEventListener('change', () => {
    const r = NAMED_RULES[Number(namedSel.value)];
    if (r) { P.rule = parseRule(r.rule); ruleChanged(); }
  });
  const nbhdSel = h('select', {}, h('option', { value: 'moore' }, 'Moore: 8 neighbours'), h('option', { value: 'vn' }, 'von Neumann: 4 neighbours'));
  nbhdSel.value = P.rule.nbhd;
  nbhdSel.addEventListener('change', () => {
    const nb = nbhdSel.value as Nbhd, m = (1 << (NBHD_SIZE[nb] + 1)) - 1;
    P.rule = { ...P.rule, nbhd: nb, birth: P.rule.birth & m, survive: P.rule.survive & m };
    ruleChanged();
  });
  const statesInput = h('input', { type: 'number', min: '2', max: '64', value: String(P.rule.states), class: 'num-narrow' });
  statesInput.addEventListener('change', () => { P.rule = { ...P.rule, states: Math.max(2, Math.min(64, Math.round(Number(statesInput.value)) || 2)) }; ruleChanged(); });
  const randomRule = () => {
    const nb = P.rule.nbhd;
    let r: LifeRule;
    // Skip B0 and B1, which mostly flash or explode.
    do { r = ruleFromNumber(Math.floor(Math.random() * spaceSize(nb)), nb, P.rule.states); } while (r.birth & 3);
    P.rule = r;
    ruleChanged();
  };

  // ---- start panel
  const startSel = h('select', {}, h('option', { value: 'soup' }, 'Random soup'), h('option', { value: 'pattern' }, 'A pattern'), h('option', { value: 'empty' }, 'Empty (draw your own)'));
  startSel.value = P.init;
  const patSel = h('select', {}, PATTERNS.map((p) => h('option', { value: p.id }, p.name)));
  patSel.value = P.pattern;
  const patNote = h('small', { class: 'hint' });
  const density = h('input', { type: 'range', min: '0.02', max: '0.98', step: '0.01', value: String(P.density), class: 'wide' });
  const densityLabel = h('span', {});
  const area = h('input', { type: 'range', min: '0.05', max: '1', step: '0.05', value: String(P.area), class: 'wide' });
  const areaLabel = h('span', {});
  const soupBox = h('div', {}, field(h('span', {}, 'Density ', densityLabel), density), field(h('span', {}, 'Soup area ', areaLabel), area, 'Side of the random square, as a fraction of the grid. A small soup shows how a rule grows into empty space.'));
  const patBox = h('div', {}, field('Pattern', patSel), patNote);
  const showStart = () => {
    soupBox.hidden = P.init !== 'soup';
    patBox.hidden = P.init !== 'pattern';
    densityLabel.textContent = `${Math.round(P.density * 100)}%`;
    areaLabel.textContent = P.area >= 1 ? 'whole grid' : `${Math.round(P.area * 100)}%`;
    patNote.textContent = PATTERNS.find((p) => p.id === P.pattern)?.note ?? '';
  };
  startSel.addEventListener('change', () => { P.init = startSel.value as InitKind; showStart(); restart(); syncUrl(); });
  patSel.addEventListener('change', () => { P.pattern = patSel.value; showStart(); restart(); syncUrl(); });
  density.addEventListener('input', () => { P.density = Number(density.value); showStart(); });
  density.addEventListener('change', () => { restart(); syncUrl(); });
  area.addEventListener('input', () => { P.area = Number(area.value); showStart(); });
  area.addEventListener('change', () => { restart(); syncUrl(); });

  // ---- world
  const sizeSel = h('select', {});
  sizeSel.addEventListener('change', () => { n = Number(sizeSel.value); P.size = n; resetView(); restart(); syncUrl(); });
  const colSel = h('select', {}, h('option', { value: 'age' }, 'By age'), h('option', { value: 'plain' }, 'Plain'));
  colSel.value = P.col;
  colSel.addEventListener('change', () => { P.col = colSel.value as 'age' | 'plain'; syncUrl(); if (!running) draw(); });
  const trailsBox = h('input', { type: 'checkbox', checked: P.trails });
  trailsBox.addEventListener('change', () => { P.trails = trailsBox.checked; syncUrl(); if (!running) draw(); });
  const brushSel = h('select', {}, h('option', { value: 'draw' }, 'Draw cells'), h('option', { value: 'erase' }, 'Erase'), h('option', { value: 'stamp' }, 'Stamp the pattern'), h('option', { value: 'pan' }, 'Move the view'));
  const brushSize = h('input', { type: 'range', min: '0', max: '20', step: '1', value: '0', class: 'wide' });
  const resetView = () => { view.ox = 0; view.oy = 0; view.zoom = 1; zoomLabel.textContent = '1×'; if (!running) draw(); };
  const zoomLabel = h('span', { class: 'muted small' }, '1×');

  const save = () => {
    const name = prompt('Bookmark name', ruleName(P.rule) ?? formatRule(P.rule));
    if (name === null) return;
    draw();
    addBookmark({ category: 'life', title: name || formatRule(P.rule), query: toQuery(P).toString(), thumb: thumbnail(canvas) });
    toast('Bookmarked');
  };

  const panel = h('aside', { class: 'panel' },
    guideBox(GUIDE),
    h('section', {}, h('h3', {}, 'Rule'),
      table.el,
      field('Rule string', ruleInput, 'B (birth) / S (survival) counts, e.g. B3/S23. Add /C3 for 3 states (Generations) and V for the von Neumann neighbourhood.'),
      ruleErr,
      field('Named rules', namedSel), namedNote,
      field('Neighbourhood', nbhdSel),
      field('States', statesInput, '2 is an ordinary rule. With more, a cell that stops surviving fades through the extra states before it is dead, and fading cells don’t count as neighbours.'),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: randomRule, title: 'A random rule without B0 or B1' }, '🎲 Random rule'))),
    h('section', {}, h('h3', {}, 'Start'), field('Start from', startSel), soupBox, patBox),
    h('section', {}, h('h3', {}, 'World'),
      field('Grid size', sizeSel, 'Cells per side. The grid wraps around (a torus).'),
      field('Colours', colSel),
      h('label', { class: 'check' }, trailsBox, 'Show trails where cells died'),
      field('Mouse', brushSel, 'Shift-drag always erases; scroll to zoom, double-click to reset the view.'),
      field('Brush size', brushSize),
      h('div', { class: 'row' }, h('span', { class: 'muted small' }, 'Zoom '), zoomLabel, h('button', { class: 'btn', onclick: resetView }, 'Reset view'))));

  const stage = h('section', { class: 'stage' },
    h('div', { class: 'stage-head' },
      h('div', {}, h('div', { class: 'crumbs' }, 'Cellular automata › Two-dimensional'), title, ruleLine, stats, backendLabel),
      readout,
      h('div', { class: 'actions' },
        h('button', { class: 'btn primary', onclick: save }, '★ Bookmark'),
        h('button', { class: 'btn', onclick: () => { replaceQuery('life', toQuery(P)); navigator.clipboard?.writeText(location.href); toast('Link copied'); } }, 'Copy link'),
        h('a', { class: 'btn', href: '#/life/gallery' }, 'Browse rules'))),
    transport,
    wrap);
  const explorer = h('div', { class: 'explorer' }, panel, stage);
  root.append(explorer);
  const unfocus = attachFocus(explorer);

  // ---- loop
  let cpuMsPerStep = 1;
  const advance = (count: number) => {
    if (gpu) gpu.step(count);
    else if (sim) {
      const t0 = performance.now();
      for (let s = 0; s < count; s++) sim.step();
      cpuMsPerStep = 0.8 * cpuMsPerStep + 0.2 * ((performance.now() - t0) / count);
    }
    stepCount += count;
  };
  const draw = () => {
    if (gpu) { gpu.draw({ mode: P.col, trails: P.trails, ...view }); return; }
    if (!sim) return;
    paintCells(off, sim.a, n, P.rule.states, P.col, P.trails);
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), hh = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== hh) { canvas.width = w; canvas.height = hh; }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    // The grid is a torus: draw it four times so the view can wrap.
    const s = (w * view.zoom) / n;
    const x0 = -((view.ox % 1) + 1) % 1 * n * s, y0 = -((view.oy % 1) + 1) % 1 * n * s;
    for (const dx of [0, 1]) for (const dy of [0, 1]) ctx.drawImage(off, x0 + dx * n * s, y0 + dy * n * s, n * s, n * s);
  };

  let raf = 0;
  let lastT = performance.now(), stepsSince = 0, rate = 0, frames = 0;
  const frame = () => {
    raf = requestAnimationFrame(frame);
    if (running) {
      let count = stepsPerFrame;
      if (!gpu) count = Math.max(1, Math.min(count, Math.floor(25 / cpuMsPerStep)));
      advance(count);
      stepsSince += count;
    }
    draw();
    frames++;
    const now = performance.now();
    if (now - lastT > 500) {
      rate = (stepsSince * 1000) / (now - lastT);
      stepsSince = 0; lastT = now;
      void measure();
    }
    if (frames % 10 === 0) {
      stepsLabel.textContent = `step ${stepCount.toLocaleString()}`;
      stats.replaceChildren(h('span', {}, `${n}×${n} cells`), h('span', {}, running ? `${Math.round(rate)} steps/s` : 'paused'));
    }
  };

  // Population readout, with the change since the last reading.
  let lastPop = -1;
  let measuring = false;
  const measure = async () => {
    if (measuring) return;
    measuring = true;
    let pop = -1;
    try { pop = gpu ? population(await gpu.read()) : sim ? sim.population() : -1; } catch { pop = -1; }
    measuring = false;
    if (pop < 0 || disposed) return;
    const pct = (100 * pop) / (n * n);
    const trend = lastPop < 0 ? '' : pop > lastPop ? ' ↑' : pop < lastPop ? ' ↓' : ' =';
    lastPop = pop;
    readout.replaceChildren(
      h('a', { class: 'dim-label', href: '#/learn/life' }, 'Population ⓘ'),
      h('strong', {}, `${pop.toLocaleString()}${trend}`),
      h('small', { class: 'muted' }, `${pct < 1 ? pct.toFixed(2) : pct.toFixed(1)}% of cells alive`));
  };

  // ---- mouse: draw, stamp, pan, zoom
  const cellAt = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = canvas.getBoundingClientRect();
    const u = (e.clientX - r.left) / r.width, v = (e.clientY - r.top) / r.height;
    const wrapN = (x: number) => ((x % 1) + 1) % 1;
    return [wrapN(view.ox + u / view.zoom) * n, wrapN(view.oy + v / view.zoom) * n];
  };
  const paintAt = (x: number, y: number, erase: boolean) => {
    const rad = Number(brushSize.value) + 0.5;
    if (gpu) gpu.paint(x, y, rad, erase ? 0 : 255 << 8 | 1);
    else if (sim) {
      for (let dy = -Math.ceil(rad); dy <= rad; dy++) for (let dx = -Math.ceil(rad); dx <= rad; dx++) {
        if (dx * dx + dy * dy > rad * rad) continue;
        const cx = ((Math.floor(x) + dx) % n + n) % n, cy = ((Math.floor(y) + dy) % n + n) % n;
        sim.a[cy * n + cx] = erase ? 0 : 255 << 8 | 1;
      }
    }
    if (!running) draw();
  };
  const stampAt = (x: number, y: number) => {
    const pat = parseRLE((PATTERNS.find((p) => p.id === P.pattern) ?? PATTERNS[0]).rle);
    if (gpu) void gpu.read().then((a) => { stampPattern(a, n, pat, x, y); gpu?.setState(a); if (!running) draw(); });
    else if (sim) { stampPattern(sim.a, n, pat, x, y); if (!running) draw(); }
  };
  let drag: { mode: 'paint' | 'pan'; erase: boolean; x: number; y: number; ox: number; oy: number } | null = null;
  const attachPointer = (el: HTMLCanvasElement) => {
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('pointerdown', (e) => {
      const [x, y] = cellAt(e);
      const pan = brushSel.value === 'pan' || e.button === 1;
      const erase = e.shiftKey || e.button === 2 || brushSel.value === 'erase';
      if (!pan && brushSel.value === 'stamp' && !erase) { stampAt(x, y); return; }
      drag = { mode: pan ? 'pan' : 'paint', erase, x: e.clientX, y: e.clientY, ox: view.ox, oy: view.oy };
      el.setPointerCapture(e.pointerId);
      if (!pan) paintAt(x, y, erase);
    });
    el.addEventListener('pointermove', (e) => {
      if (!drag) return;
      if (drag.mode === 'pan') {
        const r = canvas.getBoundingClientRect();
        view.ox = drag.ox - (e.clientX - drag.x) / r.width / view.zoom;
        view.oy = drag.oy - (e.clientY - drag.y) / r.height / view.zoom;
        if (!running) draw();
      } else { const [x, y] = cellAt(e); paintAt(x, y, drag.erase); }
    });
    el.addEventListener('pointerup', () => { drag = null; });
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      const u = (e.clientX - r.left) / r.width, v = (e.clientY - r.top) / r.height;
      const z = Math.max(1, Math.min(64, view.zoom * (e.deltaY < 0 ? 1.25 : 0.8)));
      view.ox += u / view.zoom - u / z;
      view.oy += v / view.zoom - v / z;
      view.zoom = z;
      if (z === 1) { view.ox = 0; view.oy = 0; }
      zoomLabel.textContent = `${z < 10 ? z.toFixed(1) : Math.round(z)}×`;
      if (!running) draw();
    }, { passive: false });
    el.addEventListener('dblclick', resetView);
  };
  attachPointer(canvas);

  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input,select,textarea')) return;
    if (e.key === ' ') { e.preventDefault(); togglePlay(); }
  };
  window.addEventListener('keydown', onKey);
  showStart();
  syncTitle();
  ruleChanged();

  void getDevice().then((dev) => {
    if (disposed) return;
    if (dev) {
      try {
        device = dev;
        gpu = new GpuLife(dev, canvas, n);
        backendLabel.textContent = 'Simulation and rendering: WebGPU';
        backendLabel.className = 'perf gpu';
      } catch (e) {
        console.warn('WebGPU Life renderer unavailable, using the CPU', e);
        gpu = null;
        const fresh = h('canvas', { class: 'lf-canvas' });
        canvas.replaceWith(fresh);
        canvas = fresh;
        attachPointer(canvas);
      }
    }
    if (!gpu) {
      if (n > CPU_MAX) { n = CPU_MAX; toast(`Reduced to ${n}×${n} for the CPU`); }
      backendLabel.textContent = `Simulation: CPU (up to ${CPU_MAX}×${CPU_MAX}; WebGPU unavailable)`;
      backendLabel.className = 'perf cpu';
    }
    const max = gpu ? 2048 : CPU_MAX;
    sizeSel.replaceChildren(...SIZES.filter((s) => s <= max).map((s) => h('option', { value: String(s) }, `${s} × ${s}`)));
    sizeSel.value = String(n);
    restart();
    raf = requestAnimationFrame(frame);
  });

  return () => {
    unfocus();
    disposed = true;
    cancelAnimationFrame(raf);
    window.clearTimeout(urlTimer);
    gpu?.destroy();
    window.removeEventListener('keydown', onKey);
  };
}

// ------------------------------------------------------------------ gallery

const CLASSES: { key: LifeBehaviour; label: string }[] = (['dies', 'still', 'periodic', 'sparse', 'chaotic', 'dense'] as LifeBehaviour[]).map((key) => ({ key, label: LIFE_LABEL[key] }));

/** classifyRule with a small cache, since galleries classify and then paint the same rules. */
const classified = new Map<string, ReturnType<typeof classifyRule>>();
function classifyCached(r: LifeRule): ReturnType<typeof classifyRule> {
  const key = formatRule(r);
  let v = classified.get(key);
  if (!v) {
    v = classifyRule(r);
    if (classified.size > 3000) classified.delete(classified.keys().next().value!);
    classified.set(key, v);
  }
  return v;
}

/** Runs a soup through a rule on a small grid and paints the final state. */
export function paintRuleThumb(c: HTMLCanvasElement, r: LifeRule): LifeBehaviour {
  const { kind, sim } = classifyCached(r);
  paintCells(c, sim.a, sim.n, r.states, 'age', false);
  setExpander(c, (w, hh) => {
    const big = h('canvas', { class: 'pixelated', style: { width: `${Math.min(w, hh)}px`, height: `${Math.min(w, hh)}px` } });
    paintCells(big, sim.a, sim.n, r.states, 'age', false);
    return big;
  });
  return kind;
}

const openRule = (r: LifeRule) => href('life', { r: formatRule(r), seed: 1 });

export function mountLifeGallery(root: HTMLElement, q: URLSearchParams): () => void {
  const space = (['named', 'moore', 'vn'] as const).find((s) => s === q.get('space')) ?? 'named';
  const spaceSel = h('select', {},
    h('option', { value: 'named' }, `Named rules (${NAMED_RULES.length})`),
    h('option', { value: 'vn' }, `All von Neumann rules (${spaceSize('vn').toLocaleString()})`),
    h('option', { value: 'moore' }, `All Moore rules (${spaceSize('moore').toLocaleString()})`));
  spaceSel.value = space;
  spaceSel.addEventListener('change', () => { location.hash = href('life/gallery', { space: spaceSel.value }); });
  const toolbar = [h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Rules'), spaceSel)];

  if (space === 'named') {
    const cleanups: (() => void)[] = [];
    root.append(h('div', { class: 'page' },
      h('div', { class: 'gallery-head' }, h('div', {}, h('div', { class: 'crumbs' }, 'Cellular automata › Two-dimensional'), h('h2', {}, 'Life-like rules')), h('div', { class: 'row' }, ...toolbar)),
      h('p', { class: 'muted' }, 'Rules with names, each shown 300 steps after a random soup on a 60 × 60 grid that wraps around. The dot is the automatic behaviour guess. ', h('a', { href: '#/learn/life' }, 'About Life-like automata')),
      h('div', { class: 'gallery lf-gallery' }, NAMED_RULES.map((nr) => {
        const r = parseRule(nr.rule);
        const c = h('canvas', { class: 'thumb pixelated', style: { aspectRatio: '1' } });
        const sub = h('span', { class: 'tile-sub' }, '…');
        const tile = h('a', { class: 'tile', href: openRule(r), title: nr.note }, c, h('span', { class: 'tile-label' }, nr.name), h('span', { class: 'tile-sub mono' }, formatRule(r)), sub);
        cleanups.push(whenVisible(tile, () => {
          const kind = paintRuleThumb(c, r);
          sub.replaceChildren(h('span', { class: `dot mc-${kind}` }), LIFE_LABEL[kind]);
        }));
        return tile;
      }))));
    return () => cleanups.forEach((f) => f());
  }

  const nb: Nbhd = space;
  const total = spaceSize(nb);
  const cpuScan = async (out: Uint8Array, progress: (d: number) => void, cancelled: () => boolean) => {
    await chunked(total, (i) => { out[i] = CLASSES.findIndex((c) => c.key === classifyRule(ruleFromNumber(i, nb)).kind); }, progress, cancelled);
  };
  let cleanup = () => {};
  let gone = false;
  void getDevice().then((dev) => {
    if (gone) return;
    cleanup = mountSpaceGallery(root, {
      path: 'life/gallery',
      base: { space },
      title: 'Life-like rules',
      total,
      toolbar,
      intro: h('p', { class: 'muted' }, `Every two-state rule for the ${nb === 'vn' ? 'von Neumann (4-cell)' : 'Moore (8-cell)'} neighbourhood, numbered as birth bits + 2^${NBHD_SIZE[nb] + 1} × survival bits, each shown 300 steps after a random soup. Rules with B0 make empty space flash on and off. `, h('a', { href: '#/learn/life' }, 'About Life-like automata')),
      pageSize: 60,
      paint: (c, i) => { paintRuleThumb(c, ruleFromNumber(i, nb)); },
      classify: (i) => classifyCached(ruleFromNumber(i, nb)).kind,
      classes: CLASSES,
      boring: ['dies', 'still', 'periodic'],
      // Sorting all 262,144 Moore rules takes a GPU; without one only the 1,024 von Neumann rules can be scanned.
      scan: dev || nb === 'vn' ? async (out, progress, cancelled) => {
        if (dev) {
          try { await scanLifeOnGpu(dev, nb, out, progress, cancelled); return; } catch (e) { console.warn('GPU scan failed, using the CPU', e); }
        }
        await cpuScan(out, progress, cancelled);
      } : undefined,
      scanOnDemand: nb === 'moore',
      scanKey: `life-${nb}`,
      open: (i) => openRule(ruleFromNumber(i, nb)),
      label: (i) => formatRule(ruleFromNumber(i, nb)),
      aspect: 1,
    }, q);
  });
  return () => { gone = true; cleanup(); };
}
