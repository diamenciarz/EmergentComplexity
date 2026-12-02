import { addBookmark, thumbnail } from '../../bookmarks/store';
import { field, h, toast, whenVisible } from '../../ui/dom';
import { href, replaceQuery } from '../../router';
import { randomSeed, rng } from '../../lib/rng';
import { interestingOnly, pagedSeeds, reroll, seedPageText } from '../../lib/interesting';
import { interestingToggle, rerollToast } from '../../ui/interesting';
import { getDevice } from '../../gpu/device';
import { guideBox } from '../../learn/guide';
import { attachFocus } from '../../ui/focus';
import { termLink } from '../../learn/markup';
import { CREATURES } from './creatures';
import { compile, ExprError } from './expr';
import { GpuConv } from './gpu';
import { plot } from './plot';
import {
  Behaviour, BEHAVIOUR_LABEL, classify, colormapLut, COLORMAPS, ConvSim, creatureParams, decodeCells, fmtNum, growth, InitKind,
  kernelShell, LeniaParams, leniaFromQuery, leniaInit, leniaKernel, leniaRule, leniaToQuery, mean, Mode, NEURAL_PRESETS,
  KERNEL_FAMILIES, KernelFamily, NeuralParams, neuralFromQuery, quickNeuralBehaviour, neuralInit, neuralRule, neuralToQuery, paintDisc, parseRings, peak, randomKernel, Rule, stamp,
} from './model';

const SIZES = [64, 128, 256, 512, 1024];
const DEFAULT_SIZE = { neural: { gpu: 512, cpu: 256 }, lenia: { gpu: 128, cpu: 128 } };
const CPU_MAX = { neural: 512, lenia: 256 };

// ------------------------------------------------------------- CPU drawing

const lutCache = new Map<string, Uint8ClampedArray>();
function lut(id: string): Uint8ClampedArray {
  let l = lutCache.get(id);
  if (!l) { l = colormapLut(id); lutCache.set(id, l); }
  return l;
}

