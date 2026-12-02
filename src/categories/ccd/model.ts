import { rng } from '../../lib/rng';

/** 2D cross product: u.x·v.y − u.y·v.x. Positive when v turns left from u. */
export const cross = (ux: number, uy: number, vx: number, vy: number) => ux * vy - uy * vx;

export interface Hit {
  /** How far along the step the hit happened, 0…1. */
  t: number;
  /** Where along the wall, 0 at A and 1 at B. */
  s: number;
}

/**
 * Where the step P0→P1 crosses the segment A→B. Solves P0 + t·d = A + s·e with
 * d = P1 − P0 and e = B − A. Crossing both sides with e and with d gives
 *   t = cross(A − P0, e) / cross(d, e),   s = cross(A − P0, d) / cross(d, e).
 * The paths cross when both lie in 0…1. Parallel paths (cross(d, e) = 0) never hit.
 */
export function segmentHit(p0x: number, p0y: number, p1x: number, p1y: number, ax: number, ay: number, bx: number, by: number): Hit | null {
  const dx = p1x - p0x, dy = p1y - p0y, ex = bx - ax, ey = by - ay;
  const den = cross(dx, dy, ex, ey);
  if (Math.abs(den) < 1e-14) return null;
  const wx = ax - p0x, wy = ay - p0y;
  const t = cross(wx, wy, ex, ey) / den, s = cross(wx, wy, dx, dy) / den;
  return t >= 0 && t <= 1 && s >= 0 && s <= 1 ? { t, s } : null;
}

/**
 * The same question when the wall moves too: its ends go from A0, B0 to A1, B1
 * during the step. The point is on the wall's line when cross(P(t) − A(t), B(t) − A(t)) = 0,
 * a quadratic in t. Take the earliest root in 0…1 where the point is between the ends.
 */
export function movingSegmentHit(
  p0x: number, p0y: number, p1x: number, p1y: number,
  a0x: number, a0y: number, b0x: number, b0y: number,
  a1x: number, a1y: number, b1x: number, b1y: number,
): Hit | null {
  const qx = p0x - a0x, qy = p0y - a0y;
  const dqx = (p1x - p0x) - (a1x - a0x), dqy = (p1y - p0y) - (a1y - a0y);
  const ex = b0x - a0x, ey = b0y - a0y;
  const dex = (b1x - a1x) - ex, dey = (b1y - a1y) - ey;
  const c = cross(qx, qy, ex, ey);
  const b = cross(qx, qy, dex, dey) + cross(dqx, dqy, ex, ey);
  const a = cross(dqx, dqy, dex, dey);
  const roots: number[] = [];
  if (Math.abs(a) < 1e-14) { if (Math.abs(b) > 1e-14) roots.push(-c / b); }
  else {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) { const r = Math.sqrt(disc); roots.push((-b - r) / (2 * a), (-b + r) / (2 * a)); }
  }
  roots.sort((x, y) => x - y);
  for (const t of roots) {
    if (t < 0 || t > 1) continue;
    const px = qx + dqx * t, py = qy + dqy * t, wx = ex + dex * t, wy = ey + dey * t;
    const len2 = wx * wx + wy * wy;
    if (len2 < 1e-18) continue;
    const s = (px * wx + py * wy) / len2;
    if (s >= 0 && s <= 1) return { t, s };
  }
  return null;
}

/** v' = v − (1 + bounce)·(v·n)·n: remove (bounce = 0) or flip (bounce = 1) the part of v going into the wall. */
export function reflect(vx: number, vy: number, nx: number, ny: number, bounce: number): [number, number] {
  const d = vx * nx + vy * ny;
  return [vx - (1 + bounce) * d * nx, vy - (1 + bounce) * d * ny];
}

// ------------------------------------------------------------------ world

export type Method = 'discrete' | 'swept' | 'swept-moving';

export const METHOD_NAMES: Record<Method, string> = {
  discrete: 'Discrete: check where it lands',
  swept: 'Swept: test the path (wall treated as still)',
  'swept-moving': 'Swept, with the wall’s motion',
};

export interface Params {
  /** Physics steps per second. */
  hz: number;
  /** Launch speed in world widths per second. */
  speed: number;
  bounce: number;
  /** Blade turns per second. */
  spin: number;
  /** Particles launched per second. */
  rate: number;
  gravity: boolean;
}

