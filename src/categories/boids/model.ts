import { rng } from '../../lib/rng';

/**
 * Flocking. Two models of self-propelled particles in a wrap-around square:
 *
 * - **Boids** (Craig Reynolds, 1987): each bird steers by three local rules
 *   within its field of view: separation (don't crowd neighbours), alignment
 *   (match their heading) and cohesion (move towards their centre).
 * - **Vicsek** (Tamás Vicsek et al., 1995): every particle moves at the same
 *   speed and simply takes the average heading of everything within reach,
 *   plus random noise.
 *
 * The CPU version here and the WebGPU version in gpu.ts do the same update,
 * with the same per-boid random numbers.
 */

export type FlockModel = 'boids' | 'vicsek';

export interface FlockParams {
  model: FlockModel;
  n: number;
  /** Perception radius, as a fraction of the world's width. */
  r: number;
  /** Separation acts within sep · r. */
  sep: number;
  /** Rule weights (boids). */
  wAlign: number;
  wCohesion: number;
  wSeparation: number;
  /** Cruising speed in world widths per time unit. */
  speed: number;
  /** Field of view in degrees (360 = all round). */
  fov: number;
  /** Random turning, 0 to 1. For Vicsek it is η / 2π. */
  noise: number;
  /** Number of species (colours), 1 to 4. */
  species: number;
  /** Align and gather only with your own species, and keep away from the others. */
  ownKind: boolean;
  seed: number;
}

export const DT = 1 / 60;
export const MAX_SPECIES = 4;
/** Boids turn at most this fast (in units of speed per time unit). */
export const MAX_STEER = 4;

export const DEFAULT_FLOCK: FlockParams = {
  model: 'boids', n: 3000, r: 0.04, sep: 0.4, wAlign: 1, wCohesion: 0.6, wSeparation: 1.6, speed: 0.12, fov: 270, noise: 0.05, species: 1, ownKind: true, seed: 1,
};

export interface Birds { x: Float32Array; y: Float32Array; vx: Float32Array; vy: Float32Array; type: Uint8Array }

export function initBirds(n: number, species: number, speed: number, seed: number): Birds {
  const rand = rng(seed ^ 0x51ed270b);
  const b: Birds = { x: new Float32Array(n), y: new Float32Array(n), vx: new Float32Array(n), vy: new Float32Array(n), type: new Uint8Array(n) };
  for (let i = 0; i < n; i++) {
    b.x[i] = rand(); b.y[i] = rand();
    const a = rand() * Math.PI * 2;
    b.vx[i] = Math.cos(a) * speed; b.vy[i] = Math.sin(a) * speed;
    b.type[i] = i % species;
  }
  return b;
}

/** Random number in [0, 1) for bird i at step t (PCG hash, identical in WGSL). */
export function birdRand(i: number, t: number): number {
  let s = (Math.imul(i, 747796405) + Math.imul(t, 2891336453) + 1) >>> 0;
  s = (Math.imul(s, 747796405) + 2891336453) >>> 0;
  let w = Math.imul((s >>> ((s >>> 28) + 4)) ^ s, 277803737) >>> 0;
  w = ((w >>> 22) ^ w) >>> 0;
  return w / 4294967296;
}

export function gridSize(r: number): number {
  return Math.max(1, Math.min(128, Math.floor(1 / r)));
}

/** Order parameter: length of the average heading, 1 when all fly the same way, near 0 when headings are random. */
export function polarisation(vx: ArrayLike<number>, vy: ArrayLike<number>): number {
  let sx = 0, sy = 0;
  const n = vx.length;
  for (let i = 0; i < n; i++) { const s = Math.hypot(vx[i], vy[i]) || 1; sx += vx[i] / s; sy += vy[i] / s; }
  return n ? Math.hypot(sx, sy) / n : 0;
}

/** CPU simulation with a uniform grid of cells at least r wide. */
export class FlockSim {
  b!: Birds;
  steps = 0;
  private start = new Int32Array(0);
  private order = new Int32Array(0);
  private nvx = new Float32Array(0);
  private nvy = new Float32Array(0);
  /** Pointer that scares birds: x, y in world units, or null. */
  scare: [number, number] | null = null;

  constructor(public p: FlockParams) { this.reset(); }