/** Draws an n×n grid into a canvas of n×n pixels (scaled up by CSS). */
export function drawGrid(canvas: HTMLCanvasElement, a: Float32Array, n: number, colormap: string, prev?: Float32Array): void {
  if (canvas.width !== n || canvas.height !== n) { canvas.width = n; canvas.height = n; }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const img = ctx.createImageData(n, n);
  const L = lut(colormap), d = img.data;
  for (let i = 0; i < n * n; i++) {
    const v = prev ? 0.5 * (a[i] + prev[i]) : a[i];
    const k = Math.max(0, Math.min(255, Math.round(v * 255))) * 4;
    d[i * 4] = L[k]; d[i * 4 + 1] = L[k + 1]; d[i * 4 + 2] = L[k + 2]; d[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

// ------------------------------------------------------------ kernel editor

const fmt = (v: number) => (v > 0 ? '' : v < 0 ? '−' : '') + (Math.abs(v) >= 10 ? Math.abs(v).toFixed(0) : Math.abs(v).toFixed(2).replace(/^0(?=\.)/, '').replace(/\.?0+$/, '') || '0');

export function weightColour(v: number, scale = 1): string {
  const a = Math.min(1, Math.abs(v) / scale);
  return v >= 0 ? `rgba(34, 197, 94, ${0.1 + 0.75 * a})` : `rgba(239, 68, 68, ${0.1 + 0.75 * a})`;
}

/** Which cells of a 3×3 kernel share a value under the square's symmetries. */
const SYM_CLASS = [0, 1, 0, 1, 2, 1, 0, 1, 0];
const CELL_NAME = ['corner', 'edge', 'centre'];

export function kernelRange(k: number[]): [number, number] {
  let lo = 0, hi = 0;
  for (const v of k) { if (v < 0) lo += v; else hi += v; }
  return [lo, hi];
}

/**
 * A 3×3 grid of weights. Drag a cell up/down or scroll on it; click to select
 * it for the slider; double-click sets 0. With "keep symmetric" on, all four
 * corners (or all four edges) move together.
 */
export function kernelEditor(get: () => number[], onChange: () => void): { el: HTMLElement; render: () => void; symmetric: () => boolean } {
  let sel = 4;
  const grid = h('div', { class: 'cv-kernel' });
  const slider = h('input', { type: 'range', min: '-2', max: '2', step: '0.01', class: 'wide' });
  const label = h('div', { class: 'small muted cv-sel' });
  const symBox = h('input', { type: 'checkbox', checked: true });
  const range = h('small', { class: 'hint' });
  const symmetric = () => symBox.checked;
  const cells: HTMLButtonElement[] = [];

  const set = (i: number, v: number) => {
    const k = get();
    v = Math.round(Math.max(-20, Math.min(20, v)) * 1000) / 1000;
    if (symBox.checked) { for (let j = 0; j < 9; j++) if (SYM_CLASS[j] === SYM_CLASS[i]) k[j] = v; }
    else k[i] = v;
    update();
    onChange();
  };
  const update = () => {
    const k = get();
    const scale = Math.max(1, ...k.map(Math.abs).filter((v) => v < 5));
    cells.forEach((c, i) => {
      c.textContent = fmt(k[i]);
      c.style.background = weightColour(k[i], scale);
      c.classList.toggle('sel', i === sel);
    });
    slider.value = String(k[sel]);
    const name = symBox.checked ? `every ${CELL_NAME[SYM_CLASS[sel]]}` : `cell (${(sel % 3) - 1}, ${Math.floor(sel / 3) - 1})`;
    label.textContent = `${name}: ${k[sel]}. ${k[sel] > 0 ? 'Brightness here excites the centre cell.' : k[sel] < 0 ? 'Brightness here inhibits the centre cell.' : 'Ignored.'}`;
    const [lo, hi] = kernelRange(k);
    range.textContent = `With every cell between 0 and 1, the weighted sum x lies between ${fmtNum(lo)} and ${fmtNum(hi)}.`;
  };
  for (let i = 0; i < 9; i++) {
    const c = h('button', { class: 'cv-kcell', title: 'Drag up/down or scroll to change; click to select; double-click for 0' });
    let drag: { y: number; v: number; moved: boolean } | null = null;
    c.addEventListener('pointerdown', (e) => { drag = { y: e.clientY, v: get()[i], moved: false }; c.setPointerCapture(e.pointerId); });
    c.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dy = drag.y - e.clientY;
      if (Math.abs(dy) > 3) drag.moved = true;
      if (drag.moved) { sel = i; set(i, drag.v + dy * 0.01); }
    });
    c.addEventListener('pointerup', () => { drag = null; sel = i; update(); });
    c.addEventListener('dblclick', () => set(i, 0));
    c.addEventListener('wheel', (e) => { e.preventDefault(); sel = i; set(i, get()[i] + (e.deltaY < 0 ? 0.05 : -0.05)); }, { passive: false });
    cells.push(c);
  }
  grid.append(...cells);
  slider.addEventListener('input', () => set(sel, Number(slider.value)));
  return {
    el: h('div', {}, grid, label, slider, h('label', { class: 'check' }, symBox, 'Keep symmetric (corners and edges move together)'), range),
    render: update,
    symmetric,
  };
}

// --------------------------------------------------------- activation input

export const ACTIVATIONS: { name: string; src: string }[] = [
  { name: 'Inverse bell (worms)', src: '1 - 2^(-0.6*x^2)' },
  { name: 'Absolute value (waves)', src: 'abs(1.2*x)' },
  { name: 'Inverse bell, wider (mitosis)', src: '1 - 1/(0.9*x^2 + 1)' },
  { name: 'Bell around 3.5 (pathways)', src: '2^(-(x - 3.5)^2)' },
  { name: 'Game of Life', src: '(x == 3) + (x == 11) + (x == 12)' },
  { name: 'Identity (just clamp)', src: 'x' },
  { name: 'Sigmoid', src: 'sigmoid(4*(x - 1))' },
  { name: 'Sine', src: 'abs(sin(2*x))' },
  { name: 'Tanh', src: 'tanh(abs(x))' },
  { name: 'Bell around 0.5', src: 'gauss(x, 0.5, 0.15)' },
];

/** The neural activation function: formula box, quick picks and a live plot of the function over the possible sums. */
function activationInput(get: () => NeuralParams, onChange: () => void): { el: HTMLElement; render: () => void } {
  const input = h('input', { type: 'text', class: 'wide cv-formula', spellcheck: false, value: get().act, title: 'A formula in x, the weighted sum. See the list of functions below.' });
  const err = h('div', { class: 'small bad' });
  const quick = h('select', {}, h('option', { value: '' }, 'Pick a shape…'), ACTIVATIONS.map((a) => h('option', { value: a.src }, a.name)));
  const plotBox = h('div', { class: 'cv-plotbox' });
  const render = () => {
    const p = get();
    if (input.value !== p.act && document.activeElement !== input) input.value = p.act;
    let fn: (x: number) => number;
    try { fn = compile(p.act).fn; } catch { return; }
    const [lo, hi] = kernelRange(p.kernel);
    const x0 = Math.min(lo, -1) - 0.5, x1 = Math.max(hi, 1) + 0.5;
    const isLife = /==/.test(p.act);
    plotBox.replaceChildren(plot((x) => { const v = fn(x); return v >= 0 ? Math.min(1, v) : 0; }, {
      x0: isLife ? 0 : x0, x1: isLife ? 17 : x1, y0: 0, y1: 1, xLabel: 'x (weighted sum)', yLabel: 'new value',
      band: [lo, hi], bandLabel: 'Sums the kernel can produce', integers: isLife,
    }));
  };
  input.addEventListener('input', () => {
    try {
      compile(input.value);
      input.classList.remove('invalid');
      err.textContent = '';
      get().act = input.value.trim();
      quick.value = '';
      render();
      onChange();
    } catch (e) {
      input.classList.add('invalid');
      err.textContent = e instanceof ExprError ? `${e.message} (at character ${e.pos + 1})` : String(e);
    }
  });
  quick.addEventListener('change', () => {
    if (!quick.value) return;
    get().act = quick.value;
    input.value = quick.value;
    input.classList.remove('invalid');
    err.textContent = '';
    render();
    onChange();
  });
  return {
    el: h('div', {}, input, err, quick, plotBox,
      h('small', { class: 'hint' }, 'The result is clamped to [0, 1]. Use x, numbers, + − * / ^, comparisons (== < > give 1 or 0) and abs exp sqrt sin cos tan tanh log floor sign sigmoid min max pow step clamp gauss(x, centre, width).')),
    render,
  };
}

// ---------------------------------------------------------------- explorer

const NAMES: Record<Mode, { cat: string; title: string; crumbs: string; learn: string }> = {
  neural: { cat: 'conv', title: 'Convolution automata', crumbs: 'Cellular automata › Two-dimensional › Continuous', learn: 'convolution' },
  lenia: { cat: 'lenia', title: 'Lenia', crumbs: 'Cellular automata › Two-dimensional › Continuous', learn: 'lenia' },
};

export function mountConvExplorer(root: HTMLElement, q: URLSearchParams, mode: Mode): () => void {
  const names = NAMES[mode];
  let disposed = false;
  let gpu: GpuConv | null = null;
  let device: GPUDevice | null = null;
  let sim: ConvSim | null = null;
  const np: NeuralParams = neuralFromQuery(q);
  const lp: LeniaParams = leniaFromQuery(q);
  const P = () => (mode === 'neural' ? np : lp);
  let n = P().size || 256;
  let running = true;
  let stepsPerFrame = 1;
  let stepCount = 0;
  let blend = mode === 'neural' ? q.get('blend') !== '0' : q.get('blend') === '1';

  const wrap = h('div', { class: 'canvas-wrap cv-wrap' });
  let canvas: HTMLCanvasElement = h('canvas', { class: 'cv-canvas' });
  wrap.append(canvas);
  const stats = h('div', { class: 'stats' });
  const backendLabel = h('span', { class: 'perf' }, 'starting…');
  const readout = h('div', { class: 'dim-readout', title: 'Measured from the grid twice a second' },
    h('a', { class: 'dim-label', href: `#/learn/${names.learn}` }, 'Behaviour ⓘ'), h('strong', {}, '…'));

  const rule = (): Rule => (mode === 'neural' ? neuralRule(np) : leniaRule(lp));
  const query = () => {
    const qq = mode === 'neural' ? neuralToQuery(np) : leniaToQuery(lp);
    if (blend !== (mode === 'neural')) qq.set('blend', blend ? '1' : '0');
    return qq;
  };
  let urlTimer = 0;
  const syncUrl = () => {
    window.clearTimeout(urlTimer);
    urlTimer = window.setTimeout(() => replaceQuery(names.cat, query()), 150);
  };

  // ---- (re)start and rule changes
  const restart = () => {
    const a = new Float32Array(n * n);
    if (mode === 'neural') neuralInit(a, n, np); else leniaInit(a, n, lp);
    stepCount = 0;
    lastRead = null;
    if (gpu) {
      if (gpu.n !== n) { gpu.destroy(); gpu = new GpuConv(device!, canvas, n); }
      gpu.setRule(rule());
      gpu.setState(a);
    } else {
      sim = new ConvSim(n, rule());
      sim.a.set(a);
      prevFrame = null;
    }
    draw();
  };
  const ruleChanged = () => {
    const r = rule();
    if (gpu) gpu.setRule(r); else sim?.setRule(r);
    syncUrl();
    if (!running) draw();
  };

  // ---- transport
  const playBtn = h('button', { class: 'btn icon', title: 'Play / pause (space)', onclick: () => togglePlay() }, '⏸');
  const togglePlay = () => { running = !running; playBtn.textContent = running ? '⏸' : '▶'; };
  const speedSel = h('select', { title: 'Simulation steps per animation frame' }, [1, 2, 4, 8, 16].map((s) => h('option', { value: String(s) }, `${s} step${s > 1 ? 's' : ''}/frame`)));
  speedSel.addEventListener('change', () => { stepsPerFrame = Number(speedSel.value); });
  const stepsLabel = h('span', { class: 'frame-label cv-steps' });
  const transport = h('div', { class: 'player' },
    h('button', { class: 'btn icon', title: 'Restart from the same starting grid', onclick: () => restart() }, '⏮'),
    playBtn,
    h('button', { class: 'btn icon', title: 'One step', onclick: () => { if (running) togglePlay(); advance(1); draw(); } }, '+1'),
    h('button', { class: 'btn', title: 'New random start (same rule)', onclick: () => { P().seed = randomSeed(); restart(); syncUrl(); } }, 'New start'),
    stepsLabel, speedSel);

  // ---- mode-specific panel
  const panelSections = mode === 'neural' ? neuralPanel() : leniaPanel();

  // ---- world settings shared by both
  const sizeSel = h('select', {});
  const cmSel = h('select', {}, Object.entries(COLORMAPS).map(([id, c]) => h('option', { value: id }, c.name)));
  cmSel.value = P().colormap;
  cmSel.addEventListener('change', () => { P().colormap = cmSel.value; syncUrl(); if (!running) draw(); });
  sizeSel.addEventListener('change', () => { n = Number(sizeSel.value); P().size = n; restart(); syncUrl(); });
  const blendBox = h('input', { type: 'checkbox', checked: blend });
  blendBox.addEventListener('change', () => { blend = blendBox.checked; syncUrl(); if (!running) draw(); });
  const brushSel = h('select', {}, h('option', { value: 'draw' }, 'Draw'), h('option', { value: 'erase' }, 'Erase'),
    mode === 'lenia' ? h('option', { value: 'creature' }, 'Drop the creature') : null);
  if (mode === 'lenia') brushSel.value = 'creature';
  const brushSize = h('input', { type: 'range', min: '1', max: '40', step: '1', value: mode === 'neural' ? '4' : '8', class: 'wide' });

  const save = () => {
    const pr = mode === 'neural' ? NEURAL_PRESETS.find((x) => x.act === np.act && x.kernel.every((v, i) => v === np.kernel[i]))?.name : CREATURES.find((c) => c.id === lp.init)?.name;
    const name = prompt('Bookmark name', pr ?? names.title);
    if (name === null) return;
    draw(); // render in this task so the WebGPU canvas can be read back
    addBookmark({ category: names.cat, title: name || names.title, query: query().toString(), thumb: thumbnail(canvas) });
    toast('Bookmarked');
  };

  const panel = h('aside', { class: 'panel' },
    ...panelSections.sections,
    h('section', {}, h('h3', {}, 'World'),
      field('Grid size', sizeSel, 'Cells per side. The grid wraps around (a torus).'),
      field('Colours', cmSel),
      h('label', { class: 'check', title: 'Shows the average of the last two steps, which hides the every-other-step flicker many kernels have' }, blendBox, 'Blend the last two steps (hides flicker)'),
      field('Brush', brushSel, mode === 'lenia' ? 'Click the grid to drop a creature, or draw and erase by dragging. Shift-drag always erases.' : 'Drag on the grid to draw or erase. Shift-drag always erases.'),
      field('Brush size', brushSize)));

  const stage = h('section', { class: 'stage' },
    h('div', { class: 'stage-head' },
      h('div', {}, h('div', { class: 'crumbs' }, names.crumbs), h('h2', {}, names.title), stats, backendLabel),
      readout,
      h('div', { class: 'actions' },
        h('button', { class: 'btn primary', onclick: save }, '★ Bookmark'),
        h('button', { class: 'btn', onclick: () => { replaceQuery(names.cat, query()); navigator.clipboard?.writeText(location.href); toast('Link copied'); } }, 'Copy link'),
        h('a', { class: 'btn', href: `#/${names.cat}/gallery` }, mode === 'neural' ? 'Browse kernels' : 'All creatures'))),
    transport,
    wrap);
  const explorer = h('div', { class: 'explorer' }, panel, stage);
  root.append(explorer);
  const unfocus = attachFocus(explorer);

  // ---- loop
  let prevFrame: Float32Array | null = null;
  let cpuMsPerStep = 1;
  const advance = (count: number) => {
    if (gpu) gpu.step(count);
    else if (sim) {
      const t0 = performance.now();
      for (let s = 0; s < count; s++) {
        if (s === count - 1 && blend) prevFrame = sim.a.slice();
        sim.step();
      }
      cpuMsPerStep = 0.8 * cpuMsPerStep + 0.2 * ((performance.now() - t0) / count);
    }
    stepCount += count;
  };
  const draw = () => {
    if (gpu) gpu.draw(P().colormap, blend);
    else if (sim) drawGrid(canvas, sim.a, n, P().colormap, blend && prevFrame ? prevFrame : undefined);
  };

  let raf = 0;
  let lastT = performance.now(), stepsSince = 0, rate = 0, frames = 0;
  const frame = () => {
    raf = requestAnimationFrame(frame);
    if (running) {
      let count = stepsPerFrame;
      // Keep the CPU fallback responsive: about 25 ms of simulation per frame at most.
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

  // Behaviour readout: mass, and how much changed since the last reading.
  let lastRead: Float32Array | null = null;
  let measuring = false;
  const measure = async () => {
    if (measuring) return;
    measuring = true;
    let a: Float32Array | null = null;
    try { a = gpu ? await gpu.read() : sim ? sim.a.slice() : null; } catch { a = null; }
    measuring = false;
    if (!a || disposed) return;
    const m = mean(a);
    let change = 1;
    if (lastRead && lastRead.length === a.length) { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - lastRead[i]); change = s / a.length; }
    lastRead = a;
    const kind: Behaviour = classify(m, change, peak(a));
    readout.replaceChildren(
      h('a', { class: 'dim-label', href: `#/learn/${names.learn}` }, 'Behaviour ⓘ'),
      h('strong', {}, BEHAVIOUR_LABEL[kind]),
      h('small', { class: 'muted' }, `mass ${(m * 100).toFixed(1)}% · change ${(change * 100).toFixed(2)}% per reading`));
  };

  // ---- brush
  const cellAt = (e: PointerEvent): [number, number] => {
    const r = canvas.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * n, ((e.clientY - r.top) / r.height) * n];
  };
  const paintAt = (x: number, y: number, erase: boolean) => {
    const rad = Number(brushSize.value) * Math.max(1, n / 256);
    const v = erase ? 0 : 1;
    if (gpu) gpu.paint(x, y, rad, v);
    else if (sim) paintDisc(sim.a, n, x, y, rad, v);
    if (!running) draw();
  };
  const dropCreature = (x: number, y: number) => {
    const c = CREATURES.find((cc) => cc.id === lp.init) ?? CREATURES[0];
    const scale = lp.R / c.R;
    if (gpu) {
      void gpu.read().then((a) => { stamp(a, n, decodeCells(c.cells), x, y, scale, Math.floor(Math.random() * 4)); gpu?.setState(a); if (!running) draw(); });
    } else if (sim) { stamp(sim.a, n, decodeCells(c.cells), x, y, scale, Math.floor(Math.random() * 4)); if (!running) draw(); }
  };
  let painting: { erase: boolean } | null = null;
  const attachPointer = (el: HTMLCanvasElement) => {
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('pointerdown', (e) => {
      const [x, y] = cellAt(e);
      const erase = e.shiftKey || e.button === 2 || brushSel.value === 'erase';
      if (brushSel.value === 'creature' && !erase) { dropCreature(x, y); return; }
      painting = { erase };
      el.setPointerCapture(e.pointerId);
      paintAt(x, y, erase);
    });
    el.addEventListener('pointermove', (e) => { if (painting) { const [x, y] = cellAt(e); paintAt(x, y, painting.erase); } });
    el.addEventListener('pointerup', () => { painting = null; });
  };
  attachPointer(canvas);

  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input,select,textarea')) return;
    if (e.key === ' ') { e.preventDefault(); togglePlay(); }
  };
  window.addEventListener('keydown', onKey);
  panelSections.render();

  void getDevice().then((dev) => {
    if (disposed) return;
    const backend = dev ? 'gpu' : 'cpu';
    if (!P().size) n = DEFAULT_SIZE[mode][backend];
    if (dev) {
      try {
        device = dev;
        gpu = new GpuConv(dev, canvas, n);
        backendLabel.textContent = 'Simulation and rendering: WebGPU';
        backendLabel.className = 'perf gpu';
      } catch (e) {
        console.warn('WebGPU convolution renderer unavailable, using the CPU', e);
        gpu = null;
        const fresh = h('canvas', { class: 'cv-canvas' });
        canvas.replaceWith(fresh);
        canvas = fresh;
        attachPointer(canvas);
      }
    }
    if (!gpu) {
      if (n > CPU_MAX[mode]) { n = CPU_MAX[mode]; toast(`Reduced to ${n}×${n} for the CPU`); }
      backendLabel.textContent = `Simulation: CPU (up to ${CPU_MAX[mode]}×${CPU_MAX[mode]}; WebGPU unavailable)`;
      backendLabel.className = 'perf cpu';
      canvas.classList.add('pixelated');
    }
    const max = gpu ? 1024 : CPU_MAX[mode];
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

  // ------------------------------------------------------ neural panel
  function neuralPanel(): { sections: HTMLElement[]; render: () => void } {
    const presetSel = h('select', {}, h('option', { value: '' }, 'Choose a preset…'), NEURAL_PRESETS.map((pr, i) => h('option', { value: String(i) }, pr.name)));
    const presetNote = h('small', { class: 'hint' });
    const clearPreset = () => { presetSel.value = ''; presetNote.textContent = ''; };
    const editor = kernelEditor(() => np.kernel, () => { clearPreset(); act.render(); ruleChanged(); });
    const act = activationInput(() => np, () => { clearPreset(); ruleChanged(); });
    const initSel = h('select', {}, h('option', { value: 'noise' }, 'Random noise (every cell 0 to 1)'), h('option', { value: 'binary' }, 'Random black and white'), h('option', { value: 'blob' }, 'One noisy disc in the middle'));
    initSel.value = np.init;
    const density = h('input', { type: 'range', min: '0.02', max: '0.98', step: '0.01', value: String(np.density), class: 'wide' });
    const densityField = field('Density of white cells', density);
    const showDensity = () => { densityField.style.display = np.init === 'binary' ? '' : 'none'; };
    initSel.addEventListener('change', () => { np.init = initSel.value as InitKind; showDensity(); restart(); syncUrl(); });
    density.addEventListener('change', () => { np.density = Number(density.value); restart(); syncUrl(); });

    const applyPreset = (i: number) => {
      const pr = NEURAL_PRESETS[i];
      if (!pr) return;
      np.kernel = pr.kernel.slice();
      np.act = pr.act;
      np.init = pr.init ?? 'noise';
      np.density = pr.density ?? 0.5;
      np.colormap = pr.colormap;
      cmSel.value = pr.colormap;
      initSel.value = np.init; density.value = String(np.density); showDensity();
      presetNote.textContent = pr.note;
      editor.render(); act.render();
      ruleChanged(); restart();
    };
    presetSel.addEventListener('change', () => applyPreset(Number(presetSel.value)));
    const match = NEURAL_PRESETS.findIndex((pr) => pr.act === np.act && pr.kernel.every((v, i) => Math.abs(v - np.kernel[i]) < 1e-6));
    if (match >= 0) { presetSel.value = String(match); presetNote.textContent = NEURAL_PRESETS[match].note; }

    const setKernel = (k: number[]) => { np.kernel = k; clearPreset(); editor.render(); act.render(); ruleChanged(); };
    /** A random kernel from `family`, re-rolled until it keeps changing with the current activation (when "Interesting only" is on). */
    const randomInteresting = (family: KernelFamily) => {
      const r = reroll(() => randomKernel(rng(randomSeed()), family), (k) => {
        try { return quickNeuralBehaviour(k, np.act, np.seed) === 'active'; } catch { return true; }
      }, 200, 700);
      rerollToast(r, 'kernel');
      setKernel(r.value);
    };
    return {
      render: () => { editor.render(); act.render(); showDensity(); },
      sections: [
        guideBox({
          intro: 'Every cell holds a brightness between 0 and 1. Each step, every cell takes a weighted sum of its 3×3 neighbourhood using the [[kernel]] (green weights add, red weights subtract), then feeds that sum x through the [[activation-function]] to get its new brightness. That is a [[convolution]] followed by an activation, the same two operations a layer of a neural network does.',
          tries: [
            { label: 'Worms: then make the centre weight positive', href: href('conv', presetQuery(0)) },
            { label: 'Game of Life, written as a convolution', href: href('conv', presetQuery(5)) },
            { label: 'Mitosis: cells that divide', href: href('conv', presetQuery(2)) },
            { label: 'Browse random kernels', href: '#/conv/gallery' },
          ],
          learn: [{ label: 'Convolution, kernels and activations', topic: 'convolution' }, { label: 'Lenia', topic: 'lenia' }],
        }),
        h('section', {}, h('h3', {}, 'Preset'), presetSel, presetNote),
        h('section', {}, h('h3', {}, termLink('kernel', 'Kernel'), ' (3 × 3 weights)'), editor.el,
          h('div', { class: 'row' },
            h('button', { class: 'btn primary', title: 'Corners and edges of opposite sign, like most presets: the likeliest to stay alive', onclick: () => randomInteresting('opposite') }, 'Random'),
            h('button', { class: 'btn', title: 'Random weights in [−1, 1] with the symmetry of a square', onclick: () => randomInteresting('symmetric') }, 'Random symmetric'),
            h('button', { class: 'btn', title: 'Nine independent random weights', onclick: () => randomInteresting('any') }, 'Random, no symmetry'),
            h('button', { class: 'btn', title: 'Flip the sign of every weight', onclick: () => setKernel(np.kernel.map((v) => -v)) }, 'Negate'))),
        h('section', {}, h('h3', {}, termLink('activation-function', 'Activation'), ' new value = f(x)'), act.el),
        h('section', {}, h('h3', {}, 'Start'), field('Starting grid', initSel), densityField),
      ],
    };
  }

  // ------------------------------------------------------- Lenia panel
  function leniaPanel(): { sections: HTMLElement[]; render: () => void } {
    const creatureSel = h('select', {}, CREATURES.map((c) => h('option', { value: c.id }, c.name)), h('option', { value: 'soup' }, 'Random soup (keeps the current rule)'));
    creatureSel.value = lp.init;
    const creatureNote = h('small', { class: 'hint' });
    const copies = h('input', { type: 'number', min: '1', max: '20', value: String(lp.copies) });
    const sliders: { key: 'R' | 'T' | 'mu' | 'sigma'; input: HTMLInputElement; out: HTMLElement; show: (v: number) => string }[] = [];
    const slider = (key: 'R' | 'T' | 'mu' | 'sigma', min: number, max: number, step: number, show: (v: number) => string) => {
      const input = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(lp[key]), class: 'wide' });
      const out = h('span', { class: 'pl-val' }, show(lp[key]));
      input.addEventListener('input', () => { lp[key] = Number(input.value); out.textContent = show(lp[key]); plots(); ruleChanged(); });
      sliders.push({ key, input, out, show });
      return { input, out };
    };
    const rS = slider('R', 3, 30, 1, (v) => String(v));
    const tS = slider('T', 1, 50, 1, (v) => `${v} (dt = ${fmtNum(1 / v)})`);
    const mS = slider('mu', 0.01, 0.6, 0.001, (v) => v.toFixed(3));
    const sS = slider('sigma', 0.001, 0.12, 0.0005, (v) => v.toFixed(4));
    const rings = h('input', { type: 'text', value: lp.rings, class: 'cv-formula', title: 'Height of each ring, inner to outer, e.g. 1/2,1,2/3' });
    rings.addEventListener('input', () => {
      if (parseRings(rings.value)) { rings.classList.remove('invalid'); lp.rings = rings.value.trim(); plots(); ruleChanged(); }
      else rings.classList.add('invalid');
    });
    const kernelBox = h('div', { class: 'cv-lenia-kernel' });
    const growthBox = h('div', { class: 'cv-plotbox' });
    const plots = () => {
      const rr = parseRings(lp.rings) ?? [1];
      const kc = h('canvas', { class: 'cv-kimg pixelated', title: 'The kernel: how much each cell in the neighbourhood counts' });
      const k = leniaKernel(lp.R, rr);
      const max = Math.max(...k.grid);
      drawGrid(kc, k.grid.map((v) => v / max), k.size, 'viridis');
      kernelBox.replaceChildren(kc, plot((d) => kernelShell(d, rr), { x0: 0, x1: 1, y0: 0, y1: 1, width: 180, height: 110, xLabel: 'distance / R', yLabel: 'weight' }));
      growthBox.replaceChildren(plot((u) => growth(u, lp.mu, lp.sigma), { x0: 0, x1: Math.min(1, Math.max(0.5, lp.mu * 2.5)), y0: -1, y1: 1, xLabel: 'u (weighted average)', yLabel: 'growth', marks: [{ x: lp.mu, label: 'μ' }] }));
    };
    const syncSliders = () => { for (const s of sliders) { s.input.value = String(lp[s.key]); s.out.textContent = s.show(lp[s.key]); } rings.value = lp.rings; rings.classList.remove('invalid'); };
    const noteFor = () => {
      const c = CREATURES.find((x) => x.id === lp.init);
      creatureNote.textContent = c ? `${c.latin}. ${c.note}` : 'Random patches of noise. With most rules they die out or explode into a labyrinth of stripes; creatures usually need the right starting shape.';
    };
    creatureSel.addEventListener('change', () => {
      const c = CREATURES.find((x) => x.id === creatureSel.value);
      if (c) Object.assign(lp, creatureParams(c)); else lp.init = 'soup';
      syncSliders(); plots(); noteFor(); ruleChanged(); restart();
    });
    copies.addEventListener('change', () => { lp.copies = Math.max(1, Math.min(20, Math.round(Number(copies.value)) || 1)); copies.value = String(lp.copies); restart(); syncUrl(); });
    return {
      render: () => { plots(); noteFor(); },
      sections: [
        guideBox({
          intro: '[[lenia|Lenia]] is the Game of Life made smooth. Each cell takes a weighted average u of a large disc around it using a ring-shaped [[kernel]], then grows or shrinks by a small step depending on how close u is to the sweet spot μ (the [[growth-function]]). Values, space and time are all (nearly) continuous, and the creatures that live here move like microorganisms.',
          tries: [
            { label: 'Orbium: raise μ to 0.16 and it starves; lower it to 0.12 and it explodes', href: href('lenia', { init: 'orbium' }) },
            { label: 'Gyrorbium: a glider that turns', href: href('lenia', { init: 'gyrorbium' }) },
            { label: 'Five Orbia colliding', href: href('lenia', { init: 'orbium', c: 5, seed: 7 }) },
            { label: 'Hydrogeminium: a three-ring kernel', href: href('lenia', { init: 'hydrogeminium' }) },
          ],
          learn: [{ label: 'How Lenia works', topic: 'lenia' }, { label: 'Convolution and kernels', topic: 'convolution' }],
        }),
        h('section', {}, h('h3', {}, 'Creature'), creatureSel, creatureNote, field('Copies', copies, 'Extra copies go to random places, turned at random.')),
        h('section', {}, h('h3', {}, termLink('kernel', 'Kernel'), ' (who counts as a neighbour)'),
          field(h('span', {}, termLink('kernel-radius', 'Radius R'), ' ', rS.out), rS.input, 'Restart to rescale the creature to a new radius.'),
          field('Ring heights', rings, 'One number per ring, inner to outer. “1” is a single ring.'),
          kernelBox),
        h('section', {}, h('h3', {}, termLink('growth-function', 'Growth'), ' (how cells respond)'),
          field(h('span', {}, 'Centre μ ', mS.out), mS.input, 'The neighbourhood average that makes a cell grow fastest'),
          field(h('span', {}, 'Width σ ', sS.out), sS.input, 'How picky cells are about that average'),
          growthBox,
          field(h('span', {}, termLink('time-step', 'Time resolution T'), ' ', tS.out), tS.input, 'Each step adds growth / T, so a bigger T means smaller, smoother steps')),
      ],
    };
  }
}

