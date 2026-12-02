import { addBookmark, thumbnail } from '../../bookmarks/store';
import { field, h, toast, whenVisible } from '../../ui/dom';
import { href, replaceQuery } from '../../router';
import { randomSeed, rng } from '../../lib/rng';
import { interestingOnly, pagedSeeds, reroll, seedPageText } from '../../lib/interesting';
import { interestingToggle, rerollToast } from '../../ui/interesting';
import { getDevice } from '../../gpu/device';
import { guideBox } from '../../learn/guide';
import { attachFocus } from '../../ui/focus';
import { setExpander } from '../../ui/expand';
import { termLink } from '../../learn/markup';
import { GpuParticles, tileCounts, ViewState } from './gpu';
import {
  classifyMotion, COLOUR_NAMES, css, DEFAULTS, encodeMatrix, isSymmetric, MAX_COLOURS, motionStats, Motion, neighbours,
  ParticleSim, paramsFromQuery, paramsToQuery, PLParams, PRESETS, radiusFor, randomMatrix, resizeMatrix, symmetrize,
  isInterestingMatrix,
} from './model';

const BG: [number, number, number] = [0.04, 0.05, 0.07];
const BG_CSS = '#0a0d12';
const GPU_N = 8000, GPU_MAX = 60000;
const CPU_N = 1500, CPU_MAX = 4000;

export const MOTION_LABEL: Record<Motion, string> = {
  still: 'Settles down',
  jiggling: 'Jiggles in place',
  moving: 'Keeps moving',
};

// ------------------------------------------------------------- CPU drawing

/** Draws particles with the same view transform as the GPU renderer. */
export function drawParticlesCpu(canvas: HTMLCanvasElement, sim: ParticleSim, v: ViewState, cssW: number, cssH: number): void {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(1, Math.round(cssW * dpr)), hgt = Math.max(1, Math.round(cssH * dpr));
  if (canvas.width !== w || canvas.height !== hgt) { canvas.width = w; canvas.height = hgt; }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = BG_CSS;
  ctx.fillRect(0, 0, w, hgt);
  const base = Math.min(w, hgt) * v.zoom;
  const r = Math.max(0.7, v.dot * dpr);
  const { x, y, type } = sim.p;
  const k = sim.params.k;
  const [tx, ty] = tileCounts(w, hgt, base);
  for (let t = 0; t < k; t++) {
    ctx.fillStyle = css(t);
    ctx.beginPath();
    for (let i = 0; i < x.length; i++) {
      if (type[i] !== t) continue;
      let dx = x[i] - v.cx, dy = y[i] - v.cy;
      dx -= Math.round(dx); dy -= Math.round(dy);
      for (let ox = -tx; ox <= tx; ox++) for (let oy = -ty; oy <= ty; oy++) {
        const sx = w / 2 + (dx + ox) * base, sy = hgt / 2 + (dy + oy) * base;
        if (sx < -r || sy < -r || sx > w + r || sy > hgt + r) continue;
        if (r < 2) ctx.rect(sx - r, sy - r, 2 * r, 2 * r);
        else { ctx.moveTo(sx + r, sy); ctx.arc(sx, sy, r, 0, Math.PI * 2); }
      }
    }
    ctx.fill();
  }
}

export function dotSize(p: PLParams, pixels: number, zoom: number): number {
  return Math.max(1, Math.min(10, pixels * zoom * p.r * 0.07));
}

// ----------------------------------------------------------- matrix editor

const fmt = (v: number) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2).replace(/^0/, '');

function cellColour(v: number): string {
  const a = Math.min(1, Math.abs(v));
  return v >= 0 ? `rgba(34, 197, 94, ${0.12 + 0.75 * a})` : `rgba(239, 68, 68, ${0.12 + 0.75 * a})`;
}

