import { rng } from '../../lib/rng';
import { CREATURES, Creature } from './creatures';
import { compile, Compiled } from './expr';
import { FFT2, isPow2 } from './fft';

/**
 * Convolution cellular automata. Every cell holds a number between 0 and 1.
 * Each step, every cell computes a weighted sum of its neighbourhood (a
 * convolution with a kernel), then:
 *   - "neural" mode:  new = activation(sum), clamped to [0, 1]
 *   - "lenia" mode:   new = old + dt · growth(sum), clamped to [0, 1]
 * The grid wraps around at the edges (a torus).
 */

export type Mode = 'neural' | 'lenia';

/** A sparse kernel: the non-zero weights with their offsets from the centre. */
export interface Taps { dx: Int32Array; dy: Int32Array; w: Float32Array }

export interface Rule {
  mode: Mode;
  taps: Taps;
  /** Neural mode: activation applied to the convolution. */
  act?: Compiled;
  /** Lenia mode: time step 1/T and growth centre/width. */
  dt?: number;
  mu?: number;
  sigma?: number;
}

export function tapsFromGrid(w: ArrayLike<number>, size: number): Taps {
  const c = size >> 1;
  const dx: number[] = [], dy: number[] = [], ws: number[] = [];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const v = w[y * size + x];
    if (v !== 0) { dx.push(x - c); dy.push(y - c); ws.push(v); }
  }
  return { dx: Int32Array.from(dx), dy: Int32Array.from(dy), w: Float32Array.from(ws) };
}

export const growth = (u: number, mu: number, sigma: number) => 2 * Math.exp(-((u - mu) ** 2) / (2 * sigma * sigma)) - 1;

// ---------------------------------------------------------------- Lenia kernel

/** Parses Lenia ring weights such as "1/2,1,2/3". */
export function parseRings(s: string): number[] | null {
  const parts = s.split(',').map((p) => p.trim()).filter(Boolean);
  if (!parts.length || parts.length > 4) return null;
  const out: number[] = [];
  for (const p of parts) {
    const m = /^(\d*\.?\d+)(?:\/(\d*\.?\d+))?$/.exec(p);
    if (!m) return null;
    const v = Number(m[1]) / (m[2] ? Number(m[2]) : 1);
    if (!Number.isFinite(v) || v < 0 || v > 1) return null;
    out.push(v);
  }
  return out;
}

/** The smooth bump each ring is made of: 0 at both edges, 1 in the middle. */
export const kernelCore = (r: number) => (r <= 0 || r >= 1 ? 0 : Math.exp(4 - 1 / (r * (1 - r))));

/** Height of the Lenia kernel at distance d (in units of the radius R). */
export function kernelShell(d: number, rings: number[]): number {
  const B = rings.length;
  const br = d * B;
  if (br >= B) return 0;
  return rings[Math.min(Math.floor(br), B - 1)] * kernelCore(br % 1);
}

/** Ring kernel of radius R, normalised so its weights sum to 1. */
export function leniaKernel(R: number, rings: number[]): { grid: Float32Array; size: number; taps: Taps } {
  const size = 2 * R + 1;
  const grid = new Float32Array(size * size);
  let sum = 0;
  for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
    const v = kernelShell(Math.sqrt(x * x + y * y) / R, rings);
    grid[(y + R) * size + x + R] = v;
    sum += v;
  }
  for (let i = 0; i < grid.length; i++) grid[i] /= sum;
  return { grid, size, taps: tapsFromGrid(grid, size) };
}

// --------------------------------------------------------------- simulation

export class ConvSim {
  a: Float32Array;
  private b: Float32Array;
  steps = 0;
  /** Mean absolute change in the last step. */
  activity = 0;
  private fft: FFT2 | null = null;
  private kre: Float64Array | null = null;
  private kim: Float64Array | null = null;
  private re: Float64Array | null = null;
  private im: Float64Array | null = null;

  constructor(public n: number, public rule: Rule) {
    this.a = new Float32Array(n * n);
    this.b = new Float32Array(n * n);
    this.setRule(rule);
  }