/** Query that opens a neural preset. */
export function presetQuery(i: number): Record<string, string> {
  const pr = NEURAL_PRESETS[i];
  const q: Record<string, string> = { k: pr.kernel.map(fmtNum).join(','), a: pr.act, cm: pr.colormap };
  if (pr.init && pr.init !== 'noise') q.init = pr.init;
  if (pr.density) q.d = String(pr.density);
  return q;
}

// ---------------------------------------------------------------- galleries

const PER_PAGE = 24;

/** Random symmetric kernels with one activation, each run for a moment on the CPU. */
export function mountConvGallery(root: HTMLElement, q: URLSearchParams): () => void {
  let actIdx = q.get('act') === null ? 2 : Math.max(0, Math.min(ACTIVATIONS.length - 1, Number(q.get('act')) || 0));
  let family: KernelFamily = (Object.keys(KERNEL_FAMILIES) as KernelFamily[]).find((f) => f === q.get('kind')) ?? 'opposite';
  let page = Math.max(0, Number(q.get('page')) || 0);
  const grid = h('div', { class: 'gallery cv-gallery' });
  const cleanups: (() => void)[] = [];
  let gen = 0;
  const actSel = h('select', {}, ACTIVATIONS.map((a, i) => h('option', { value: String(i) }, a.name)));
  actSel.value = String(actIdx);
  actSel.addEventListener('change', () => { actIdx = Number(actSel.value); page = 0; render(); });
  const famSel = h('select', {}, Object.entries(KERNEL_FAMILIES).map(([id, label]) => h('option', { value: id }, label)));
  famSel.value = family;
  famSel.addEventListener('change', () => { family = famSel.value as KernelFamily; page = 0; render(); });
  const pageLabel = h('span', { class: 'muted' });
  const hiddenLabel = h('span', { class: 'muted' });

  const render = async () => {
    const id = ++gen;
    cleanups.splice(0).forEach((f) => f());
    replaceQuery('conv/gallery', new URLSearchParams({ act: String(actIdx), kind: family, page: String(page) }));
    pageLabel.textContent = interestingOnly() ? `Page ${page + 1}` : `Kernels ${page * PER_PAGE + 1}–${(page + 1) * PER_PAGE}`;
    const act = ACTIVATIONS[actIdx].src;
    const fam = family;
    const test = (num: number) => quickNeuralBehaviour(randomKernel(rng(num * 7919), fam), act, num) === 'active';
    if (interestingOnly()) grid.replaceChildren(h('p', { class: 'muted' }, 'Looking for kernels that keep changing…'));
    const res = await pagedSeeds(`conv-${actIdx}-${fam}`, test, page, PER_PAGE, () => id !== gen, (f) => { hiddenLabel.textContent = `checked ${f.scanned.toLocaleString()} kernels…`; }, 3000);
    if (res.cancelled || id !== gen) return;
    hiddenLabel.textContent = seedPageText(res, 'kernels');
    if (!res.seeds.length) { grid.replaceChildren(h('p', { class: 'muted' }, `None of the first ${res.scanned.toLocaleString()} kernels keeps changing with this activation. Try another activation or kernel family, or untick “Interesting only”.`)); return; }
    grid.replaceChildren(...res.seeds.map((num) => {
      const kernel = randomKernel(rng(num * 7919), family);
      const c = h('canvas', { class: 'thumb cv-thumb pixelated', width: 96, height: 96 });
      const sub = h('span', { class: 'tile-sub' }, 'waiting…');
      const tile = h('a', { class: 'tile', href: href('conv', { k: kernel.map(fmtNum).join(','), a: act, seed: num }), title: 'Open in the explorer' },
        c, h('span', { class: 'tile-label' }, `#${num}`), miniKernel(kernel), sub);
      cleanups.push(whenVisible(tile, () => runThumb(c, sub, neuralRule({ kernel, act }), (a, n) => neuralInit(a, n, { init: 'noise', density: 0.5, seed: num }), 'ocean', () => id !== gen)));
      return tile;
    }));
  };

  root.append(h('div', { class: 'gallery-page' },
    h('div', { class: 'toolbar' },
      h('div', {}, h('div', { class: 'crumbs' }, 'Cellular automata › Continuous › Convolution automata'), h('h2', {}, 'Random kernels')),
      field('Activation', actSel),
      field('Kernels', famSel),
      h('div', { class: 'row' },
        h('button', { class: 'btn', onclick: () => { if (page > 0) { page--; render(); } } }, '←'), pageLabel,
        h('button', { class: 'btn', onclick: () => { page++; render(); } }, '→')),
      interestingToggle(() => { page = 0; void render(); }, 'Hide kernels that die out, fill up or freeze (checked with a quick 48×48 run)'),
      hiddenLabel,
      h('a', { class: 'btn', href: '#/conv' }, 'Explorer')),
    h('p', { class: 'muted legend-line' }, 'Each tile is one reproducible random 3×3 kernel run for 200 steps on a 96×96 grid from noise, with the activation chosen above, and labelled by what it is doing at the end. Most random kernels die out, fill up or boil as noise; the interesting ones are rare, as in every rule space in this app. Change the activation and the same kernels behave completely differently. Open one to see it at full size.'),
    grid));
  void render();
  return () => { gen++; cleanups.forEach((f) => f()); };
}