export const DEFAULT_PARAMS: Params = { hz: 30, speed: 1.6, bounce: 0.6, spin: 0.6, rate: 30, gravity: false };

export interface Wall { ax: number; ay: number; bx: number; by: number; kind: 'box' | 'thin' | 'rock' | 'blade' }

/** The radius of a particle for the discrete test (which needs some thickness to detect anything). */
export const RADIUS = 0.007;
export const THIN_X = 0.74;
const BLADE = { x: 0.45, y: 0.5, len: 0.17 };
const MARGIN = 1e-5;
export const GRID = 12;

export function staticWalls(): Wall[] {
  const w: Wall[] = [
    { ax: 0, ay: 0, bx: 1, by: 0, kind: 'box' }, { ax: 1, ay: 0, bx: 1, by: 1, kind: 'box' },
    { ax: 1, ay: 1, bx: 0, by: 1, kind: 'box' }, { ax: 0, ay: 1, bx: 0, by: 0, kind: 'box' },
    { ax: THIN_X, ay: 0, bx: THIN_X, by: 1, kind: 'thin' },
  ];
  // A few slanted rocks, like branches of a plant.
  const rocks = [[0.2, 0.15, 0.32, 0.28], [0.22, 0.85, 0.36, 0.74], [0.58, 0.12, 0.62, 0.3], [0.6, 0.88, 0.66, 0.7], [0.62, 0.3, 0.7, 0.36], [0.6, 0.7, 0.68, 0.64]];
  for (const [ax, ay, bx, by] of rocks) w.push({ ax, ay, bx, by, kind: 'rock' });
  return w;
}

export function bladeAt(time: number, spin: number): Wall {
  const a = time * spin * Math.PI * 2;
  const c = Math.cos(a) * BLADE.len, s = Math.sin(a) * BLADE.len;
  return { ax: BLADE.x - c, ay: BLADE.y - s, bx: BLADE.x + c, by: BLADE.y + s, kind: 'blade' };
}

export interface Particle {
  x: number; y: number; vx: number; vy: number;
  age: number;
  /** Positions at the last few steps, newest last. */
  trail: number[];
  id: number;
}

/** What the last step of one particle looked like, for the inspector. */
export interface StepLog {
  p0: [number, number];
  p1: [number, number];
  tested: number;
  hit: { wall: Wall; t: number; s: number; n: [number, number]; vIn: [number, number]; vOut: [number, number]; at: [number, number] } | null;
  leaked: boolean;
}

export interface Flash { x: number; y: number; age: number }

export class World {
  particles: Particle[] = [];
  walls = staticWalls();
  blade: Wall;
  time = 0;
  steps = 0;
  launched = 0;
  leaks = 0;
  tests = 0;
  testsBrute = 0;
  flashes: Flash[] = [];
  logs = new Map<number, StepLog>();
  /** Walls per grid cell for the broad phase. */
  cells: number[][] = [];
  private emitAcc = 0;
  private rand: () => number;

  constructor(public method: Method, public params: Params, seed = 1) {
    this.rand = rng(seed);
    this.blade = bladeAt(0, params.spin);
    this.bin();
  }