export function describeEntry(i: number, j: number, v: number): string {
  const who = COLOUR_NAMES[i], whom = COLOUR_NAMES[j];
  if (Math.abs(v) < 0.005) return `${who} ignores ${whom} (beyond the short-range push)`;
  const how = Math.abs(v) > 0.66 ? 'strongly' : Math.abs(v) > 0.33 ? '' : 'weakly';
  return i === j
    ? `${who} ${v > 0 ? 'clumps with' : 'spreads away from'} other ${who} ${how}`.replace(/  +/g, ' ').trim()
    : `${who} is ${how} ${v > 0 ? 'pulled towards' : 'pushed away from'} ${whom}`.replace(/  +/g, ' ');
}

/**
 * An editable k×k grid. Row = the colour that feels the force, column = the colour causing it.
 * Drag a cell up/down (or scroll on it) to change it; click to select it for the slider; double-click zeroes it.
 */
export function matrixEditor(get: () => PLParams, onChange: () => void): { el: HTMLElement; render: () => void } {
  let sel: [number, number] = [0, 0];
  const grid = h('div', { class: 'pl-matrix' });
  const slider = h('input', { type: 'range', min: '-1', max: '1', step: '0.01', class: 'wide' });
  const label = h('div', { class: 'pl-sel small' });
  slider.addEventListener('input', () => { set(sel[0], sel[1], Number(slider.value)); });

  const set = (i: number, j: number, v: number) => {
    const p = get();
    p.matrix[i * p.k + j] = Math.round(Math.max(-1, Math.min(1, v)) * 100) / 100;
    render();
    onChange();
  };

  const render = () => {
    const p = get();
    const { k } = p;
    if (sel[0] >= k || sel[1] >= k) sel = [0, 0];
    grid.style.gridTemplateColumns = `18px repeat(${k}, minmax(0, 40px))`;
    const kids: HTMLElement[] = [h('span', { class: 'pl-corner', title: 'Rows feel the force; columns cause it' }, '↓→')];
    for (let j = 0; j < k; j++) kids.push(h('span', { class: 'pl-swatch', style: { background: css(j) }, title: `column: force caused by ${COLOUR_NAMES[j]}` }));
    for (let i = 0; i < k; i++) {
      kids.push(h('span', { class: 'pl-swatch', style: { background: css(i) }, title: `row: force felt by ${COLOUR_NAMES[i]}` }));
      for (let j = 0; j < k; j++) {
        const v = p.matrix[i * k + j];
        const cell = h('button', {
          class: `pl-cell ${sel[0] === i && sel[1] === j ? 'sel' : ''}`,
          style: { background: cellColour(v) },
          title: `${describeEntry(i, j, v)}. Drag up/down or scroll to change; double-click for 0.`,
        }, k <= 6 ? fmt(v) : '');
        let drag: { y: number; v: number; moved: boolean } | null = null;
        cell.addEventListener('pointerdown', (e) => { drag = { y: e.clientY, v, moved: false }; cell.setPointerCapture(e.pointerId); });
        cell.addEventListener('pointermove', (e) => {
          if (!drag) return;
          const dy = drag.y - e.clientY;
          if (Math.abs(dy) > 3) drag.moved = true;
          if (drag.moved) { if (sel[0] !== i || sel[1] !== j) select(i, j); const p2 = get(); p2.matrix[i * k + j] = Math.round(Math.max(-1, Math.min(1, drag.v + dy * 0.01)) * 100) / 100; updateCell(); onChange(); }
        });
        const updateCell = () => {
          const nv = get().matrix[i * k + j];
          cell.style.background = cellColour(nv);
          if (k <= 6) cell.textContent = fmt(nv);
          slider.value = String(nv);
          label.textContent = `${fmt(nv)}: ${describeEntry(i, j, nv)}`;
        };
        cell.addEventListener('pointerup', () => { drag = null; select(i, j); });
        cell.addEventListener('dblclick', () => set(i, j, 0));
        cell.addEventListener('wheel', (e) => { e.preventDefault(); sel = [i, j]; set(i, j, get().matrix[i * k + j] + (e.deltaY < 0 ? 0.05 : -0.05)); }, { passive: false });
        kids.push(cell);
      }
    }
    grid.replaceChildren(...kids);
    showSelection();
  };
  const cellAt = (i: number, j: number) => grid.querySelectorAll('.pl-cell')[i * get().k + j] as HTMLElement | undefined;
  const select = (i: number, j: number) => {
    cellAt(sel[0], sel[1])?.classList.remove('sel');
    sel = [i, j];
    cellAt(i, j)?.classList.add('sel');
    showSelection();
  };
  const showSelection = () => {
    const p = get();
    const v = p.matrix[sel[0] * p.k + sel[1]];
    slider.value = String(v);
    label.replaceChildren(h('span', { class: 'pl-pair' }, h('i', { style: { background: css(sel[0]) } }), '→', h('i', { style: { background: css(sel[1]) } })), ` ${fmt(v)}: ${describeEntry(sel[0], sel[1], v)}`);
  };
  return { el: h('div', {}, grid, label, slider), render };
}