  setRule(rule: Rule): void {
    this.rule = rule;
    this.fft = null;
    // Big kernels go through the Fourier transform; 3×3 ones are cheaper directly.
    if (rule.taps.w.length > 40 && isPow2(this.n)) {
      const n = this.n;
      this.fft = new FFT2(n);
      this.kre = new Float64Array(n * n);
      this.kim = new Float64Array(n * n);
      const { dx, dy, w } = rule.taps;
      // Correlation: out(p) = Σ w(d)·a(p+d). As a convolution that is the kernel at −d.
      for (let i = 0; i < w.length; i++) {
        const x = ((-dx[i] % n) + n) % n, y = ((-dy[i] % n) + n) % n;
        this.kre[y * n + x] += w[i];
      }
      this.fft.transform(this.kre, this.kim);
      this.re = new Float64Array(n * n);
      this.im = new Float64Array(n * n);
    }
  }

  /** The convolution of the current grid with the kernel. */
  convolve(out: Float32Array = new Float32Array(this.n * this.n)): Float32Array {
    const n = this.n, a = this.a;
    if (this.fft) {
      const re = this.re!, im = this.im!, kr = this.kre!, ki = this.kim!;
      for (let i = 0; i < a.length; i++) { re[i] = a[i]; im[i] = 0; }
      this.fft.transform(re, im);
      for (let i = 0; i < re.length; i++) {
        const r = re[i] * kr[i] - im[i] * ki[i];
        im[i] = re[i] * ki[i] + im[i] * kr[i];
        re[i] = r;
      }
      this.fft.transform(re, im, true);
      for (let i = 0; i < out.length; i++) out[i] = re[i];
      return out;
    }
    const { dx, dy, w } = this.rule.taps;
    const m = w.length;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        let s = 0;
        for (let t = 0; t < m; t++) {
          let xx = x + dx[t], yy = y + dy[t];
          if (xx < 0) xx += n; else if (xx >= n) xx -= n;
          if (yy < 0) yy += n; else if (yy >= n) yy -= n;
          s += w[t] * a[yy * n + xx];
        }
        out[y * n + x] = s;
      }
    }
    return out;
  }

  step(): void {
    const u = this.convolve(this.b);
    const a = this.a, r = this.rule;
    let change = 0;
    if (r.mode === 'neural') {
      const f = r.act!.fn;
      for (let i = 0; i < a.length; i++) {
        let v = f(u[i]);
        v = v >= 0 ? (v > 1 ? 1 : v) : 0; // also maps NaN to 0, as the GPU does
        change += Math.abs(v - a[i]);
        u[i] = v;
      }
    } else {
      const dt = r.dt!, mu = r.mu!, s2 = 2 * r.sigma! * r.sigma!;
      for (let i = 0; i < a.length; i++) {
        const d = u[i] - mu;
        let v = a[i] + dt * (2 * Math.exp(-(d * d) / s2) - 1);
        v = v >= 0 ? (v > 1 ? 1 : v) : 0;
        change += Math.abs(v - a[i]);
        u[i] = v;
      }
    }
    this.b = a;
    this.a = u;
    this.activity = change / a.length;
    this.steps++;
  }

  /** Paints a soft disc of value v (or erases with v = 0). */
  paint(cx: number, cy: number, radius: number, v: number): void {
    paintDisc(this.a, this.n, cx, cy, radius, v);
  }

  mass(): number { return mean(this.a); }

  peak(): number { return peak(this.a); }
}

export function mean(a: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i];
  return s / a.length;
}

export function paintDisc(a: Float32Array, n: number, cx: number, cy: number, radius: number, v: number): void {
  const r = Math.ceil(radius);
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
    if (x * x + y * y > radius * radius) continue;
    const xx = ((Math.round(cx) + x) % n + n) % n, yy = ((Math.round(cy) + y) % n + n) % n;
    a[yy * n + xx] = v;
  }
}

// ---------------------------------------------------- behaviour classification