/** The Lenia creatures, each running in its own small world. */
export function mountLeniaGallery(root: HTMLElement): () => void {
  let live = true;
  const tiles = CREATURES.map((c) => {
    const p = { ...leniaFromQuery(new URLSearchParams({ init: c.id })) };
    const size = c.R > 15 ? 128 : 64;
    const cv = h('canvas', { class: 'thumb cv-thumb pixelated', width: size, height: size });
    const sub = h('span', { class: 'tile-sub' }, `R ${c.R} · μ ${c.m} · σ ${c.s} · rings ${c.b}`);
    const tile = h('a', { class: 'tile', href: href('lenia', { init: c.id }), title: c.note },
      cv, h('span', { class: 'tile-label' }, c.name), h('span', { class: 'tile-sub' }, h('i', {}, c.latin)), sub);
    const stop = whenVisible(tile, () => {
      const sim = new ConvSim(size, leniaRule(p));
      leniaInit(sim.a, size, p);
      const tick = () => {
        if (!live || !cv.isConnected) return;
        sim.step();
        drawGrid(cv, sim.a, size, 'viridis');
        setTimeout(tick, 30);
      };
      tick();
    });
    return { tile, stop };
  });
  root.append(h('div', { class: 'gallery-page' },
    h('div', { class: 'toolbar' },
      h('div', {}, h('div', { class: 'crumbs' }, 'Cellular automata › Continuous › Lenia'), h('h2', {}, 'Creatures')),
      h('a', { class: 'btn', href: '#/lenia' }, 'Explorer')),
    h('p', { class: 'muted legend-line' }, 'Each creature only survives with its own kernel and growth parameters, shown under its name. Creatures and parameters come from Bert Chan’s catalogue of Lenia species.'),
    h('div', { class: 'gallery cv-gallery' }, tiles.map((t) => t.tile))));
  return () => { live = false; tiles.forEach((t) => t.stop()); };
}

