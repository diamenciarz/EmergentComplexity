import { rng } from '../../lib/rng';

/**
 * Particle Life (Jeffrey Ventrella's "Clusters"): coloured particles in a
 * wrap-around square, each pair pushing or pulling according to a k×k
 * attraction matrix. This file holds the parameters, the force law and a CPU
 * simulation (used as the fallback, for gallery thumbnails and Learn widgets).
 * The WebGPU version in gpu.ts implements exactly the same update.
 */

export const MAX_COLOURS = 8;
/** Time step. Fixed so that the other parameters keep their meaning. */
export const DT = 0.02;

export interface PLParams {
  /** Number of colours (types). */
  k: number;
  /** Number of particles. */
  n: number;
  /** Interaction radius, as a fraction of the world's width. */
  r: number;
  /** Velocity half-life in time units: smaller means more friction. */
  friction: number;
  /** Overall force strength. */
  force: number;
  /** Size of the universal repulsive core, as a fraction of r. */
  beta: number;
  /** Seed for the initial positions and colours. */
  seed: number;
  /** Row-major k×k matrix in [-1, 1]: matrix[i*k + j] is how strongly colour i is pulled towards colour j. */
  matrix: number[];
}

export const DEFAULTS = { neighbours: 30, friction: 0.04, force: 10, beta: 0.3 };

/** Expected number of other particles within reach (density in units of the interaction radius). */
export function neighbours(n: number, r: number): number {
  return n * Math.PI * r * r;
}

/** The radius that gives `nb` particles within reach on average. Behaviour depends on this density, not on n alone. */
export function radiusFor(n: number, nb: number): number {
  return Math.max(0.01, Math.min(0.3, Math.round(Math.sqrt(nb / (Math.PI * n)) * 10000) / 10000));
}

/**
 * The force between two particles at distance d = rn·r, with rn in [0, 1).
 * Below beta every pair repels (so particles never collapse onto a point);
 * between beta and 1 the matrix entry a sets a tent-shaped pull (a > 0) or push (a < 0).
 */
export function forceCurve(rn: number, a: number, beta: number): number {
  if (rn < beta) return rn / beta - 1;
  if (rn < 1) return a * (1 - Math.abs(2 * rn - 1 - beta) / (1 - beta));
  return 0;
}

/** How much velocity survives one time step. */
export function frictionFactor(halfLife: number): number {
  return Math.pow(0.5, DT / halfLife);
}

export function gridSize(r: number): number {
  return Math.max(1, Math.min(100, Math.floor(1 / r)));
}

const round2 = (x: number) => Math.round(x * 100) / 100;

export function randomMatrix(k: number, rand: () => number, symmetric = false): number[] {
  const m = Array.from({ length: k * k }, () => round2(rand() * 2 - 1));
  return symmetric ? symmetrize(m, k) : m;
}

/** Averages each entry with its mirror across the diagonal, so i feels j exactly as j feels i. */
export function symmetrize(m: number[], k: number): number[] {
  const out = m.slice();
  for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) {
    const v = round2((m[i * k + j] + m[j * k + i]) / 2);
    out[i * k + j] = v; out[j * k + i] = v;
  }
  return out;
}

export function isSymmetric(m: number[], k: number): boolean {
  for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) if (Math.abs(m[i * k + j] - m[j * k + i]) > 1e-9) return false;
  return true;
}

/** Keeps the shared top-left block when the number of colours changes; new entries are random. */
export function resizeMatrix(m: number[], oldK: number, newK: number, rand: () => number): number[] {
  const out: number[] = [];
  for (let i = 0; i < newK; i++) for (let j = 0; j < newK; j++)
    out.push(i < oldK && j < oldK ? m[i * oldK + j] : round2(rand() * 2 - 1));
  return out;
}

/** Matrix as a compact URL value: entries ×100, comma-separated. */
export function encodeMatrix(m: number[]): string {
  return m.map((v) => Math.round(v * 100)).join(',');
}