  reset(): void {
    this.b = initBirds(this.p.n, this.p.species, this.p.speed, this.p.seed);
    this.nvx = new Float32Array(this.p.n);
    this.nvy = new Float32Array(this.p.n);
    this.order = new Int32Array(this.p.n);
    this.steps = 0;
  }

  step(): void {
    const p = this.p;
    const { x, y, vx, vy, type } = this.b;
    const n = x.length;
    const r = p.r, g = gridSize(r), cells = g * g;
    if (this.start.length !== cells + 1) this.start = new Int32Array(cells + 1);
    const start = this.start, order = this.order;
    start.fill(0);
    const cellOf = (i: number) => Math.min(g - 1, (x[i] * g) | 0) * g + Math.min(g - 1, (y[i] * g) | 0);
    for (let i = 0; i < n; i++) start[cellOf(i) + 1]++;
    for (let c = 0; c < cells; c++) start[c + 1] += start[c];
    const cursor = start.slice(0, cells);
    for (let i = 0; i < n; i++) order[cursor[cellOf(i)]++] = i;
    const lo = g >= 3 ? -1 : 0, hi = g >= 3 ? 1 : g - 1;
    const cosFov = Math.cos((Math.min(360, p.fov) / 2) * Math.PI / 180);
    const sepR = p.sep * r;
    for (let i = 0; i < n; i++) {
      const xi = x[i], yi = y[i], vxi = vx[i], vyi = vy[i];
      const sp = Math.hypot(vxi, vyi) || 1;
      const hx = vxi / sp, hy = vyi / sp;
      const cx = Math.min(g - 1, (xi * g) | 0), cy = Math.min(g - 1, (yi * g) | 0);
      // ax, ay: summed headings; mx, my: summed offsets; sx, sy: separation; m: count
      let ax = p.model === 'vicsek' ? hx : 0, ay = p.model === 'vicsek' ? hy : 0, mx = 0, my = 0, sx = 0, sy = 0, m = 0;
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
            if (d >= r || d <= 0) continue;
            const spj = Math.hypot(vx[j], vy[j]) || 1;
            if (p.model === 'vicsek') { ax += vx[j] / spj; ay += vy[j] / spj; continue; }
            if ((dx * hx + dy * hy) / d < cosFov) continue;
            const same = !p.ownKind || type[j] === type[i];
            if (same) { ax += vx[j] / spj; ay += vy[j] / spj; mx += dx; my += dy; m++; }
            const sr = same ? sepR : r;
            if (d < sr) { const w = (1 - d / sr) / d; sx -= dx * w; sy -= dy * w; }
          }
        }
      }
      const noise = birdRand(i, this.steps);
      let nvx: number, nvy: number;
      if (p.model === 'vicsek') {
        const th = Math.atan2(ay, ax) + p.noise * Math.PI * (2 * noise - 1);
        nvx = Math.cos(th) * p.speed; nvy = Math.sin(th) * p.speed;
      } else {
        let fx = 0, fy = 0;
        const toward = (tx: number, ty: number, w: number) => {
          const l = Math.hypot(tx, ty);
          if (l > 0 && w) { fx += w * (tx / l * p.speed - vxi); fy += w * (ty / l * p.speed - vyi); }
        };
        if (m) { toward(ax, ay, p.wAlign); toward(mx, my, p.wCohesion); }
        toward(sx, sy, p.wSeparation);
        if (this.scare) {
          let dx = xi - this.scare[0], dy = yi - this.scare[1];
          if (dx > 0.5) dx -= 1; else if (dx < -0.5) dx += 1;
          if (dy > 0.5) dy -= 1; else if (dy < -0.5) dy += 1;
          if (Math.hypot(dx, dy) < 3 * r) toward(dx, dy, 6);
        }
        // Limit the turning force, then add random turning and keep the speed.
        const f = Math.hypot(fx, fy), lim = MAX_STEER * p.speed;
        if (f > lim) { fx *= lim / f; fy *= lim / f; }
        nvx = vxi + fx * DT; nvy = vyi + fy * DT;
        const turn = p.noise * 0.5 * (2 * noise - 1);
        const c = Math.cos(turn), s = Math.sin(turn);
        [nvx, nvy] = [nvx * c - nvy * s, nvx * s + nvy * c];
        const v = Math.hypot(nvx, nvy) || 1;
        const target = Math.min(p.speed * 1.5, Math.max(p.speed * 0.5, v));
        nvx *= target / v; nvy *= target / v;
      }
      this.nvx[i] = nvx; this.nvy[i] = nvy;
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