  /** Broad phase: list each wall in every grid cell its bounding box touches (the blade: its whole sweep this step). */
  private bin(bladeFrom?: Wall): void {
    this.cells = Array.from({ length: GRID * GRID }, () => []);
    const all = this.allWalls();
    all.forEach((w, i) => {
      let x0 = Math.min(w.ax, w.bx), x1 = Math.max(w.ax, w.bx), y0 = Math.min(w.ay, w.by), y1 = Math.max(w.ay, w.by);
      if (w.kind === 'blade' && bladeFrom) {
        x0 = Math.min(x0, bladeFrom.ax, bladeFrom.bx); x1 = Math.max(x1, bladeFrom.ax, bladeFrom.bx);
        y0 = Math.min(y0, bladeFrom.ay, bladeFrom.by); y1 = Math.max(y1, bladeFrom.ay, bladeFrom.by);
        // The tips sweep an arc that bulges past the chord; the blade's whole circle is safe.
        x0 = Math.min(x0, BLADE.x - BLADE.len); x1 = Math.max(x1, BLADE.x + BLADE.len);
        y0 = Math.min(y0, BLADE.y - BLADE.len); y1 = Math.max(y1, BLADE.y + BLADE.len);
      }
      const pad = RADIUS * 1.5;
      const cx0 = cellOf(x0 - pad), cx1 = cellOf(x1 + pad), cy0 = cellOf(y0 - pad), cy1 = cellOf(y1 + pad);
      for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) this.cells[cy * GRID + cx].push(i);
    });
  }

  allWalls(): Wall[] { return [...this.walls, this.blade]; }

  /** Walls in the cells along the step from (x0,y0) to (x1,y1), found by walking the grid (DDA). */
  candidates(x0: number, y0: number, x1: number, y1: number): Set<number> {
    const out = new Set<number>();
    for (const c of cellsAlong(x0, y0, x1, y1)) for (const w of this.cells[c]) out.add(w);
    return out;
  }

  step(): void {
    const p = this.params;
    const dt = 1 / p.hz;
    const before = this.blade;
    this.time += dt;
    this.blade = bladeAt(this.time, p.spin);
    this.bin(before);
    const walls = this.allWalls();
    const bladeIdx = walls.length - 1;
    // Emit.
    this.emitAcc += p.rate * dt;
    while (this.emitAcc >= 1 && this.particles.length < 600) {
      this.emitAcc -= 1;
      const a = (this.rand() - 0.5) * 1.1;
      const sp = p.speed * (0.85 + this.rand() * 0.3);
      this.particles.push({ x: 0.05, y: 0.5 + (this.rand() - 0.5) * 0.1, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, age: 0, trail: [], id: this.launched++ });
    }
    const g = p.gravity ? -1.2 : 0;
    for (const q of this.particles) {
      q.vy += g * dt;
      const log: StepLog = { p0: [q.x, q.y], p1: [q.x + q.vx * dt, q.y + q.vy * dt], tested: 0, hit: null, leaked: false };
      // The path actually taken this step: start, any bounce points, end.
      const path = [q.x, q.y];
      if (this.method === 'discrete') this.moveDiscrete(q, dt, walls, log);
      else this.moveSwept(q, dt, walls, bladeIdx, before, log, path);
      path.push(q.x, q.y);
      // Ground truth: did any straight piece of that path pass through a wall?
      let crossed = false;
      for (let i = 0; i + 3 < path.length && !crossed; i += 2) crossed = crossedStill(path[i], path[i + 1], path[i + 2], path[i + 3], walls, bladeIdx);
      crossed ||= crossedBlade(path[0], path[1], q.x, q.y, before, this.blade);
      if (crossed) {
        log.leaked = true;
        this.leaks++;
        this.flashes.push({ x: q.x, y: q.y, age: 0 });
      }
      q.trail.push(q.x, q.y);
      if (q.trail.length > 16) q.trail.splice(0, 2);
      q.age += dt;
      this.testsBrute += walls.length;
      this.tests += log.tested;
      this.logs.set(q.id, log);
    }
    // Retire old particles and anything that escaped the box.
    this.particles = this.particles.filter((q) => {
      const keep = q.age < 7 && q.x > -0.05 && q.x < 1.05 && q.y > -0.05 && q.y < 1.05;
      if (!keep) this.logs.delete(q.id);
      return keep;
    });
    for (const f of this.flashes) f.age += dt;
    this.flashes = this.flashes.filter((f) => f.age < 0.8);
    this.steps++;
  }

  /** Move to the landing spot, then push out of any wall the particle overlaps. */
  private moveDiscrete(q: Particle, dt: number, walls: Wall[], log: StepLog): void {
    q.x += q.vx * dt; q.y += q.vy * dt;
    const cand = this.candidates(q.x, q.y, q.x, q.y);
    log.tested = cand.size;
    for (const i of cand) {
      const w = walls[i];
      const ex = w.bx - w.ax, ey = w.by - w.ay, len2 = ex * ex + ey * ey;
      const s = Math.max(0, Math.min(1, ((q.x - w.ax) * ex + (q.y - w.ay) * ey) / len2));
      const cx = w.ax + ex * s, cy = w.ay + ey * s;
      const dx = q.x - cx, dy = q.y - cy, d = Math.hypot(dx, dy);
      if (d >= RADIUS || d < 1e-12) continue;
      // Push out along the line from the wall to the particle: whichever side it is on now.
      const nx = dx / d, ny = dy / d;
      const vIn: [number, number] = [q.vx, q.vy];
      const [wvx, wvy] = w.kind === 'blade' ? this.bladeVelocity(cx, cy) : [0, 0];
      const rv = reflect(q.vx - wvx, q.vy - wvy, nx, ny, this.params.bounce);
      if ((q.vx - wvx) * nx + (q.vy - wvy) * ny < 0) { q.vx = rv[0] + wvx; q.vy = rv[1] + wvy; }
      q.x = cx + nx * RADIUS; q.y = cy + ny * RADIUS;
      log.hit = { wall: w, t: 1, s, n: [nx, ny], vIn, vOut: [q.vx, q.vy], at: [cx, cy] };
    }
  }

  /** Find the earliest wall crossed along the step, stop just before it, bounce, and use up the rest of the step. */
  private moveSwept(q: Particle, dt: number, walls: Wall[], bladeIdx: number, bladeBefore: Wall, log: StepLog, path: number[]): void {
    let left = 1;
    for (let iter = 0; iter < 4 && left > 1e-6; iter++) {
      const x1 = q.x + q.vx * dt * left, y1 = q.y + q.vy * dt * left;
      const cand = this.candidates(q.x, q.y, x1, y1);
      log.tested += cand.size;
      let best: Hit | null = null, bw = -1;
      // Where the blade is at the start of what's left of the step.
      const tStart = 1 - left;
      for (const i of cand) {
        const w = walls[i];
        let hit: Hit | null;
        if (i === bladeIdx && this.method === 'swept-moving') {
          const a0x = lerp(bladeBefore.ax, w.ax, tStart), a0y = lerp(bladeBefore.ay, w.ay, tStart), b0x = lerp(bladeBefore.bx, w.bx, tStart), b0y = lerp(bladeBefore.by, w.by, tStart);
          hit = movingSegmentHit(q.x, q.y, x1, y1, a0x, a0y, b0x, b0y, w.ax, w.ay, w.bx, w.by);
        } else {
          hit = segmentHit(q.x, q.y, x1, y1, w.ax, w.ay, w.bx, w.by);
        }
        if (hit && hit.t > 1e-9 && (!best || hit.t < best.t)) { best = hit; bw = i; }
      }
      if (!best) { q.x = x1; q.y = y1; return; }
      const w = walls[bw];
      const tw = this.method === 'swept-moving' && bw === bladeIdx ? tStart + best.t * left : 1;
      const ax = bw === bladeIdx ? lerp(bladeBefore.ax, w.ax, tw) : w.ax, ay = bw === bladeIdx ? lerp(bladeBefore.ay, w.ay, tw) : w.ay;
      const bx = bw === bladeIdx ? lerp(bladeBefore.bx, w.bx, tw) : w.bx, by = bw === bladeIdx ? lerp(bladeBefore.by, w.by, tw) : w.by;
      const hx = q.x + (x1 - q.x) * best.t, hy = q.y + (y1 - q.y) * best.t;
      // Normal pointing back to the side the particle came from.
      let nx = -(by - ay), ny = bx - ax;
      const nl = Math.hypot(nx, ny) || 1;
      nx /= nl; ny /= nl;
      // Which side the particle started on, judged against the wall where it was then
      // (a moving wall may have swept past the particle's old position by the time of the hit).
      const sa = bw === bladeIdx ? [lerp(bladeBefore.ax, w.ax, tStart), lerp(bladeBefore.ay, w.ay, tStart), lerp(bladeBefore.bx, w.bx, tStart), lerp(bladeBefore.by, w.by, tStart)] : [w.ax, w.ay, w.bx, w.by];
      // n = (−e.y, e.x) points to where cross(e, p − A) > 0.
      if (cross(sa[2] - sa[0], sa[3] - sa[1], q.x - sa[0], q.y - sa[1]) < 0) { nx = -nx; ny = -ny; }
      // The wall's velocity at the hit point, from how its ends move during the step.
      const moving = bw === bladeIdx && this.method === 'swept-moving';
      const wvx = moving ? ((1 - best.s) * (w.ax - bladeBefore.ax) + best.s * (w.bx - bladeBefore.bx)) / dt : 0;
      const wvy = moving ? ((1 - best.s) * (w.ay - bladeBefore.ay) + best.s * (w.by - bladeBefore.by)) / dt : 0;
      const vIn: [number, number] = [q.vx, q.vy];
      const rv = reflect(q.vx - wvx, q.vy - wvy, nx, ny, this.params.bounce);
      q.vx = rv[0] + wvx; q.vy = rv[1] + wvy;
      // A moving wall may also push the particle: make sure it leaves at least as fast as the wall.
      const vn = q.vx * nx + q.vy * ny, wn = wvx * nx + wvy * ny;
      if (vn < wn + 0.02) { q.vx += (wn + 0.02 - vn) * nx; q.vy += (wn + 0.02 - vn) * ny; }
      q.x = hx + nx * MARGIN * 10; q.y = hy + ny * MARGIN * 10;
      path.push(q.x, q.y);
      if (!log.hit) log.hit = { wall: w, t: tStart + best.t * left, s: best.s, n: [nx, ny], vIn, vOut: [q.vx, q.vy], at: [hx, hy] };
      left *= 1 - best.t;
    }
  }

  private bladeVelocity(x: number, y: number): [number, number] {
    const om = this.params.spin * Math.PI * 2;
    return [-om * (y - BLADE.y), om * (x - BLADE.x)];
  }
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function cellOf(v: number): number {
  return Math.max(0, Math.min(GRID - 1, Math.floor(v * GRID)));
}