export function decodeMatrix(s: string | null, k: number): number[] | null {
  if (!s) return null;
  const parts = s.split(',').map(Number);
  if (parts.length !== k * k || parts.some((x) => !Number.isFinite(x))) return null;
  return parts.map((x) => Math.max(-1, Math.min(1, x / 100)));
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const num = (q: URLSearchParams, key: string, fallback: number) => {
  const v = q.get(key);
  const x = v === null || v === '' ? NaN : Number(v);
  return Number.isFinite(x) ? x : fallback;
};

export function paramsFromQuery(q: URLSearchParams, defaultN: number, maxN: number): PLParams {
  const preset = PRESETS[0];
  const k = clamp(Math.round(num(q, 'k', preset.k)), 1, MAX_COLOURS);
  const n = clamp(Math.round(num(q, 'n', defaultN)), 50, maxN);
  const seed = Math.round(num(q, 'seed', 1)) >>> 0;
  const matrix = decodeMatrix(q.get('m'), k) ?? (k === preset.k ? preset.matrix.slice() : randomMatrix(k, rng(seed)));
  // A preset opened by link uses its own density unless the link says otherwise.
  const known = PRESETS.find((pr) => pr.k === k && encodeMatrix(pr.matrix) === encodeMatrix(matrix)) ?? (q.get('m') ? undefined : preset);
  return {
    k,
    n,
    r: clamp(num(q, 'r', radiusFor(n, known?.neighbours ?? DEFAULTS.neighbours)), 0.01, 0.3),
    friction: clamp(num(q, 'f', known?.friction ?? DEFAULTS.friction), 0.005, 1),
    force: clamp(num(q, 'F', known?.force ?? DEFAULTS.force), 0.5, 40),
    beta: clamp(num(q, 'b', DEFAULTS.beta), 0.05, 0.8),
    seed,
    matrix,
  };
}

export function paramsToQuery(p: PLParams): URLSearchParams {
  return new URLSearchParams({
    k: String(p.k), m: encodeMatrix(p.matrix), n: String(p.n), r: String(p.r), f: String(p.friction),
    F: String(p.force), b: String(p.beta), seed: String(p.seed),
  });
}

/** Colours for types 0..7: distinct on a dark background. */
export const PALETTE: [number, number, number][] = [
  [255, 84, 84], [255, 196, 61], [72, 214, 120], [64, 170, 255],
  [196, 108, 255], [255, 128, 200], [70, 224, 224], [240, 240, 240],
];
export const COLOUR_NAMES = ['red', 'yellow', 'green', 'blue', 'purple', 'pink', 'cyan', 'white'];

export const css = (i: number) => `rgb(${PALETTE[i % PALETTE.length].join(',')})`;

// ------------------------------------------------------------------ presets

export interface Preset {
  name: string;
  note: string;
  k: number;
  matrix: number[];
  /** Particles within reach; sets the radius for the current particle count. */
  neighbours?: number;
  friction?: number;
  force?: number;
}

/** Snakes: each colour holds on to itself and is pulled a little towards the next one. */
function chain(k: number, self: number, next: number): number[] {
  const m = new Array(k * k).fill(0);
  for (let i = 0; i < k; i++) { m[i * k + i] = self; m[i * k + (i + 1) % k] = next; }
  return m;
}

export const PRESETS: Preset[] = [
  {
    name: 'Cells with membranes',
    note: 'Round cells with a core of one colour and a membrane of another, drifting among loose particles. Found by browsing random six-colour matrices (gallery #8).',
    k: 6,
    matrix: [-36, -8, 13, -56, 25, 70, -40, -8, 33, 14, -2, -49, 21, 61, -29, 60, -73, -1, -86, 26, 74, 87, -39, 74, -13, -76, 8, -61, 16, -78, -39, 36, 53, -83, -10, 85].map((x) => x / 100),
  },
  {
    name: 'Chasers',
    note: 'Red is pulled towards yellow, yellow is pushed away from red, and neither cares about its own kind. Every red–yellow group becomes a little engine.',
    k: 2,
    matrix: [0, 1, -1, 0],
  },
  {
    name: 'Snakes',
    note: 'Each colour sticks to itself and is pulled slightly towards the next colour round the circle. Short rainbow chains form and slither. Works best sparse, so the radius is small.',
    k: 6,
    matrix: chain(6, 1, 0.2),
    neighbours: 10,
  },
  {
    name: 'Symmetric: it settles',
    note: 'The matrix equals its mirror image, so every push has an equal push back. Clusters form, then everything comes to rest.',
    k: 4,
    matrix: [0.8, -0.4, 0.3, -0.2, -0.4, 0.6, -0.5, 0.4, 0.3, -0.5, 0.5, 0.1, -0.2, 0.4, 0.1, 0.9],
  },
  {
    name: 'Rock, paper, scissors',
    note: 'Red chases yellow, yellow chases green, green chases red, and each flees its hunter. Fronts sweep across the world.',
    k: 3,
    matrix: [0.3, 1, -1, -1, 0.3, 1, 1, -1, 0.3],
  },
  {
    name: 'Gas',
    note: 'All zeros: only the short-range push acts. Particles spread out evenly and stop. A baseline to compare against.',
    k: 3,
    matrix: new Array(9).fill(0),
  },
];

// ------------------------------------------------------------------ particles

export interface Particles {
  x: Float32Array;
  y: Float32Array;
  vx: Float32Array;
  vy: Float32Array;
  type: Uint8Array;
}

/** Uniformly random positions at rest; colours assigned round-robin so every colour has the same count. */
export function initParticles(n: number, k: number, seed: number): Particles {
  const rand = rng(seed ^ 0x9e3779b9);
  const p: Particles = { x: new Float32Array(n), y: new Float32Array(n), vx: new Float32Array(n), vy: new Float32Array(n), type: new Uint8Array(n) };
  for (let i = 0; i < n; i++) { p.x[i] = rand(); p.y[i] = rand(); p.type[i] = i % k; }
  return p;
}

/** Mean speed and net drift (length of the average velocity), in world widths per time unit. */
export function motionStats(vx: ArrayLike<number>, vy: ArrayLike<number>): { speed: number; drift: number } {
  const n = vx.length;
  if (!n) return { speed: 0, drift: 0 };
  let s = 0, mx = 0, my = 0;
  for (let i = 0; i < n; i++) { s += Math.hypot(vx[i], vy[i]); mx += vx[i]; my += vy[i]; }
  return { speed: s / n, drift: Math.hypot(mx, my) / n };
}

/** CPU simulation on a torus, using a uniform grid of cells at least r wide so each particle only checks nearby cells. */
export class ParticleSim {
  p!: Particles;
  steps = 0;
  private start = new Int32Array(0);
  private order = new Int32Array(0);
  private nvx = new Float32Array(0);
  private nvy = new Float32Array(0);

  constructor(public params: PLParams) { this.reset(); }

  get n(): number { return this.p.x.length; }

  reset(): void {
    this.p = initParticles(this.params.n, this.params.k, this.params.seed);
    this.nvx = new Float32Array(this.params.n);
    this.nvy = new Float32Array(this.params.n);
    this.order = new Int32Array(this.params.n);
    this.steps = 0;
  }

  step(): void {
    const { k, r, beta, force, matrix } = this.params;
    const { x, y, vx, vy, type } = this.p;
    const n = x.length;
    const g = gridSize(r);
    const cells = g * g;
    if (this.start.length !== cells + 1) this.start = new Int32Array(cells + 1);
    const start = this.start, order = this.order;
    start.fill(0);
    const cellOf = (i: number) => Math.min(g - 1, (x[i] * g) | 0) * g + Math.min(g - 1, (y[i] * g) | 0);
    for (let i = 0; i < n; i++) start[cellOf(i) + 1]++;
    for (let c = 0; c < cells; c++) start[c + 1] += start[c];
    const cursor = start.slice(0, cells);
    for (let i = 0; i < n; i++) order[cursor[cellOf(i)]++] = i;

    const lo = g >= 3 ? -1 : 0, hi = g >= 3 ? 1 : g - 1;
    const fric = frictionFactor(this.params.friction);
    const scale = r * force;
    for (let i = 0; i < n; i++) {
      const xi = x[i], yi = y[i], row = type[i] * k;
      const cx = Math.min(g - 1, (xi * g) | 0), cy = Math.min(g - 1, (yi * g) | 0);
      let fx = 0, fy = 0;
      for (let ox = lo; ox <= hi; ox++) {
        const gx = (cx + ox + g) % g;
        for (let oy = lo; oy <= hi; oy++) {
          const c = gx * g + (cy + oy + g) % g;
          for (let s = start[c], e = start[c + 1]; s < e; s++) {
            const j = order[s];
            if (j === i) continue;
            let dx = x[j] - xi, dy = y[j] - yi;
            if (dx > 0.5) dx -= 1; else if (dx < -0.5) dx += 1;
            if (dy > 0.5) dy -= 1; else if (dy < -0.5) dy += 1;
            const d = Math.sqrt(dx * dx + dy * dy);
            if (d <= 0 || d >= r) continue;
            const f = forceCurve(d / r, matrix[row + type[j]], beta);
            fx += (dx / d) * f; fy += (dy / d) * f;
          }
        }
      }
      this.nvx[i] = vx[i] * fric + fx * scale * DT;
      this.nvy[i] = vy[i] * fric + fy * scale * DT;
    }
    for (let i = 0; i < n; i++) {
      vx[i] = this.nvx[i]; vy[i] = this.nvy[i];
      const nx = x[i] + vx[i] * DT, ny = y[i] + vy[i] * DT;
      x[i] = nx - Math.floor(nx); y[i] = ny - Math.floor(ny);
      if (x[i] >= 1) x[i] = 0; if (y[i] >= 1) y[i] = 0;
    }
    this.steps++;
  }
}

/** Rough label for what a run is doing, from its motion after settling in. */
export type Motion = 'still' | 'jiggling' | 'moving';
export function classifyMotion(speed: number, r: number): Motion {
  // Speeds are compared with the interaction radius per time unit.
  const rel = speed / r;
  if (rel < 0.02) return 'still';
  if (rel < 0.25) return 'jiggling';
  return 'moving';
}

// ------------------------------------------------- "Interesting only" filter

/**
 * How far a matrix is from symmetric, from 0 (i feels j exactly as j feels i,
 * for every pair) to 1 (every pair pulls in opposite directions). Symmetric
 * forces have an energy that friction can only lower, so those worlds always
 * settle into still or jiggling clumps.
 */
export function asymmetry(m: number[], k: number): number {
  let d = 0, s = 0;
  for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) {
    if (i === j) continue;
    d += Math.abs(m[i * k + j] - m[j * k + i]);
    s += Math.abs(m[i * k + j]);
  }
  return s ? d / (2 * s) : 0;
}

/** Below this asymmetry a matrix counts as near-symmetric (boring). */
export const MIN_ASYMMETRY = 0.25;

/** A short, small CPU run (250 particles, 300 steps, about 60 ms) classified by its final speed. */
export function quickMotion(k: number, matrix: number[], n = 250, steps = 300): Motion {
  const sim = new ParticleSim({ k, n, r: radiusFor(n, DEFAULTS.neighbours), friction: DEFAULTS.friction, force: DEFAULTS.force, beta: DEFAULTS.beta, seed: 1, matrix });
  for (let s = 0; s < steps; s++) sim.step();
  const m = motionStats(sim.p.vx, sim.p.vy);
  return classifyMotion(m.speed, sim.params.r);
}

/**
 * The Particle Life test: boring if the matrix is near-symmetric (skipped for
 * one colour, which has no pairs, or when `allowSymmetric`), or if a quick run
 * ends up frozen still.
 */
export function isInterestingMatrix(k: number, matrix: number[], allowSymmetric = false): boolean {
  if (k > 1 && !allowSymmetric && asymmetry(matrix, k) < MIN_ASYMMETRY) return false;
  return quickMotion(k, matrix) !== 'still';
}