export type Behaviour = 'dies' | 'fills' | 'still' | 'active';
export const BEHAVIOUR_LABEL: Record<Behaviour, string> = {
  dies: 'Dies out',
  fills: 'Fills up',
  still: 'Freezes',
  active: 'Keeps changing',
};
/**
 * Sorts a run by its grid: `peak` is the brightest cell, `mass` the mean value
 * and `change` the mean absolute change between two readings.
 */
export function classify(mass: number, change: number, peak: number): Behaviour {
  if (peak < 0.05) return 'dies';
  if (mass > 0.985) return 'fills';
  if (change < 0.01 * mass) return 'still';
  return 'active';
}

export function peak(a: ArrayLike<number>): number {
  let m = 0;
  for (let i = 0; i < a.length; i++) if (a[i] > m) m = a[i];
  return m;
}

// -------------------------------------------------------------- colour maps

export const COLORMAPS: Record<string, { name: string; stops: [number, number, number][] }> = {
  ocean: { name: 'Ocean', stops: [[0.02, 0.03, 0.06], [0.03, 0.2, 0.35], [0.05, 0.55, 0.65], [0.55, 0.9, 0.85], [1, 1, 1]] },
  viridis: { name: 'Viridis', stops: [[0.27, 0.0, 0.33], [0.23, 0.32, 0.55], [0.13, 0.57, 0.55], [0.37, 0.79, 0.38], [0.99, 0.91, 0.14]] },
  magma: { name: 'Magma', stops: [[0.0, 0.0, 0.02], [0.32, 0.07, 0.48], [0.72, 0.21, 0.47], [0.98, 0.53, 0.38], [0.99, 0.99, 0.75]] },
  ember: { name: 'Ember', stops: [[0.03, 0.02, 0.02], [0.35, 0.05, 0.03], [0.8, 0.25, 0.05], [1, 0.65, 0.2], [1, 0.97, 0.85]] },
  rose: { name: 'Rose', stops: [[0.04, 0.02, 0.05], [0.3, 0.05, 0.25], [0.75, 0.2, 0.5], [0.98, 0.55, 0.75], [1, 0.95, 0.98]] },
  moss: { name: 'Moss', stops: [[0.02, 0.04, 0.02], [0.08, 0.22, 0.08], [0.3, 0.55, 0.15], [0.7, 0.85, 0.35], [0.98, 1, 0.85]] },
  mono: { name: 'Black and white', stops: [[0, 0, 0], [0.25, 0.25, 0.25], [0.5, 0.5, 0.5], [0.75, 0.75, 0.75], [1, 1, 1]] },
};

/** 256-entry RGBA lookup table for a colour map. */
export function colormapLut(id: string): Uint8ClampedArray {
  const stops = (COLORMAPS[id] ?? COLORMAPS.ocean).stops;
  const lut = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i++) {
    const t = (i / 255) * (stops.length - 1);
    const j = Math.min(stops.length - 2, Math.floor(t)), f = t - j;
    for (let c = 0; c < 3; c++) lut[i * 4 + c] = Math.round(255 * (stops[j][c] * (1 - f) + stops[j + 1][c] * f));
    lut[i * 4 + 3] = 255;
  }
  return lut;
}

// ------------------------------------------------------------ neural presets

export type InitKind = 'noise' | 'binary' | 'blob';

export interface NeuralParams {
  kernel: number[]; // 3×3, row-major
  act: string;
  init: InitKind;
  density: number;
  seed: number;
  size: number;
  colormap: string;
}

export interface NeuralPreset { name: string; kernel: number[]; act: string; init?: InitKind; density?: number; colormap: string; note: string }

const mirror = (corner: number, edge: number, centre: number) => [corner, edge, corner, edge, centre, edge, corner, edge, corner];

/**
 * Starting points. Worms, waves, mitosis, slime mould and pathways follow the
 * presets of Emergent Garden's Neural Patterns (neuralpatterns.io); Game of
 * Life shows that the classic automaton is a special case.
 */