/** Grid cells a segment passes through, in order (Amanatides & Woo's voxel walk). */
export function cellsAlong(x0: number, y0: number, x1: number, y1: number): number[] {
  let cx = cellOf(x0), cy = cellOf(y0);
  const ex = cellOf(x1), ey = cellOf(y1);
  const out = [cy * GRID + cx];
  const dx = x1 - x0, dy = y1 - y0;
  const stepX = dx > 0 ? 1 : -1, stepY = dy > 0 ? 1 : -1;
  const tdx = dx !== 0 ? Math.abs(1 / GRID / dx) : Infinity, tdy = dy !== 0 ? Math.abs(1 / GRID / dy) : Infinity;
  let tmx = dx !== 0 ? ((dx > 0 ? (cx + 1) / GRID : cx / GRID) - x0) / dx : Infinity;
  let tmy = dy !== 0 ? ((dy > 0 ? (cy + 1) / GRID : cy / GRID) - y0) / dy : Infinity;
  let guard = 0;
  while ((cx !== ex || cy !== ey) && guard++ < GRID * 4) {
    if (tmx < tmy) { cx += stepX; tmx += tdx; } else { cy += stepY; tmy += tdy; }
    if (cx < 0 || cy < 0 || cx >= GRID || cy >= GRID) break;
    out.push(cy * GRID + cx);
  }
  return out;
}

/** Ground truth for still walls: does the straight move from (x0,y0) to (x1,y1) cross any of them? */
export function crossedStill(x0: number, y0: number, x1: number, y1: number, walls: Wall[], skip = -1): boolean {
  return walls.some((w, i) => i !== skip && !!segmentHit(x0, y0, x1, y1, w.ax, w.ay, w.bx, w.by));
}

/**
 * Ground truth for the spinning blade: did the particle switch sides of the
 * blade while staying within its reach (so it can't have gone round the tip)?
 */
export function crossedBlade(x0: number, y0: number, x1: number, y1: number, before: Wall, after: Wall): boolean {
  const r = BLADE.len;
  if (Math.hypot(x0 - BLADE.x, y0 - BLADE.y) > r || Math.hypot(x1 - BLADE.x, y1 - BLADE.y) > r) return false;
  const s0 = cross(before.bx - before.ax, before.by - before.ay, x0 - before.ax, y0 - before.ay);
  const s1 = cross(after.bx - after.ax, after.by - after.ay, x1 - after.ax, y1 - after.ay);
  return s0 * s1 < 0;
}