function miniKernel(k: number[]): HTMLElement {
  return h('span', { class: 'cv-mini' }, k.map((v) => h('i', { style: { background: weightColour(v) }, title: String(v) })));
}

/** Runs a small CPU simulation in slices, drawing as it goes, then labels what it does. */
export function runThumb(c: HTMLCanvasElement, sub: HTMLElement, rule: Rule, init: (a: Float32Array, n: number) => void, colormap: string, cancelled: () => boolean, n = 96, steps = 200): void {
  const sim = new ConvSim(n, rule);
  init(sim.a, n);
  const slice = () => {
    if (cancelled() || !c.isConnected) return;
    const until = Math.min(steps, sim.steps + 25);
    let prev = sim.a;
    while (sim.steps < until) { prev = sim.a.slice(); sim.step(); }
    drawGrid(c, sim.a, n, colormap, prev);
    if (sim.steps < steps) { sub.textContent = `step ${sim.steps}`; setTimeout(slice, 0); return; }
    // Compare with two steps back so that every-other-step flicker doesn't count as change.
    const before = sim.a.slice();
    sim.step(); sim.step();
    let d = 0;
    for (let i = 0; i < before.length; i++) d += Math.abs(before[i] - sim.a[i]);
    const kind = classify(sim.mass(), d / before.length, sim.peak());
    sub.replaceChildren(h('span', { class: `dot cv-${kind}` }), BEHAVIOUR_LABEL[kind]);
  };
  setTimeout(slice, 0);
}
