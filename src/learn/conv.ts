import { h } from '../ui/dom';
import { href } from '../router';
import { compile } from '../categories/conv/expr';
import { plot } from '../categories/conv/plot';
import {
  ConvSim, growth, kernelShell, leniaFromQuery, leniaInit, leniaKernel, leniaRule, LeniaParams, NEURAL_PRESETS, neuralInit, neuralRule,
} from '../categories/conv/model';
import { drawGrid, presetQuery, weightColour } from '../categories/conv/view';

/** Learn-page widgets for convolution automata and Lenia. */

// ------------------------------------------------- convolution, step by step

const KERNELS: { name: string; k: number[]; act: string; note: string }[] = [
  { name: 'Game of Life', k: [1, 1, 1, 1, 9, 1, 1, 1, 1], act: '(x == 3) + (x == 11) + (x == 12)', note: 'Neighbours count 1, the cell itself counts 9. The activation keeps sums 3, 11 and 12.' },
  { name: 'Count neighbours', k: [1, 1, 1, 1, 0, 1, 1, 1, 1], act: 'x', note: 'Plain neighbour count, as in the outer-totalistic rules. The activation only clamps to [0, 1].' },
  { name: 'Blur', k: [1, 1, 1, 1, 1, 1, 1, 1, 1].map(() => 1 / 9), act: 'x', note: 'The average of the 3×3 block: the blur filter of every photo editor.' },
  { name: 'Edges', k: [-1, -1, -1, -1, 8, -1, -1, -1, -1], act: 'x', note: 'Bright only where a cell differs from its surroundings: an edge detector.' },
];

const fmtW = (v: number) => (Math.abs(v - Math.round(v)) < 1e-9 ? String(Math.round(v)) : v.toFixed(2)).replace('-', '−');

/**
 * A small grid you can click, a kernel, and the convolution and activation
 * worked out for any cell you point at.
 */