// --------------------------------------------------------------- explorer

export function mountParticleExplorer(root: HTMLElement, q: URLSearchParams): () => void {
  let disposed = false;
  let gpu: GpuParticles | null = null;
  let sim: ParticleSim | null = null; // CPU state (also the source of initial positions for the GPU)
  let maxN = CPU_MAX;
  let p: PLParams = paramsFromQuery(q, CPU_N, GPU_MAX);
  const view: ViewState = { cx: 0.5, cy: 0.5, zoom: 1, dot: 2 };
  let running = true;
  let stepsPerFrame = 1;
  let stepCount = 0;

  const wrap = h('div', { class: 'canvas-wrap pl-wrap' });
  let canvas: HTMLCanvasElement = h('canvas', { class: 'pl-canvas' });
  wrap.append(canvas);
  const stats = h('div', { class: 'stats' });
  const backendLabel = h('span', { class: 'perf' }, 'starting…');
  const motionBox = h('div', { class: 'dim-readout', title: 'Measured from particle velocities every half second' },
    h('a', { class: 'dim-label', href: '#/learn/particle-organisms' }, 'Motion ⓘ'), h('strong', {}, '…'));

  // ---- (re)start
  const restart = () => {
    sim = new ParticleSim({ ...p, matrix: p.matrix });
    stepCount = 0;
    if (gpu) { gpu.setParticles(sim.p); gpu.setParams(p); }
    if (!running) draw();
  };
  const paramsChanged = () => {
    if (sim) sim.params = { ...p };
    gpu?.setParams(p);
    syncUrl();
    updateHints();
  };
  let urlTimer = 0;
  const syncUrl = () => {
    window.clearTimeout(urlTimer);
    urlTimer = window.setTimeout(() => replaceQuery('particle-life', paramsToQuery(p)), 150);
  };

  // ---- matrix
  const editor = matrixEditor(() => p, () => { paramsChanged(); updateSymTag(); presetSel.value = ''; presetNote.textContent = ''; });
  const symTag = h('a', { class: 'tag', href: '#/learn/particle-organisms' });
  const updateSymTag = () => {
    const s = isSymmetric(p.matrix, p.k);
    symTag.textContent = s ? 'symmetric' : 'asymmetric';
    symTag.title = s ? 'Every pull is matched by an equal pull back, so the system settles. Click to learn why.' : 'Some colours feel each other differently: this is what lets clusters move. Click to learn why.';
  };
  const setMatrix = (m: number[]) => { p.matrix = m; editor.render(); paramsChanged(); updateSymTag(); };

  const kInput = h('input', { type: 'number', min: '1', max: String(MAX_COLOURS), value: String(p.k) });
  kInput.addEventListener('change', () => {
    const k = Math.max(1, Math.min(MAX_COLOURS, Math.round(Number(kInput.value)) || p.k));
    kInput.value = String(k);
    if (k === p.k) return;
    p.matrix = resizeMatrix(p.matrix, p.k, k, rng(randomSeed()));
    p.k = k;
    presetSel.value = '';
    editor.render(); updateSymTag(); restart(); paramsChanged();
  });

  // ---- presets
  const presetSel = h('select', {}, h('option', { value: '' }, 'Choose a preset…'), PRESETS.map((pr, i) => h('option', { value: String(i) }, pr.name)));
  const presetNote = h('small', { class: 'hint' });
  const applyPreset = (i: number) => {
    const pr = PRESETS[i];
    if (!pr) return;
    p = { ...p, k: pr.k, matrix: pr.matrix.slice(), r: radiusFor(p.n, pr.neighbours ?? DEFAULTS.neighbours), friction: pr.friction ?? DEFAULTS.friction, force: pr.force ?? DEFAULTS.force, beta: DEFAULTS.beta };
    presetNote.textContent = pr.note;
    kInput.value = String(p.k);
    syncSliders(); editor.render(); updateSymTag(); restart(); paramsChanged();
  };
  presetSel.addEventListener('change', () => applyPreset(Number(presetSel.value)));
  const match = PRESETS.findIndex((pr) => pr.k === p.k && encodeMatrix(pr.matrix) === encodeMatrix(p.matrix));
  if (match >= 0) { presetSel.value = String(match); presetNote.textContent = PRESETS[match].note; }

  // ---- parameter sliders
  type Key = 'r' | 'friction' | 'force' | 'beta';
  const sliders: { key: Key; input: HTMLInputElement; out: HTMLElement; fmt: (v: number) => string }[] = [];
  const slider = (key: Key, min: number, max: number, step: number, show: (v: number) => string) => {
    const input = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(p[key]), class: 'wide' });
    const out = h('span', { class: 'pl-val' }, show(p[key]));
    input.addEventListener('input', () => { p[key] = Number(input.value); out.textContent = show(p[key]); paramsChanged(); });
    sliders.push({ key, input, out, fmt: show });
    return { input, out };
  };
  const syncSliders = () => { for (const s of sliders) { s.input.value = String(p[s.key]); s.out.textContent = s.fmt(p[s.key]); } nInput.value = String(p.n); };
  const rS = slider('r', 0.01, 0.3, 0.001, (v) => v.toFixed(3));
  const fS = slider('friction', 0.005, 0.5, 0.005, (v) => `${v.toFixed(3)} s`);
  const FS = slider('force', 0.5, 40, 0.5, (v) => v.toFixed(1));
  const bS = slider('beta', 0.05, 0.8, 0.01, (v) => v.toFixed(2));
  const nbHint = h('small', { class: 'hint' });
  const updateHints = () => { nbHint.textContent = `≈ ${neighbours(p.n, p.r).toFixed(0)} particles within reach of each one. Behaviour depends on this number more than on the particle count.`; };

  const nInput = h('input', { type: 'number', min: '50', step: '100', value: String(p.n) });
  const keepDensity = h('input', { type: 'checkbox', checked: true });
  nInput.addEventListener('change', () => {
    const n = Math.max(50, Math.min(maxN, Math.round(Number(nInput.value)) || p.n));
    nInput.value = String(n);
    if (keepDensity.checked) { p.r = radiusFor(n, neighbours(p.n, p.r)); }
    p.n = n;
    syncSliders(); restart(); paramsChanged();
  });

  // ---- transport
  const playBtn = h('button', { class: 'btn icon', title: 'Play / pause (space)', onclick: () => togglePlay() }, '⏸');
  const togglePlay = () => { running = !running; playBtn.textContent = running ? '⏸' : '▶'; };
  const speedSel = h('select', { title: 'Simulation steps per animation frame' },
    [1, 2, 4, 8, 16].map((s) => h('option', { value: String(s) }, `${s} step${s > 1 ? 's' : ''}/frame`)));
  speedSel.addEventListener('change', () => { stepsPerFrame = Number(speedSel.value); });
  const transport = h('div', { class: 'player' },
    h('button', { class: 'btn icon', title: 'Restart from the same starting positions', onclick: () => restart() }, '⏮'),
    playBtn,
    h('button', { class: 'btn icon', title: 'One step', onclick: () => { if (running) togglePlay(); advance(1); draw(); } }, '+1'),
    h('button', { class: 'btn', title: 'New random starting positions (same matrix)', onclick: () => { p.seed = randomSeed(); restart(); syncUrl(); } }, 'New start'),
    h('span', { class: 'frame-label pl-steps' }),
    speedSel);

  // ---- bookmarking
  const save = () => {
    const name = prompt('Bookmark name', presetSel.value ? PRESETS[Number(presetSel.value)].name : `Particle Life, ${p.k} colours`);
    if (name === null) return;
    draw(); // render in this task so the WebGPU canvas can be read back
    addBookmark({ category: 'particle-life', title: name || 'Particle Life', query: paramsToQuery(p).toString(), thumb: thumbnail(canvas) });
    toast('Bookmarked');
  };

  const panel = h('aside', { class: 'panel' },
    guideBox({
      intro: 'Each dot is a particle of one colour. Every particle pushes away anything that gets too close, and beyond that is pulled or pushed by nearby particles according to the [[attraction-matrix]]: row = who feels it, column = who causes it. Green cells pull, red cells push. Friction slowly drains speed.',
      tries: [
        { label: 'Chasers: one asymmetric pair makes engines', href: href('particle-life', presetQuery(1)) },
        { label: 'Make the matrix symmetric and watch motion die', href: href('particle-life', presetQuery(3)) },
        { label: 'Snakes: a chain of colours', href: href('particle-life', presetQuery(2)) },
        { label: 'Browse random matrices', href: '#/particle-life/gallery' },
      ],
      learn: [{ label: 'How Particle Life works', topic: 'particle-life' }, { label: 'Where the organisms come from', topic: 'particle-organisms' }],
    }),
    h('section', {}, h('h3', {}, 'Preset'), presetSel, presetNote),
    h('section', {},
      h('h3', {}, termLink('attraction-matrix', 'Attraction matrix'), ' ', symTag),
      field('Colours', kInput),
      editor.el,
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', title: 'Random values in [−1, 1]', onclick: () => {
          presetSel.value = ''; presetNote.textContent = '';
          const r = reroll(() => randomMatrix(p.k, rng(randomSeed())), (m) => isInterestingMatrix(p.k, m), 40, 700);
          rerollToast(r, 'matrix');
          setMatrix(r.value);
        } }, 'Randomize'),
        h('button', { class: 'btn', title: 'Random, but the same in both directions', onclick: () => { presetSel.value = ''; setMatrix(randomMatrix(p.k, rng(randomSeed()), true)); } }, 'Random symmetric'),
        h('button', { class: 'btn', title: 'Average each entry with its mirror image', onclick: () => setMatrix(symmetrize(p.matrix, p.k)) }, 'Make symmetric'),
        h('button', { class: 'btn', title: 'Swap the roles of rows and columns', onclick: () => setMatrix(p.matrix.map((_, x) => p.matrix[(x % p.k) * p.k + Math.floor(x / p.k)])) }, 'Transpose'),
        h('button', { class: 'btn', onclick: () => setMatrix(p.matrix.map(() => 0)) }, 'Zero')),
      h('small', { class: 'hint' }, 'Drag a cell up or down, scroll on it, or select it and use the slider. Double-click sets 0.')),
    h('section', {}, h('h3', {}, 'Parameters'),
      field('Particles', nInput),
      h('label', { class: 'check' }, keepDensity, 'Keep the density when changing the count'),
      field(h('span', {}, termLink('interaction-radius', 'Interaction radius'), ' ', rS.out), rS.input),
      nbHint,
      field(h('span', {}, termLink('friction', 'Friction'), ' (speed half-life) ', fS.out), fS.input, 'Lower = more friction'),
      field(h('span', {}, 'Force strength ', FS.out), FS.input),
      field(h('span', {}, termLink('repulsion-core', 'Repulsion core'), ' ', bS.out), bS.input, 'Fraction of the radius where everything pushes apart')),
    h('section', {}, h('h3', {}, 'View'), h('small', { class: 'hint' }, 'The world wraps around (a torus). Drag to pan, scroll to zoom, double-click to reset the view.')),
  );

  const stage = h('section', { class: 'stage' },
    h('div', { class: 'stage-head' },
      h('div', {}, h('div', { class: 'crumbs' }, 'Particle systems'), h('h2', {}, 'Particle Life'), stats, backendLabel),
      motionBox,
      h('div', { class: 'actions' },
        h('button', { class: 'btn primary', onclick: save }, '★ Bookmark'),
        h('button', { class: 'btn', onclick: () => { replaceQuery('particle-life', paramsToQuery(p)); navigator.clipboard?.writeText(location.href); toast('Link copied'); } }, 'Copy link'),
        h('a', { class: 'btn', href: href('particle-life/gallery', { k: p.k }) }, 'Browse matrices'))),
    transport,
    wrap);
  const explorer = h('div', { class: 'explorer' }, panel, stage);
  root.append(explorer);
  const unfocus = attachFocus(explorer);

  // ---- simulation loop
  const advance = (count: number) => {
    if (gpu) gpu.step(count);
    else if (sim) for (let s = 0; s < count; s++) sim.step();
    stepCount += count;
  };
  const draw = () => {
    const w = canvas.clientWidth, hgt = canvas.clientHeight;
    view.dot = dotSize(p, Math.min(w, hgt), view.zoom);
    if (gpu) gpu.draw(view, BG);
    else if (sim) drawParticlesCpu(canvas, sim, view, w, hgt);
  };

  let raf = 0;
  let lastT = performance.now(), stepsSince = 0, rate = 0, frames = 0;
  const stepsLabel = transport.querySelector('.pl-steps') as HTMLElement;
  const frame = () => {
    raf = requestAnimationFrame(frame);
    if (running) {
      let count = stepsPerFrame;
      // The CPU fallback can't keep up with many steps per frame on big systems.
      if (!gpu && p.n * count > 6000) count = Math.max(1, Math.floor(6000 / p.n));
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
      stats.replaceChildren(
        h('span', {}, `${p.n.toLocaleString()} particles`), h('span', {}, `${p.k} colour${p.k > 1 ? 's' : ''}`),
        h('span', {}, running ? `${Math.round(rate)} steps/s` : 'paused'));
    }
  };
  const measure = async () => {
    let v: { vx: ArrayLike<number>; vy: ArrayLike<number> } | null = null;
    if (gpu) v = await gpu.velocities().catch(() => null);
    else if (sim) v = sim.p;
    if (!v || disposed) return;
    const m = motionStats(v.vx, v.vy);
    const kind = classifyMotion(m.speed, p.r);
    motionBox.replaceChildren(
      h('a', { class: 'dim-label', href: '#/learn/particle-organisms' }, 'Motion ⓘ'),
      h('strong', {}, MOTION_LABEL[kind]),
      h('small', { class: 'muted' }, `mean speed ${(m.speed / p.r).toFixed(2)} radii/s · net drift ${(m.drift / p.r).toFixed(2)}`));
  };

  // ---- pan & zoom on a torus
  let drag: { x: number; y: number } | null = null;
  const attachPointer = (el: HTMLCanvasElement) => {
    el.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; el.setPointerCapture(e.pointerId); });
    el.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const base = Math.min(el.clientWidth, el.clientHeight) * view.zoom;
      view.cx = ((view.cx - (e.clientX - drag.x) / base) % 1 + 1) % 1;
      view.cy = ((view.cy - (e.clientY - drag.y) / base) % 1 + 1) % 1;
      drag = { x: e.clientX, y: e.clientY };
      if (!running) draw();
    });
    el.addEventListener('pointerup', () => { drag = null; });
    el.addEventListener('dblclick', () => { view.cx = 0.5; view.cy = 0.5; view.zoom = 1; });
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const base = Math.min(rect.width, rect.height) * view.zoom;
      const mx = (e.clientX - rect.left - rect.width / 2) / base, my = (e.clientY - rect.top - rect.height / 2) / base;
      const z = Math.max(1, Math.min(12, view.zoom * Math.exp(-e.deltaY * 0.0015)));
      const f = view.zoom / z;
      // keep the world point under the cursor fixed
      view.cx = ((view.cx + mx * (1 - f)) % 1 + 1) % 1;
      view.cy = ((view.cy + my * (1 - f)) % 1 + 1) % 1;
      view.zoom = z;
      if (!running) draw();
    }, { passive: false });
  };
  attachPointer(canvas);

  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input,select,textarea')) return;
    if (e.key === ' ') { e.preventDefault(); togglePlay(); }
  };
  window.addEventListener('keydown', onKey);

  editor.render();
  updateSymTag();
  updateHints();

  void getDevice().then((device) => {
    if (disposed) return;
    if (device) {
      try {
        gpu = new GpuParticles(device, canvas);
        maxN = GPU_MAX;
        backendLabel.textContent = 'Simulation and rendering: WebGPU';
        backendLabel.className = 'perf gpu';
      } catch (e) {
        console.warn('WebGPU particle renderer unavailable, using the CPU', e);
        gpu = null;
        const fresh = h('canvas', { class: 'pl-canvas' });
        canvas.replaceWith(fresh);
        canvas = fresh;
        attachPointer(canvas);
      }
    }
    if (!gpu) {
      backendLabel.textContent = `Simulation: CPU (up to ${CPU_MAX.toLocaleString()} particles; WebGPU unavailable)`;
      backendLabel.className = 'perf cpu';
    }
    // Without an explicit count, pick a size that suits the backend at the same density.
    if (!q.get('n')) {
      const nb = neighbours(p.n, p.r);
      p.n = gpu ? GPU_N : CPU_N;
      if (!q.get('r')) p.r = radiusFor(p.n, nb);
    }
    if (p.n > maxN) { p.r = radiusFor(maxN, neighbours(p.n, p.r)); p.n = maxN; toast(`Reduced to ${maxN} particles for the CPU`); }
    nInput.max = String(maxN);
    syncSliders(); updateHints();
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

/** Query for a preset at the default density. */
export function presetQuery(i: number): Record<string, string> {
  const pr = PRESETS[i];
  const q: Record<string, string> = { k: String(pr.k), m: encodeMatrix(pr.matrix) };
  if (pr.friction) q.f = String(pr.friction);
  if (pr.force) q.F = String(pr.force);
  return q;
}

// ---------------------------------------------------------------- gallery

const PER_PAGE = 24;

export function mountParticleGallery(root: HTMLElement, q: URLSearchParams): () => void {
  let k = Math.max(1, Math.min(6, Number(q.get('k')) || 4));
  let sym = q.get('sym') === '1';
  let page = Math.max(0, Number(q.get('page')) || 0);
  const grid = h('div', { class: 'gallery pl-gallery' });
  const cleanups: (() => void)[] = [];
  let gen = 0;

  const kSel = h('select', {}, [1, 2, 3, 4, 5, 6].map((x) => h('option', { value: String(x) }, `${x} colour${x > 1 ? 's' : ''}`)));
  kSel.value = String(k);
  kSel.addEventListener('change', () => { k = Number(kSel.value); page = 0; render(); });
  const symBox = h('input', { type: 'checkbox', checked: sym });
  symBox.addEventListener('change', () => { sym = symBox.checked; page = 0; render(); });
  const pageLabel = h('span', { class: 'muted' });
  const hiddenLabel = h('span', { class: 'muted' });

  const render = async () => {
    const id = ++gen;
    cleanups.splice(0).forEach((f) => f());
    replaceQuery('particle-life/gallery', new URLSearchParams({ k: String(k), page: String(page), ...(sym ? { sym: '1' } : {}) }));
    pageLabel.textContent = interestingOnly() ? `Page ${page + 1}` : `Matrices ${page * PER_PAGE + 1}–${(page + 1) * PER_PAGE}`;
    const kk = k, symOnly = sym;
    // With "Symmetric only" ticked the symmetry test is skipped and only the quick run decides.
    const test = (n: number) => isInterestingMatrix(kk, randomMatrix(kk, rng(n * 7919 + kk), symOnly), symOnly);
    if (interestingOnly()) grid.replaceChildren(h('p', { class: 'muted' }, 'Looking for matrices that stay in motion…'));
    const res = await pagedSeeds(`pl-${kk}-${symOnly ? 's' : 'a'}`, test, page, PER_PAGE, () => id !== gen, (f) => { hiddenLabel.textContent = `checked ${f.scanned.toLocaleString()} matrices…`; }, 1500);
    if (res.cancelled || id !== gen) return;
    hiddenLabel.textContent = seedPageText(res, 'matrices');
    if (!res.seeds.length) { grid.replaceChildren(h('p', { class: 'muted' }, `None of the first ${res.scanned.toLocaleString()} matrices kept moving. Untick “Interesting only” to see them anyway.`)); return; }
    grid.replaceChildren(...res.seeds.map((n) => {
      const matrix = randomMatrix(k, rng(n * 7919 + k), sym);
      const c = h('canvas', { class: 'thumb pl-thumb', width: 150, height: 150 });
      const sub = h('span', { class: 'tile-sub' }, 'waiting…');
      const tile = h('a', { class: 'tile', href: href('particle-life', { k, m: encodeMatrix(matrix) }), title: 'Open in the explorer' },
        c, h('span', { class: 'tile-label' }, `#${n}`), miniMatrix(matrix, k), sub);
      cleanups.push(whenVisible(tile, () => runThumb(c, sub, k, matrix, () => id !== gen)));
      return tile;
    }));
  };

  root.append(h('div', { class: 'gallery-page' },
    h('div', { class: 'toolbar' },
      h('div', {}, h('div', { class: 'crumbs' }, 'Particle systems › Particle Life'), h('h2', {}, 'Random attraction matrices')),
      field('Colours', kSel),
      h('label', { class: 'check' }, symBox, 'Symmetric only'),
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => { if (page > 0) { page--; render(); } } }, '←'), pageLabel,
        h('button', { class: 'btn', onclick: () => { page++; render(); } }, '→')),
      interestingToggle(() => { page = 0; void render(); }, 'Hide near-symmetric matrices and ones that freeze in a quick run'),
      hiddenLabel,
      h('a', { class: 'btn', href: '#/particle-life' }, 'Explorer')),
    h('p', { class: 'muted legend-line' }, 'Each tile is a small run (500 particles, 600 steps) of one reproducible random matrix, labelled by how it moves at the end. Tick “Symmetric only” and almost everything settles; untick it and many keep moving. Open one to see it at full size; the big run may look different.'),
    grid));
  void render();
  return () => { gen++; cleanups.forEach((f) => f()); };
}