export const NEURAL_PRESETS: NeuralPreset[] = [
  { name: 'Worms', kernel: mirror(0.68, -0.9, -0.66), act: '1 - 2^(-0.6*x^2)', colormap: 'rose', note: 'Thin wriggling threads that grow, bend and avoid each other.' },
  { name: 'Waves', kernel: mirror(0.565, -0.716, 0.627), act: 'abs(1.2*x)', colormap: 'ocean', note: 'Ripples spreading and interfering like water. The absolute value makes negative sums count as positive.' },
  { name: 'Mitosis', kernel: mirror(-0.939, 0.88, 0.4), act: '1 - 1/(0.9*x^2 + 1)', colormap: 'moss', note: 'Round cells that grow, pinch in the middle and split in two.' },
  { name: 'Slime mould', kernel: mirror(0.8, -0.85, -0.2), act: '1 - 1/(0.89*x^2 + 1)', colormap: 'ember', note: 'Branching, pulsing networks that slowly reorganise.' },
  { name: 'Pathways', kernel: [0, 1, 0, 1, 1, 1, 0, 1, 0], act: '2^(-(x - 3.5)^2)', colormap: 'viridis', note: 'A maze of corridors that sorts itself out from noise. The bell-shaped activation only rewards sums near 3.5.' },
  { name: 'Game of Life', kernel: mirror(1, 1, 9), act: '(x == 3) + (x == 11) + (x == 12)', init: 'binary', density: 0.3, colormap: 'mono', note: 'Conway’s Life as a convolution: the centre weight 9 tells live cells from dead ones, and the activation keeps exactly the sums that mean “born” (3) or “survives” (11, 12).' },
];

export const NEURAL_DEFAULTS: NeuralParams = { kernel: NEURAL_PRESETS[0].kernel, act: NEURAL_PRESETS[0].act, init: 'noise', density: 0.5, seed: 1, size: 0, colormap: 'rose' };

export const fmtNum = (v: number) => String(Math.round(v * 1000) / 1000);

export function neuralToQuery(p: NeuralParams): URLSearchParams {
  const q = new URLSearchParams({ k: p.kernel.map(fmtNum).join(','), a: p.act });
  if (p.init !== 'noise') q.set('init', p.init);
  if (p.init === 'binary' && p.density !== 0.5) q.set('d', String(p.density));
  q.set('seed', String(p.seed));
  if (p.size) q.set('n', String(p.size));
  q.set('cm', p.colormap);
  return q;
}

export function neuralFromQuery(q: URLSearchParams): NeuralParams {
  const p: NeuralParams = { ...NEURAL_DEFAULTS, kernel: NEURAL_DEFAULTS.kernel.slice() };
  const k = q.get('k')?.split(',').map(Number);
  if (k && k.length === 9 && k.every(Number.isFinite)) p.kernel = k;
  const a = q.get('a');
  if (a) { try { compile(a); p.act = a; } catch { /* keep default */ } }
  const init = q.get('init');
  if (init === 'binary' || init === 'blob' || init === 'noise') p.init = init;
  const d = Number(q.get('d'));
  if (d > 0 && d < 1) p.density = d;
  const seed = Number(q.get('seed'));
  if (Number.isFinite(seed) && q.get('seed') !== null) p.seed = seed;
  const n = Number(q.get('n'));
  if ([64, 128, 256, 512, 1024].includes(n)) p.size = n;
  const cm = q.get('cm');
  if (cm && COLORMAPS[cm]) p.colormap = cm;
  else {
    const pr = NEURAL_PRESETS.find((x) => x.act === p.act && x.kernel.every((v, i) => Math.abs(v - p.kernel[i]) < 1e-6));
    if (pr) p.colormap = pr.colormap;
  }
  return p;
}

export function neuralRule(p: Pick<NeuralParams, 'kernel' | 'act'>): Rule {
  return { mode: 'neural', taps: tapsFromGrid(p.kernel, 3), act: compile(p.act) };
}