export function convolutionWidget(): HTMLElement {
  const N = 9;
  let a = new Float32Array(N * N);
  for (const [x, y] of [[2, 1], [3, 2], [1, 3], [2, 3], [3, 3]]) a[y * N + x] = 1; // a glider
  let kSel = 0;
  let focus = 2 + 3 * N;
  const wrap = (v: number) => (v + N) % N;

  const sums = () => {
    const k = KERNELS[kSel].k;
    const out = new Float32Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let s = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) s += k[(j + 1) * 3 + i + 1] * a[wrap(y + j) * N + wrap(x + i)];
      out[y * N + x] = s;
    }
    return out;
  };

  const inGrid = h('div', { class: 'cv-mini-grid' });
  const sumGrid = h('div', { class: 'cv-mini-grid' });
  const outGrid = h('div', { class: 'cv-mini-grid' });
  const kernelBox = h('div', { class: 'cv-kernel cv-kernel-static' });
  const calc = h('div', { class: 'cv-calc' });
  const note = h('p', { class: 'small muted' });
  const kButtons = h('div', { class: 'row' });

  const inWindow = (i: number) => {
    const fx = focus % N, fy = Math.floor(focus / N), x = i % N, y = Math.floor(i / N);
    const dx = ((x - fx + N + 1) % N) - 1, dy = ((y - fy + N + 1) % N) - 1;
    return Math.abs(dx) <= 1 && Math.abs(dy) <= 1;
  };

  const render = () => {
    const K = KERNELS[kSel];
    const fn = compile(K.act).fn;
    const s = sums();
    const cell = (v: number, i: number, text: string, cls: string) => {
      const c = h('button', { class: `cv-mc ${cls} ${inWindow(i) ? 'win' : ''} ${i === focus ? 'focus' : ''}`, style: { background: `rgba(56, 189, 248, ${Math.max(0, Math.min(1, v)) * 0.85})` } }, text);
      c.addEventListener('mouseenter', () => { focus = i; render(); });
      c.addEventListener('focus', () => { if (focus !== i) { focus = i; render(); } });
      return c;
    };
    inGrid.replaceChildren(...Array.from(a, (v, i) => {
      const c = cell(v, i, '', 'in');
      c.title = 'Click to toggle';
      c.addEventListener('click', () => { a[i] = a[i] ? 0 : 1; render(); });
      return c;
    }));
    const maxAbs = Math.max(1, ...Array.from(s, Math.abs));
    sumGrid.replaceChildren(...Array.from(s, (v, i) => {
      const c = cell(0, i, fmtW(v), 'sum');
      c.style.background = v === 0 ? '' : weightColour(v, maxAbs);
      return c;
    }));
    outGrid.replaceChildren(...Array.from(s, (v, i) => { const o = fn(v); return cell(o >= 0 ? Math.min(1, o) : 0, i, '', 'out'); }));
    kernelBox.replaceChildren(...K.k.map((w) => h('span', { class: 'cv-kcell', style: { background: weightColour(w, Math.max(1, ...K.k.map(Math.abs).filter((x) => x < 5))) } }, fmtW(w))));
    const fx = focus % N, fy = Math.floor(focus / N);
    const terms: string[] = [];
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const w = K.k[(j + 1) * 3 + i + 1], v = a[wrap(fy + j) * N + wrap(fx + i)];
      if (w !== 0 && v !== 0) terms.push(`${fmtW(w)}×${fmtW(v)}`);
    }
    const x = s[focus], out = fn(x);
    calc.replaceChildren(
      h('div', {}, h('strong', {}, `Cell (${fx + 1}, ${fy + 1}): `), `x = ${terms.length ? terms.join(' + ') : '0'} = `, h('strong', {}, fmtW(x))),
      h('div', {}, 'new value = f(x) = ', h('code', {}, K.act.replace(/x/g, fmtW(x))), ' = ', h('strong', {}, fmtW(out >= 0 ? Math.min(1, out) : 0))),
      h('div', { class: 'muted small' }, 'Only the products with a non-zero weight and a lit cell are shown. Edges wrap around.'));
    note.textContent = K.note;
    [...kButtons.children].forEach((b, i) => b.classList.toggle('primary', i === kSel));
  };
  KERNELS.forEach((K, i) => kButtons.append(h('button', { class: 'btn', onclick: () => { kSel = i; render(); } }, K.name)));
  const step = () => {
    const s = sums(), fn = compile(KERNELS[kSel].act).fn;
    a = s.map((v) => { const o = fn(v); return o >= 0 ? Math.min(1, o) : 0; });
    render();
  };
  render();
  return h('figure', { class: 'cv-widget' },
    kButtons, note,
    h('div', { class: 'cv-panels' },
      h('div', {}, h('div', { class: 'cv-cap' }, 'Grid (click cells)'), inGrid),
      h('div', {}, h('div', { class: 'cv-cap' }, 'Kernel'), kernelBox),
      h('div', {}, h('div', { class: 'cv-cap' }, 'Weighted sums x'), sumGrid),
      h('div', {}, h('div', { class: 'cv-cap' }, 'After the activation'), outGrid)),
    calc,
    h('div', { class: 'row' },
      h('button', { class: 'btn primary', onclick: step }, 'Apply one step'),
      h('button', { class: 'btn', onclick: () => { a = new Float32Array(N * N); render(); } }, 'Clear')),
    h('figcaption', {}, 'Point at any cell: the blue frame is the 3×3 window the kernel is laid over. Multiply each weight by the value under it, add up, and that is x. With the Game of Life kernel, “Apply one step” moves the glider exactly as Life would.'));
}

/** Every sum the Life kernel can produce, what it means, and what the activation does with it. */
export function lifeTable(): HTMLElement {
  const rows: HTMLElement[] = [];
  for (let x = 0; x <= 17; x++) {
    const alive = x >= 9, nb = alive ? x - 9 : x;
    const out = x === 3 || x === 11 || x === 12 ? 1 : 0;
    const what = alive ? (out ? 'survives' : nb < 2 ? 'dies of loneliness' : 'dies of overcrowding') : out ? 'is born' : 'stays empty';
    rows.push(h('tr', { class: out ? 'cv-on' : '' }, h('td', {}, String(x)), h('td', {}, alive ? 'alive' : 'empty'), h('td', {}, String(nb)), h('td', {}, what), h('td', {}, String(out))));
  }
  return h('figure', { class: 'cv-widget' },
    h('table', { class: 'cv-table' }, h('thead', {}, h('tr', {}, h('th', {}, 'x'), h('th', {}, 'cell'), h('th', {}, 'live neighbours'), h('th', {}, 'so it…'), h('th', {}, 'f(x)'))), h('tbody', {}, rows)),
    h('figcaption', {}, 'With weight 9 in the middle and 1 around it, x = 9 × (cell) + (number of live neighbours). Because there are at most 8 neighbours, x below 9 always means an empty cell and x of 9 or more a live one, so one number carries both facts. The activation (x == 3) + (x == 11) + (x == 12) is Conway’s rule B3/S23.'));
}

