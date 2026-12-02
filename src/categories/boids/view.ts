import { addBookmark, thumbnail } from '../../bookmarks/store';
import { field, h, toast, whenVisible } from '../../ui/dom';
import { href, replaceQuery } from '../../router';
import { randomSeed } from '../../lib/rng';
import { getDevice } from '../../gpu/device';
import { Guide, guideBox } from '../../learn/guide';
import { attachFocus } from '../../ui/focus';
import { setExpander } from '../../ui/expand';
import { GpuFlock } from './gpu';
import { Birds, DEFAULT_FLOCK, FLOCK_PRESETS, flockFromQuery, FlockParams, FlockSim, flockToQuery, polarisation } from './model';

export const SPECIES_COLOURS: [number, number, number][] = [[250, 204, 21], [56, 189, 248], [244, 114, 182], [74, 222, 128]];
const CPU_MAX = 3000;

/** Draws birds as small triangles (CPU), with the same colours as the GPU. */
export function paintBirds(canvas: HTMLCanvasElement, b: Birds, opts: { size?: number; colourBy?: 'heading' | 'species'; px?: number } = {}): void {
  const px = opts.px ?? (Math.round(canvas.clientWidth * (window.devicePixelRatio || 1)) || 300);
  if (canvas.width !== px || canvas.height !== px) { canvas.width = px; canvas.height = px; }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = 'rgb(9,10,18)';
  ctx.fillRect(0, 0, px, px);
  const s = (opts.size ?? 0.004) * px;
  for (let i = 0; i < b.x.length; i++) {
    const sp = Math.hypot(b.vx[i], b.vy[i]) || 1;
    const hx = b.vx[i] / sp, hy = b.vy[i] / sp;
    const x = b.x[i] * px, y = b.y[i] * px;
    if (opts.colourBy === 'species') { const c = SPECIES_COLOURS[b.type[i] % 4]; ctx.fillStyle = `rgb(${c.join(',')})`; }
    else ctx.fillStyle = `hsl(${((Math.atan2(hy, hx) / (2 * Math.PI) + 0.5) * 360).toFixed(0)}, 85%, 62%)`;
    ctx.beginPath();
    ctx.moveTo(x + hx * 1.6 * s, y + hy * 1.6 * s);
    ctx.lineTo(x - hx * s - hy * 0.75 * s, y - hy * s + hx * 0.75 * s);
    ctx.lineTo(x - hx * s + hy * 0.75 * s, y - hy * s - hx * 0.75 * s);
    ctx.fill();
  }
}

const GUIDE: Guide = {
  intro: 'Each triangle is a bird flying through a square that wraps around at the edges. Every step it looks at the birds within its [[perception-radius]] and steers by three rules: **separation** (don’t bump into neighbours), **alignment** (fly the way they fly) and **cohesion** (move towards their middle). Nobody leads; the flocks are [[emergence|emergent]]. Colours show the direction of flight. Hold the mouse button on the sky to scare birds away.',
  tries: [
    { label: 'A flock (the three rules in balance)', href: '#/boids?seed=1' },
    { label: 'Turn alignment off: a buzzing swarm', href: '#/boids?wa=0&wc=1&seed=1' },
    { label: 'Two species that avoid each other', href: '#/boids?k=2&seed=1' },
    { label: 'Vicsek model: order from copying', href: '#/boids?m=vicsek&eta=0.1&n=4000&r=0.03&seed=1' },
    { label: 'Vicsek near the phase transition', href: '#/boids?m=vicsek&eta=0.45&n=8000&r=0.02&seed=1' },
    { label: 'Compare rule weights side by side', href: '#/boids/gallery' },
  ],
  learn: [{ label: 'Flocking', topic: 'boids' }],
};