function miniMatrix(m: number[], k: number): HTMLElement {
  return h('span', { class: 'pl-mini', style: { gridTemplateColumns: `repeat(${k}, 8px)` } },
    m.map((v) => h('i', { style: { background: cellColour(v) } })));
}

/** Runs a small CPU simulation in slices so the page stays responsive, drawing as it goes. */
export function runThumb(c: HTMLCanvasElement, sub: HTMLElement, k: number, matrix: number[], cancelled: () => boolean, n = 500, steps = 600): void {
  const sim = new ParticleSim({ k, n, r: radiusFor(n, DEFAULTS.neighbours), friction: DEFAULTS.friction, force: DEFAULTS.force, beta: DEFAULTS.beta, seed: 1, matrix });
  const view: ViewState = { cx: 0.5, cy: 0.5, zoom: 1, dot: 1.3 };
  const size = c.clientWidth || 150;
  const slice = () => {
    if (cancelled() || !c.isConnected) return;
    const until = Math.min(steps, sim.steps + 40);
    while (sim.steps < until) sim.step();
    drawParticlesCpu(c, sim, view, size, size);
    if (sim.steps < steps) { sub.textContent = `step ${sim.steps}`; setTimeout(slice, 0); return; }
    const m = motionStats(sim.p.vx, sim.p.vy);
    const kind = classifyMotion(m.speed, sim.params.r);
    sub.replaceChildren(h('span', { class: `dot pl-${kind}` }), MOTION_LABEL[kind]);
    setExpander(c, (ew, eh) => { const big = h('canvas', {}); drawParticlesCpu(big, sim, { ...view, dot: Math.max(1.5, ew / 300) }, ew, eh); return big; });
  };
  setTimeout(slice, 0);
}