/** The activation functions of the presets, side by side. */
export function activationShapes(): HTMLElement {
  return h('div', { class: 'cv-shapes' }, NEURAL_PRESETS.filter((p) => !p.act.includes('==')).map((p) => {
    const fn = compile(p.act).fn;
    const lo = p.kernel.filter((v) => v < 0).reduce((s, v) => s + v, 0), hi = p.kernel.filter((v) => v > 0).reduce((s, v) => s + v, 0);
    return h('figure', { class: 'cv-shape' },
      plot((x) => { const v = fn(x); return v >= 0 ? Math.min(1, v) : 0; }, { x0: Math.min(-1, lo) - 0.3, x1: Math.max(1, hi) + 0.3, y0: 0, y1: 1, width: 200, height: 110, band: [lo, hi], bandLabel: 'Sums the kernel can produce' }),
      h('figcaption', {}, h('a', { href: href('conv', presetQuery(NEURAL_PRESETS.indexOf(p))) }, p.name), ' ', h('code', {}, p.act)));
  }));
}

/** A live CPU run that stops itself when it leaves the page. */
function liveCanvas(n: number, sim: ConvSim, colormap: string, blend: boolean, stepsPerTick = 1): HTMLCanvasElement {
  const c = h('canvas', { class: 'pixelated' });
  let prev: Float32Array | undefined;
  const tick = () => {
    if (!c.isConnected) { if (sim.steps > 0) return; }
    else {
      for (let s = 0; s < stepsPerTick; s++) { if (blend && s === stepsPerTick - 1) prev = sim.a.slice(); sim.step(); }
      drawGrid(c, sim.a, n, colormap, blend ? prev : undefined);
    }
    setTimeout(tick, 40);
  };
  drawGrid(c, sim.a, n, colormap);
  setTimeout(tick, 100);
  return c;
}

/** Small live runs of some neural presets. */
export function presetDemos(names: string[]): HTMLElement {
  return h('div', { class: 'pl-demo-row' }, names.map((name) => {
    const i = NEURAL_PRESETS.findIndex((p) => p.name === name);
    const p = NEURAL_PRESETS[i];
    const n = 128;
    const sim = new ConvSim(n, neuralRule(p));
    neuralInit(sim.a, n, { init: p.init ?? 'noise', density: p.density ?? 0.5, seed: 5 });
    return h('figure', { class: 'pl-demo' }, liveCanvas(n, sim, p.colormap, true),
      h('figcaption', {}, h('a', { href: href('conv', presetQuery(i)) }, p.name), `: ${p.note}`));
  }));
}

/** Worms with and without the every-other-step blending, to show the flicker. */
export function flickerDemo(): HTMLElement {
  const p = NEURAL_PRESETS[0];
  const make = (blend: boolean, label: string) => {
    const n = 96;
    const sim = new ConvSim(n, neuralRule(p));
    neuralInit(sim.a, n, { init: 'noise', density: 0.5, seed: 9 });
    return h('figure', { class: 'pl-demo' }, liveCanvas(n, sim, p.colormap, blend), h('figcaption', {}, label));
  };
  return h('div', { class: 'pl-demo-row' },
    make(false, 'Every step drawn: a fine checkerboard shimmers on top of the worms.'),
    make(true, 'Average of the last two steps: most of the shimmer cancels and the worms stand out.'));
}

// ------------------------------------------------------------------ Lenia