export function neuralInit(a: Float32Array, n: number, p: Pick<NeuralParams, 'init' | 'density' | 'seed'>): void {
  const rand = rng(p.seed);
  a.fill(0);
  if (p.init === 'noise') for (let i = 0; i < a.length; i++) a[i] = rand();
  else if (p.init === 'binary') for (let i = 0; i < a.length; i++) a[i] = rand() < p.density ? 1 : 0;
  else {
    const r = n * 0.15;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const dx = x - n / 2, dy = y - n / 2;
      a[y * n + x] = dx * dx + dy * dy < r * r ? rand() : 0;
    }
  }
}

export type KernelFamily = 'opposite' | 'symmetric' | 'any';
export const KERNEL_FAMILIES: Record<KernelFamily, string> = {
  opposite: 'Like the presets: corners and edges of opposite sign',
  symmetric: 'Any symmetric kernel',
  any: 'Nine independent weights',
};

/** A random kernel. Most presets are symmetric with corners and edges of opposite sign, which is the likeliest family to stay alive. */
export function randomKernel(rand: () => number, family: KernelFamily = 'symmetric'): number[] {
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const v = () => r2(rand() * 2 - 1);
  if (family === 'any') return Array.from({ length: 9 }, v);
  if (family === 'symmetric') return mirror(v(), v(), v());
  const s = rand() < 0.5 ? 1 : -1;
  return mirror(r2(s * (0.4 + 0.6 * rand())), r2(-s * (0.4 + 0.6 * rand())), v());
}

// ------------------------------------------------------------------ Lenia

export interface LeniaParams {
  R: number;
  T: number;
  rings: string;
  mu: number;
  sigma: number;
  /** A creature id, or "soup" for random patches. */
  init: string;
  copies: number;
  seed: number;
  size: number;
  colormap: string;
}

export const LENIA_DEFAULTS: LeniaParams = { R: 13, T: 10, rings: '1', mu: 0.15, sigma: 0.015, init: 'orbium', copies: 1, seed: 1, size: 0, colormap: 'viridis' };

export function leniaRule(p: Pick<LeniaParams, 'R' | 'T' | 'rings' | 'mu' | 'sigma'>): Rule {
  const k = leniaKernel(p.R, parseRings(p.rings) ?? [1]);
  return { mode: 'lenia', taps: k.taps, dt: 1 / p.T, mu: p.mu, sigma: p.sigma };
}

export function creatureParams(c: Creature): Pick<LeniaParams, 'R' | 'T' | 'rings' | 'mu' | 'sigma' | 'init'> {
  return { R: c.R, T: c.T, rings: c.b, mu: c.m, sigma: c.s, init: c.id };
}

export function leniaToQuery(p: LeniaParams): URLSearchParams {
  const q = new URLSearchParams({ R: String(p.R), T: String(p.T), b: p.rings, m: String(p.mu), s: String(p.sigma), init: p.init });
  if (p.copies !== 1) q.set('c', String(p.copies));
  q.set('seed', String(p.seed));
  if (p.size) q.set('n', String(p.size));
  q.set('cm', p.colormap);
  return q;
}

export function leniaFromQuery(q: URLSearchParams): LeniaParams {
  const p: LeniaParams = { ...LENIA_DEFAULTS };
  const init = q.get('init');
  const c = CREATURES.find((x) => x.id === init);
  if (c) Object.assign(p, creatureParams(c));
  else if (init === 'soup') p.init = 'soup';
  const num = (key: string, min: number, max: number, set: (v: number) => void) => {
    const raw = q.get(key);
    const v = Number(raw);
    if (raw !== null && Number.isFinite(v) && v >= min && v <= max) set(v);
  };
  num('R', 2, 40, (v) => { p.R = Math.round(v); });
  num('T', 1, 100, (v) => { p.T = v; });
  num('m', 0, 1, (v) => { p.mu = v; });
  num('s', 0.0005, 0.5, (v) => { p.sigma = v; });
  num('c', 1, 20, (v) => { p.copies = Math.round(v); });
  num('seed', -1e9, 1e9, (v) => { p.seed = v; });
  const b = q.get('b');
  if (b && parseRings(b)) p.rings = b;
  const n = Number(q.get('n'));
  if ([64, 128, 256, 512, 1024].includes(n)) p.size = n;
  const cm = q.get('cm');
  if (cm && COLORMAPS[cm]) p.colormap = cm;
  return p;
}