export function mountFlockExplorer(root: HTMLElement, q: URLSearchParams): () => void {
  const P: FlockParams = flockFromQuery(q);
  let disposed = false;
  let gpu: GpuFlock | null = null;
  let sim: FlockSim | null = null;
  let running = true;
  let stepsPerFrame = 1;
  let colourBy: 'heading' | 'species' = q.get('col') === 'species' || (P.species > 1 && q.get('col') !== 'heading') ? 'species' : 'heading';
  let size = Number(q.get('size')) || 0.004;

  const wrap = h('div', { class: 'canvas-wrap lf-wrap' });
  let canvas: HTMLCanvasElement = h('canvas', { class: 'lf-canvas' });
  wrap.append(canvas);
  const stats = h('div', { class: 'stats' });
  const backendLabel = h('span', { class: 'perf' }, 'starting…');
  const readout = h('div', { class: 'dim-readout', title: 'Length of the average heading: 1 when every bird flies the same way, near 0 when headings are random' },
    h('a', { class: 'dim-label', href: '#/learn/boids' }, 'Order ⓘ'), h('strong', {}, '…'));
  const title = h('h2', {});
  const query = () => { const qq = flockToQuery(P); if (colourBy !== (P.species > 1 ? 'species' : 'heading')) qq.set('col', colourBy); if (size !== 0.004) qq.set('size', String(size)); return qq; };
  let urlTimer = 0;
  const syncUrl = () => { window.clearTimeout(urlTimer); urlTimer = window.setTimeout(() => replaceQuery('boids', query()), 150); };
  const syncTitle = () => { title.textContent = P.model === 'vicsek' ? 'Vicsek model' : 'Boids'; };

  const restart = () => {
    sim = new FlockSim({ ...P });
    if (gpu) { gpu.setBirds(sim.b); gpu.setParams({ ...P }); sim = null; }
    stepCount = 0;
    draw();
  };
  const changed = () => {
    if (gpu) gpu.setParams({ ...P }); else if (sim) sim.p = { ...P };
    syncTitle();
    showModel();
    syncUrl();
    if (!running) draw();
  };

  // ---- transport
  let stepCount = 0;
  const playBtn = h('button', { class: 'btn icon', title: 'Play / pause (space)', onclick: () => togglePlay() }, '⏸');
  const togglePlay = () => { running = !running; playBtn.textContent = running ? '⏸' : '▶'; };
  const speedSel = h('select', { title: 'Steps per animation frame' }, [1, 2, 4, 8].map((s) => h('option', { value: String(s) }, `${s} step${s > 1 ? 's' : ''}/frame`)));
  speedSel.addEventListener('change', () => { stepsPerFrame = Number(speedSel.value); });
  const stepsLabel = h('span', { class: 'frame-label' });
  const transport = h('div', { class: 'player' },
    h('button', { class: 'btn icon', title: 'Restart from the same start', onclick: () => restart() }, '⏮'),
    playBtn,
    h('button', { class: 'btn', title: 'New random start', onclick: () => { P.seed = randomSeed(); restart(); syncUrl(); } }, 'New start'),
    stepsLabel, speedSel);

  // ---- controls
  const slider = (label: string, key: keyof FlockParams, min: number, max: number, step: number, hint: string, fmt = (v: number) => String(v), restartOnChange = false) => {
    const input = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(P[key]), class: 'wide' });
    const val = h('span', {}, fmt(P[key] as number));
    input.addEventListener('input', () => { (P as unknown as Record<string, number>)[key] = Number(input.value); val.textContent = fmt(Number(input.value)); if (!restartOnChange) changed(); });
    if (restartOnChange) input.addEventListener('change', () => { restart(); changed(); });
    const el = field(h('span', {}, `${label} `, val), input, hint);
    return { el, set: () => { input.value = String(P[key]); val.textContent = fmt(P[key] as number); } };
  };
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const controls = {
    align: slider('Alignment', 'wAlign', 0, 4, 0.05, 'Steer towards the average heading of neighbours.'),
    coh: slider('Cohesion', 'wCohesion', 0, 4, 0.05, 'Steer towards the middle of neighbours.'),
    sep: slider('Separation', 'wSeparation', 0, 4, 0.05, 'Steer away from neighbours that are too close.'),
    sepR: slider('Personal space', 'sep', 0.05, 1, 0.05, 'Separation acts within this fraction of the perception radius.', pct),
    fov: slider('Field of view', 'fov', 30, 360, 10, 'Birds ignore neighbours behind them, outside this angle.', (v) => `${v}°`),
    r: slider('Perception radius', 'r', 0.005, 0.1, 0.0025, 'How far a bird can see, as a fraction of the width of the world.', (v) => v.toFixed(3)),
    speed: slider('Speed', 'speed', 0.02, 0.4, 0.01, 'Cruising speed, in world widths per second.'),
    noise: slider('Noise', 'noise', 0, 1, 0.01, 'Random turning. In the Vicsek model, the noise η as a fraction of a full turn.'),
    n: slider('Birds', 'n', 100, 50000, 100, 'More birds at the same radius means more neighbours each.', (v) => v.toLocaleString(), true),
    k: slider('Species', 'species', 1, 4, 1, '', String, true),
  };
  const modelSel = h('select', {}, h('option', { value: 'boids' }, 'Boids (Reynolds, 1987)'), h('option', { value: 'vicsek' }, 'Vicsek (1995)'));
  modelSel.value = P.model;
  modelSel.addEventListener('change', () => { P.model = modelSel.value as FlockParams['model']; changed(); });
  const ownBox = h('input', { type: 'checkbox', checked: P.ownKind });
  ownBox.addEventListener('change', () => { P.ownKind = ownBox.checked; changed(); });
  const presetSel = h('select', {}, h('option', { value: '' }, 'Choose a preset…'), FLOCK_PRESETS.map((p, i) => h('option', { value: String(i) }, p.name)));
  const presetNote = h('small', { class: 'hint' });
  presetSel.addEventListener('change', () => {
    const pr = FLOCK_PRESETS[Number(presetSel.value)];
    if (!pr) return;
    Object.assign(P, DEFAULT_FLOCK, pr.p, { seed: P.seed });
    colourBy = P.species > 1 ? 'species' : 'heading';
    colSel.value = colourBy;
    presetNote.textContent = pr.note;
    Object.values(controls).forEach((c) => c.set());
    modelSel.value = P.model;
    ownBox.checked = P.ownKind;
    restart();
    changed();
  });
  const colSel = h('select', {}, h('option', { value: 'heading' }, 'By direction of flight'), h('option', { value: 'species' }, 'By species'));
  colSel.value = colourBy;
  colSel.addEventListener('change', () => { colourBy = colSel.value as typeof colourBy; syncUrl(); if (!running) draw(); });
  const sizeIn = h('input', { type: 'range', min: '0.001', max: '0.012', step: '0.0005', value: String(size), class: 'wide' });
  sizeIn.addEventListener('input', () => { size = Number(sizeIn.value); syncUrl(); if (!running) draw(); });

  const boidsBox = h('div', {}, controls.align.el, controls.coh.el, controls.sep.el, controls.sepR.el, controls.fov.el);
  const ownLabel = h('label', { class: 'check' }, ownBox, 'Flock only with your own species (and avoid the others)');
  const showModel = () => { boidsBox.hidden = P.model === 'vicsek'; ownLabel.hidden = P.model === 'vicsek' || P.species < 2; };

  const save = () => {
    const name = prompt('Bookmark name', title.textContent ?? 'Flock');
    if (name === null) return;
    draw();
    addBookmark({ category: 'boids', title: name || 'Flock', query: query().toString(), thumb: thumbnail(canvas) });
    toast('Bookmarked');
  };

  const panel = h('aside', { class: 'panel' },
    guideBox(GUIDE),
    h('section', {}, h('h3', {}, 'Model'), field('Preset', presetSel), presetNote, field('Model', modelSel, 'Vicsek’s particles keep a fixed speed and simply copy the average heading around them, plus noise.'), boidsBox),
    h('section', {}, h('h3', {}, 'Birds'), controls.r.el, controls.speed.el, controls.noise.el, controls.n.el, controls.k.el, ownLabel),
    h('section', {}, h('h3', {}, 'View'), field('Colours', colSel), field('Bird size', sizeIn)));

  const stage = h('section', { class: 'stage' },
    h('div', { class: 'stage-head' },
      h('div', {}, h('div', { class: 'crumbs' }, 'Particle systems › Flocking'), title, stats, backendLabel),
      readout,
      h('div', { class: 'actions' },
        h('button', { class: 'btn primary', onclick: save }, '★ Bookmark'),
        h('button', { class: 'btn', onclick: () => { replaceQuery('boids', query()); navigator.clipboard?.writeText(location.href); toast('Link copied'); } }, 'Copy link'),
        h('a', { class: 'btn', href: '#/boids/gallery' }, 'Compare rules'))),
    transport,
    wrap);
  const explorer = h('div', { class: 'explorer' }, panel, stage);
  root.append(explorer);
  const unfocus = attachFocus(explorer);

  // ---- loop
  let cpuMs = 1;
  const advance = (count: number) => {
    if (gpu) gpu.step(count);
    else if (sim) {
      const t0 = performance.now();
      for (let s = 0; s < count; s++) sim.step();
      cpuMs = 0.8 * cpuMs + 0.2 * ((performance.now() - t0) / count);
    }
    stepCount += count;
  };
  const draw = () => {
    if (gpu) gpu.draw(size, colourBy, SPECIES_COLOURS);
    else if (sim) paintBirds(canvas, sim.b, { size, colourBy });
  };
  let raf = 0, lastT = performance.now(), stepsSince = 0, rate = 0, frames = 0;
  const frame = () => {
    raf = requestAnimationFrame(frame);
    if (running) {
      let count = stepsPerFrame;
      if (!gpu) count = Math.max(1, Math.min(count, Math.floor(25 / cpuMs)));
      advance(count);
      stepsSince += count;
    }
    draw();
    frames++;
    const now = performance.now();
    if (now - lastT > 500) { rate = (stepsSince * 1000) / (now - lastT); stepsSince = 0; lastT = now; void measure(); }
    if (frames % 10 === 0) {
      stepsLabel.textContent = `step ${stepCount.toLocaleString()}`;
      stats.replaceChildren(h('span', {}, `${P.n.toLocaleString()} birds`), h('span', {}, `about ${Math.round(P.n * Math.PI * P.r * P.r)} within reach`), h('span', {}, running ? `${Math.round(rate)} steps/s` : 'paused'));
    }
  };
  const measure = async () => {
    let vx: ArrayLike<number>, vy: ArrayLike<number>;
    if (gpu) {
      const a = await gpu.read();
      if (!a || disposed) return;
      const n = a.length / 4;
      const X = new Float32Array(n), Y = new Float32Array(n);
      for (let i = 0; i < n; i++) { X[i] = a[i * 4 + 2]; Y[i] = a[i * 4 + 3]; }
      vx = X; vy = Y;
    } else if (sim) { vx = sim.b.vx; vy = sim.b.vy; } else return;
    const o = polarisation(vx, vy);
    readout.replaceChildren(h('a', { class: 'dim-label', href: '#/learn/boids' }, 'Order ⓘ'), h('strong', {}, o.toFixed(2)),
      h('small', { class: 'muted' }, o > 0.8 ? 'almost everyone flies the same way' : o > 0.3 ? 'partly aligned' : 'no common direction'));
  };

  // ---- scaring
  const setScare = (e: PointerEvent | null) => {
    let s: [number, number] | null = null;
    if (e) { const r = canvas.getBoundingClientRect(); s = [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; }
    if (gpu) gpu.scare = s; else if (sim) sim.scare = s;
  };
  let scaring = false;
  const attachPointer = (el: HTMLCanvasElement) => {
    el.addEventListener('pointerdown', (e) => { scaring = true; el.setPointerCapture(e.pointerId); setScare(e); });
    el.addEventListener('pointermove', (e) => { if (scaring) setScare(e); });
    el.addEventListener('pointerup', () => { scaring = false; setScare(null); });
  };
  attachPointer(canvas);
  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input,select,textarea')) return;
    if (e.key === ' ') { e.preventDefault(); togglePlay(); }
  };
  window.addEventListener('keydown', onKey);
  syncTitle();
  showModel();

  void getDevice().then((dev) => {
    if (disposed) return;
    if (dev) {
      try {
        gpu = new GpuFlock(dev, canvas);
        backendLabel.textContent = 'Simulation and rendering: WebGPU';
        backendLabel.className = 'perf gpu';
      } catch (e) {
        console.warn('WebGPU flocking unavailable, using the CPU', e);
        gpu = null;
        const fresh = h('canvas', { class: 'lf-canvas' });
        canvas.replaceWith(fresh);
        canvas = fresh;
        attachPointer(canvas);
      }
    }
    if (!gpu) {
      if (P.n > CPU_MAX) { P.n = CPU_MAX; controls.n.set(); toast(`Reduced to ${CPU_MAX} birds for the CPU`); }
      backendLabel.textContent = `Simulation: CPU (up to ${CPU_MAX.toLocaleString()} birds; WebGPU unavailable)`;
      backendLabel.className = 'perf cpu';
    }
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

const WEIGHTS = [0, 0.5, 1, 2];
const NOISES = [0, 0.15, 0.3, 0.45, 0.6, 0.8];

/** Runs a small flock on the CPU in slices, painting as it goes, then reports the order parameter. */
export function flockThumb(c: HTMLCanvasElement, sub: HTMLElement, p: FlockParams, steps: number, cancelled: () => boolean): void {
  const sim = new FlockSim(p);
  const slice = () => {
    if (cancelled() || !c.isConnected) return;
    const until = Math.min(steps, sim.steps + 40);
    while (sim.steps < until) sim.step();
    paintBirds(c, sim.b, { size: 0.008, colourBy: p.species > 1 ? 'species' : 'heading', px: 240 });
    if (sim.steps < steps) { sub.textContent = `step ${sim.steps}`; setTimeout(slice, 0); return; }
    sub.textContent = `order ${polarisation(sim.b.vx, sim.b.vy).toFixed(2)}`;
    const snapshot = { x: sim.b.x.slice(), y: sim.b.y.slice(), vx: sim.b.vx.slice(), vy: sim.b.vy.slice(), type: sim.b.type.slice() };
    setExpander(c, (w, hh) => { const big = h('canvas', { style: { width: `${Math.min(w, hh)}px`, height: `${Math.min(w, hh)}px` } }); const s = Math.min(w, hh) * (window.devicePixelRatio || 1); paintBirds(big, snapshot, { size: 0.004, colourBy: p.species > 1 ? 'species' : 'heading', px: Math.round(s) }); return big; });
  };
  setTimeout(slice, 0);
}

export function mountFlockGallery(root: HTMLElement): () => void {
  const cleanups: (() => void)[] = [];
  let live = true;
  const tile = (p: FlockParams, label: string, steps: number) => {
    const c = h('canvas', { class: 'thumb', style: { aspectRatio: '1' } });
    const sub = h('span', { class: 'tile-sub' }, '…');
    const t = h('a', { class: 'tile', href: href('boids', flockToQuery(p)) }, c, h('span', { class: 'tile-label' }, label), sub);
    cleanups.push(whenVisible(t, () => flockThumb(c, sub, p, steps, () => !live)));
    return t;
  };
  const base: FlockParams = { ...DEFAULT_FLOCK, n: 500, r: 0.07, seed: 3 };
  const grid = h('div', { class: 'bd-grid' },
    h('div', { class: 'bd-corner small muted' }, 'cohesion → / alignment ↓'),
    ...WEIGHTS.map((w) => h('div', { class: 'bd-axis small muted' }, `cohesion ${w}`)),
    ...WEIGHTS.flatMap((wa) => [h('div', { class: 'bd-axis small muted' }, `alignment ${wa}`), ...WEIGHTS.map((wc) => tile({ ...base, wAlign: wa, wCohesion: wc }, `align ${wa} · cohere ${wc}`, 600))]));
  const vicsek = h('div', { class: 'gallery bd-row' }, NOISES.map((eta) => tile({ ...DEFAULT_FLOCK, model: 'vicsek', n: 1000, r: 0.05, noise: eta, seed: 3 }, `noise η = ${eta}`, 800)));
  root.append(h('div', { class: 'page' },
    h('div', { class: 'gallery-head' }, h('div', {}, h('div', { class: 'crumbs' }, 'Particle systems › Flocking'), h('h2', {}, 'Compare flocking rules'))),
    h('p', { class: 'muted' }, 'Small runs on the CPU from the same random start, with separation fixed at 1.6. Colours show the direction of flight, and the order parameter under each picture is 1 when every bird flies the same way. ', h('a', { href: '#/learn/boids' }, 'About flocking')),
    h('h3', {}, 'Boids: alignment against cohesion'),
    grid,
    h('h3', {}, 'Vicsek model: more and more noise'),
    h('p', { class: 'muted' }, 'With little noise the particles end up moving together; past a critical noise level they never agree on a direction. That is a phase transition, like a magnet losing its magnetism when heated.'),
    vicsek));
  return () => { live = false; cleanups.forEach((f) => f()); };
}