/** The ring kernel for a few ring settings: as an image and as a profile. */
export function ringKernelWidget(): HTMLElement {
  const options = [{ b: '1', label: 'One ring (Orbium)' }, { b: '1/2,1', label: 'Two rings, inner one half height' }, { b: '1/2,1,2/3', label: 'Three rings (Hydrogeminium)' }];
  let idx = 0;
  const box = h('div', { class: 'cv-lenia-kernel' });
  const buttons = h('div', { class: 'row' });
  const render = () => {
    const rings = options[idx].b.split(',').map((s) => { const [a, b] = s.split('/').map(Number); return b ? a / b : a; });
    const k = leniaKernel(20, rings);
    const max = Math.max(...k.grid);
    const c = h('canvas', { class: 'cv-kimg pixelated' });
    drawGrid(c, k.grid.map((v) => v / max), k.size, 'viridis');
    box.replaceChildren(c, plot((d) => kernelShell(d, rings), { x0: 0, x1: 1, y0: 0, y1: 1, width: 260, height: 130, xLabel: 'distance / R', yLabel: 'weight' }));
    [...buttons.children].forEach((b, i) => b.classList.toggle('primary', i === idx));
  };
  options.forEach((o, i) => buttons.append(h('button', { class: 'btn', onclick: () => { idx = i; render(); } }, o.label)));
  render();
  return h('figure', { class: 'cv-widget' }, buttons, box,
    h('figcaption', {}, 'Left: the kernel as an image (bright = counts a lot), 41 cells across for R = 20. Right: its height against distance from the centre. The centre cell itself counts for nothing, the ring at about half the radius counts most. The weights are scaled to add up to 1, so the weighted sum u is an average between 0 and 1.'));
}

/** The growth function, with sliders for μ and σ. */
export function growthWidget(): HTMLElement {
  let mu = 0.15, sigma = 0.015;
  const box = h('div', {});
  const out = h('div', { class: 'small muted' });
  const render = () => {
    box.replaceChildren(plot((u) => growth(u, mu, sigma), { x0: 0, x1: 0.4, y0: -1, y1: 1, width: 420, height: 150, xLabel: 'u (neighbourhood average)', yLabel: 'growth', marks: [{ x: mu, label: 'μ' }] }));
    out.textContent = `Cells grow when u is between ${(mu - sigma * Math.sqrt(2 * Math.LN2)).toFixed(3)} and ${(mu + sigma * Math.sqrt(2 * Math.LN2)).toFixed(3)}, and shrink otherwise.`;
  };
  const slider = (label: string, min: number, max: number, step: number, get: () => number, set: (v: number) => void) => {
    const val = h('span', { class: 'pl-val' }, String(get()));
    const input = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(get()) });
    input.addEventListener('input', () => { set(Number(input.value)); val.textContent = input.value; render(); });
    return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label, ' ', val), input);
  };
  render();
  return h('figure', { class: 'cv-widget' }, box,
    h('div', { class: 'row' }, slider('μ', 0.05, 0.35, 0.005, () => mu, (v) => { mu = v; }), slider('σ', 0.005, 0.06, 0.001, () => sigma, (v) => { sigma = v; })),
    out,
    h('figcaption', {}, 'The growth function G(u) = 2·exp(−(u − μ)² / 2σ²) − 1. It is +1 when the neighbourhood average is exactly μ and falls to −1 far from it. Every step a cell adds G(u)/T to its value, then is clamped to [0, 1].'));
}

/** Orbium with its own μ and with μ nudged down and up. */
export function orbiumVariants(): HTMLElement {
  const base = leniaFromQuery(new URLSearchParams({ init: 'orbium' }));
  const make = (mu: number, label: string) => {
    const p: LeniaParams = { ...base, mu };
    const n = 64;
    const sim = new ConvSim(n, leniaRule(p));
    leniaInit(sim.a, n, p);
    return h('figure', { class: 'pl-demo' }, liveCanvas(n, sim, 'viridis', false, 2),
      h('figcaption', {}, h('a', { href: href('lenia', { init: 'orbium', m: mu }) }, `μ = ${mu}`), `: ${label}`));
  };
  return h('div', { class: 'pl-demo-row' },
    make(0.12, 'too easy to grow, so it swells and breaks up'),
    make(0.15, 'the Orbium’s own value: it glides forever'),
    make(0.16, 'too hard to grow, so it starves and fades'));
}