export interface FlockPreset { name: string; note: string; p: Partial<FlockParams> }

export const FLOCK_PRESETS: FlockPreset[] = [
  { name: 'Flock', note: 'Reynolds’ three rules in balance: birds gather into flocks that turn, merge and split.', p: {} },
  { name: 'No alignment: a swarm', note: 'Separation and cohesion only. Birds gather into buzzing clouds, but each cloud goes nowhere because nobody matches headings.', p: { wAlign: 0, wCohesion: 1 } },
  { name: 'Alignment only', note: 'No cohesion, no separation: birds line up into long streams that flow in one direction, but don’t clump.', p: { wAlign: 1, wCohesion: 0, wSeparation: 0 } },
  { name: 'Gas', note: 'No rules at all, just random turning: a gas of independent walkers.', p: { wAlign: 0, wCohesion: 0, wSeparation: 0, noise: 0.5 } },
  { name: 'Two species', note: 'Two kinds of birds that flock with their own kind and keep away from the other.', p: { species: 2, ownKind: true } },
  { name: 'Four species', note: 'Four flocks share the sky.', p: { species: 4, ownKind: true, n: 4000 } },
  { name: 'Vicsek, low noise', note: 'Vicsek’s model: copy the average heading of everything within reach, plus noise. With little noise the whole system ends up moving one way.', p: { model: 'vicsek', noise: 0.1, n: 4000, r: 0.03 } },
  { name: 'Vicsek, high noise', note: 'The same with strong noise: headings stay random and there is no collective motion.', p: { model: 'vicsek', noise: 0.8, n: 4000, r: 0.03 } },
  { name: 'Vicsek, near the transition', note: 'Moving bands appear and dissolve: the system is near its phase transition between order and disorder.', p: { model: 'vicsek', noise: 0.45, n: 8000, r: 0.02 } },
];

const num = (q: URLSearchParams, k: string, d: number, lo: number, hi: number) => {
  const v = Number(q.get(k));
  return q.has(k) && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
};

export function flockFromQuery(q: URLSearchParams): FlockParams {
  const d = DEFAULT_FLOCK;
  return {
    model: q.get('m') === 'vicsek' ? 'vicsek' : 'boids',
    n: Math.round(num(q, 'n', d.n, 10, 100000)),
    r: num(q, 'r', d.r, 0.005, 0.2),
    sep: num(q, 'sep', d.sep, 0.05, 1),
    wAlign: num(q, 'wa', d.wAlign, 0, 5),
    wCohesion: num(q, 'wc', d.wCohesion, 0, 5),
    wSeparation: num(q, 'ws', d.wSeparation, 0, 5),
    speed: num(q, 'v', d.speed, 0.01, 0.5),
    fov: num(q, 'fov', d.fov, 30, 360),
    noise: num(q, 'eta', d.noise, 0, 1),
    species: Math.round(num(q, 'k', d.species, 1, MAX_SPECIES)),
    ownKind: q.get('own') !== '0',
    seed: Math.round(num(q, 'seed', d.seed, 0, 1e9)),
  };
}

export function flockToQuery(p: FlockParams, withN = true): URLSearchParams {
  const d = DEFAULT_FLOCK;
  const q = new URLSearchParams();
  if (p.model !== d.model) q.set('m', p.model);
  if (withN && p.n !== d.n) q.set('n', String(p.n));
  const put = (k: string, v: number, dv: number) => { if (v !== dv) q.set(k, String(v)); };
  put('r', p.r, d.r); put('sep', p.sep, d.sep); put('wa', p.wAlign, d.wAlign); put('wc', p.wCohesion, d.wCohesion);
  put('ws', p.wSeparation, d.wSeparation); put('v', p.speed, d.speed); put('fov', p.fov, d.fov); put('eta', p.noise, d.noise);
  put('k', p.species, d.species);
  if (!p.ownKind) q.set('own', '0');
  q.set('seed', String(p.seed));
  return q;
}