/** Decodes Chan's run-length format into rows of values in [0, 1]. */
export function decodeCells(rle: string): number[][] {
  const rows: number[][] = [[]];
  const val = (c: string) => {
    if (c === '.' || c === 'b') return 0;
    if (c === 'o') return 255;
    if (c.length === 1) return c.charCodeAt(0) - 64;
    return (c.charCodeAt(0) - 112) * 24 + (c.charCodeAt(1) - 64) + 24;
  };
  const re = /(\d*)([.bo$!]|[p-y]?[A-X])/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(rle))) {
    const count = m[1] ? Number(m[1]) : 1;
    if (m[2] === '!') break;
    if (m[2] === '$') { for (let i = 0; i < count; i++) rows.push([]); continue; }
    const v = val(m[2]) / 255;
    for (let i = 0; i < count; i++) rows[rows.length - 1].push(v);
  }
  const w = Math.max(...rows.map((r) => r.length));
  return rows.filter((r, i) => r.length || i < rows.length - 1).map((r) => [...r, ...Array(w - r.length).fill(0)]);
}

/** Copies a pattern into the grid centred at (cx, cy), scaled by `scale` and rotated by quarter turns. */
export function stamp(a: Float32Array, n: number, cells: number[][], cx: number, cy: number, scale = 1, quarter = 0): void {
  const h = cells.length, w = cells[0]?.length ?? 0;
  const H = Math.round(h * scale), W = Math.round(w * scale);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = cells[Math.min(h - 1, Math.floor(y / scale))][Math.min(w - 1, Math.floor(x / scale))];
    if (!v) continue;
    let px = x - W / 2, py = y - H / 2;
    for (let q = 0; q < (quarter & 3); q++) [px, py] = [-py, px];
    const xx = ((Math.round(cx + px) % n) + n) % n, yy = ((Math.round(cy + py) % n) + n) % n;
    a[yy * n + xx] = Math.max(a[yy * n + xx], v);
  }
}

export function leniaInit(a: Float32Array, n: number, p: LeniaParams): void {
  a.fill(0);
  const rand = rng(p.seed);
  const c = CREATURES.find((x) => x.id === p.init);
  if (c) {
    const cells = decodeCells(c.cells);
    const scale = p.R / c.R;
    for (let i = 0; i < p.copies; i++) {
      const [cx, cy] = i === 0 ? [n / 2, n / 2] : [rand() * n, rand() * n];
      stamp(a, n, cells, cx, cy, scale, i === 0 ? 0 : Math.floor(rand() * 4));
    }
    return;
  }
  // Soup: random square patches of noise, each about two kernel radii wide.
  const patches = Math.max(1, p.copies === 1 ? Math.round((n * n) / (p.R * p.R * 40)) : p.copies);
  const side = Math.max(4, Math.round(p.R * 2));
  for (let i = 0; i < patches; i++) {
    const x0 = Math.floor(rand() * n), y0 = Math.floor(rand() * n);
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) a[((y0 + y) % n) * n + ((x0 + x) % n)] = rand();
  }
}

/**
 * Quick behaviour check for the "Interesting only" filter: runs a neural rule
 * on a small 48×48 grid from noise for 120 steps (about 15 ms on the CPU) and
 * classifies the end. Agrees with the 96×96, 200-step gallery run about 97% of
 * the time. Only 'active' counts as interesting.
 */
export function quickNeuralBehaviour(kernel: number[], act: string, seed: number, n = 48, steps = 120): Behaviour {
  const sim = new ConvSim(n, neuralRule({ kernel, act }));
  neuralInit(sim.a, n, { init: 'noise', density: 0.5, seed });
  for (let s = 0; s < steps; s++) sim.step();
  // Compare with two steps back so that every-other-step flicker doesn't count as change.
  const before = sim.a.slice();
  sim.step(); sim.step();
  let d = 0;
  for (let i = 0; i < before.length; i++) d += Math.abs(before[i] - sim.a[i]);
  return classify(sim.mass(), d / before.length, sim.peak());
}
