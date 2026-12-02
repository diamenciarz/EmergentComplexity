import { rng } from '../../lib/rng';
import { parseRules, Rule } from '../hypergraph/model';
import { AMMO, FOOD, TICKS_PER_SECOND, WOOD } from './world';

/**
 * Plants: small hypergraphs rewritten by a Wolfram-model rule, rooted at a point
 * in the world and laid out by springs. Each vertex has a colour, so particles
 * feel the plant through the attraction matrix like any other particle (wood,
 * plus the odd green "fruit" or yellow "pod" vertex).
 *
 * A plant only grows where it is fed. Each plant feeds on one particle colour:
 * the GPU counts how long particles of that colour touch each vertex, and once
 * a vertex has had enough contact, the rule is applied once at a match that
 * includes it. Older branches are less and less likely to grow (growth odds
 * fall with the age of the matched edges), and each plant has a size limit, so
 * plants mature instead of exploding.
 */

export interface PlantRuleDef { name: string; rule: string; init: number[][] }

/** The rules plants can grow by. The first is the 2₂ → 4₂ "branching growth" rule from the hypergraph explorer. */
export const PLANT_RULES: PlantRuleDef[] = [
  { name: 'Branching growth (2₂ → 4₂)', rule: '{{x,y},{x,z}} -> {{x,z},{x,w},{y,w},{z,w}}', init: [[0, 1], [0, 2]] },
  { name: 'Binary tree (1₂ → 2₂)', rule: '{{x,y}} -> {{x,y},{y,z}}', init: [[0, 1]] },
  { name: 'Path doubling (2₂ → 4₂)', rule: '{{x,y},{y,z}} -> {{w,y},{y,z},{z,w},{x,w}}', init: [[0, 1], [1, 2]] },
];

export const PLANT = {
  /** Vertex slots per plant (its size limit). */
  cap: 110,
  /** Particle-steps of contact a vertex needs before it can trigger growth. */
  hunger: 900,
  /** Growth odds halve for every this many seconds of age of the matched edges. */
  halfLife: 40,
  /** Spring rest length, as a multiple of the interaction radius. */
  spacing: 0.55,
  fruit: 0.12,
  pod: 0.06,
  /** Chance that a new vertex takes root where it lands. */
  anchorChance: 0.04,
  /** Seconds after which a vertex hardens in place, like old wood. */
  anchorAge: 120,
  /** Particle-steps of contact (any amount of feeding) after which a vertex takes root. */
  anchorTouch: 1200,
  /** How far a push from particles moves a vertex: plants are heavier than particles. */
  pushGain: 0.25,
  /** Ship: unanchored vertices within this many ship radii are shoved aside. */
  shove: 3,
};

export interface Plant {
  id: number;
  ruleName: string;
  rule: Rule;
  /** Edges as vertex ids, and the tick each edge was made. */
  edges: number[][];
  born: number[];
  /** Vertex id → slot (0..cap-1) within this plant. */
  slot: Map<number, number>;
  ids: number[];
  xs: number[];
  ys: number[];
  vx: number[];
  vy: number[];
  colour: number[];
  /** Anchored vertices stay where they are; the springs only move the rest. The first vertex is always anchored. */
  anchored: boolean[];
  /** Tick each vertex appeared. */
  vborn: number[];
  /** The particle colour this plant feeds on. */
  feed: number;
  root: number;
  rootX: number;
  rootY: number;
  nextId: number;
  rand: () => number;
  /** Total contact recorded per slot at the last growth check. */
  lastTouch: number[];
  growthEvents: number;
  /** Layout energy: >0 while springs are still settling. */
  heat: number;
}

const wrap = (x: number) => x - Math.floor(x);
const wrapd = (d: number) => d - Math.round(d);

export function makePlants(seed: number, r: number, count?: number): Plant[] {
  const rand = rng((seed ^ 0x9147a) >>> 0);
  const n = count ?? 5 + Math.floor(rand() * 4);
  const out: Plant[] = [];
  for (let p = 0; p < n; p++) {
    const def = PLANT_RULES[Math.floor(rand() * PLANT_RULES.length)];
    const plant: Plant = {
      id: p, ruleName: def.name, rule: parseRules(def.rule)[0], edges: [], born: [], slot: new Map(), ids: [], xs: [], ys: [], vx: [], vy: [], colour: [], anchored: [], vborn: [],
      feed: [2, 3, 4][Math.floor(rand() * 3)], root: 0, rootX: rand(), rootY: rand(), nextId: 0, rand: rng(Math.floor(rand() * 2 ** 31)), lastTouch: [], growthEvents: 0, heat: 1,
    };
    for (const e of def.init) addEdge(plant, e.slice(), 0, r);
    plant.nextId = Math.max(...def.init.flat()) + 1;
    // A seedling: a few growth events before the map starts.
    const sprout = 6 + Math.floor(rand() * 10);
    for (let g = 0; g < sprout; g++) grow(plant, plant.ids[Math.floor(plant.rand() * plant.ids.length)], 0, r, true);
    relax(plant, r, 400);
    out.push(plant);
  }
  return out;
}

function addVertex(p: Plant, id: number, near: number[], r: number, tick: number): void {
  if (p.slot.has(id)) return;
  const s = p.ids.length;
  p.slot.set(id, s);
  p.ids.push(id);
  let x = p.rootX, y = p.rootY;
  const known = near.filter((v) => p.slot.has(v) && v !== id);
  if (known.length) {
    // Start next to existing neighbours, nudged away from the root so branches grow outward.
    let sx = 0, sy = 0;
    for (const v of known) { const j = p.slot.get(v)!; sx += wrapd(p.xs[j] - p.rootX); sy += wrapd(p.ys[j] - p.rootY); }
    sx /= known.length; sy /= known.length;
    const len = Math.hypot(sx, sy);
    const step = PLANT.spacing * r;
    // Direction: away from the root, turned by up to ±46°; any direction next to the root itself.
    const base = len > 1e-9 ? Math.atan2(sy, sx) + (p.rand() - 0.5) * 1.6 : p.rand() * Math.PI * 2;
    x = p.rootX + sx + Math.cos(base) * step;
    y = p.rootY + sy + Math.sin(base) * step;
  } else if (p.ids.length > 1) {
    const b = p.rand() * Math.PI * 2;
    x += Math.cos(b) * PLANT.spacing * r; y += Math.sin(b) * PLANT.spacing * r;
  }
  p.xs.push(wrap(x)); p.ys.push(wrap(y)); p.vx.push(0); p.vy.push(0);
  const roll = p.rand();
  p.colour.push(s === 0 ? WOOD : roll < PLANT.fruit ? FOOD : roll < PLANT.fruit + PLANT.pod ? AMMO : WOOD);
  p.lastTouch.push(0);
  p.anchored.push(s === 0 || p.rand() < PLANT.anchorChance);
  p.vborn.push(tick);
}

function addEdge(p: Plant, e: number[], tick: number, r: number): void {
  for (const v of e) addVertex(p, v, e, r, tick);
  p.edges.push(e);
  p.born.push(tick);
}

/**
 * Applies the plant's rule once, at a match that includes vertex `v`. With `force`, age doesn't
 * matter (used for the seedling). Returns true if the plant grew.
 */
export function grow(p: Plant, v: number, tick: number, r: number, force = false): boolean {
  const lhs = p.rule.lhs;
  if (p.ids.length + countFresh(p.rule) > PLANT.cap) return false;
  // Candidate edges: those touching v, then those touching their vertices (enough for 1- and 2-edge rules).
  const near = new Set<number>();
  p.edges.forEach((e, i) => { if (e.includes(v)) near.add(i); });
  if (lhs.length > 1) {
    const verts = new Set<number>();
    for (const i of near) for (const x of p.edges[i]) verts.add(x);
    p.edges.forEach((e, i) => { if (e.some((x) => verts.has(x))) near.add(i); });
  }
  const cand = [...near];
  // Shuffle with the plant's own random stream so the choice of branch is reproducible.
  for (let i = cand.length - 1; i > 0; i--) { const j = Math.floor(p.rand() * (i + 1)); [cand[i], cand[j]] = [cand[j], cand[i]]; }

  const chosen: number[] = [];
  const bind = new Map<string, number>();
  const search = (k: number): boolean => {
    if (k === lhs.length) return chosen.some((ei) => p.edges[ei].includes(v));
    for (const ei of cand) {
      if (chosen.includes(ei)) continue;
      const e = p.edges[ei], pat = lhs[k];
      if (e.length !== pat.length) continue;
      const added: string[] = [];
      let ok = true;
      for (let j = 0; j < pat.length && ok; j++) {
        const b = bind.get(pat[j]);
        if (b === undefined) { bind.set(pat[j], e[j]); added.push(pat[j]); } else if (b !== e[j]) ok = false;
      }
      if (ok) { chosen.push(ei); if (search(k + 1)) return true; chosen.pop(); }
      for (const a of added) bind.delete(a);
    }
    return false;
  };
  if (!search(0)) return false;

  if (!force) {
    const age = Math.max(...chosen.map((ei) => (tick - p.born[ei]) / TICKS_PER_SECOND));
    if (p.rand() > Math.pow(0.5, age / PLANT.halfLife)) return false;
  }
  const fresh = new Map<string, number>();
  const produced = p.rule.rhs.map((pat) => pat.map((x) => bind.get(x) ?? fresh.get(x) ?? (fresh.set(x, p.nextId++), fresh.get(x)!)));
  const keep = p.edges.map((_, i) => !chosen.includes(i));
  p.edges = p.edges.filter((_, i) => keep[i]);
  p.born = p.born.filter((_, i) => keep[i]);
  for (const e of produced) addEdge(p, e, tick, r);
  p.growthEvents++;
  p.heat = 1;
  return true;
}

function countFresh(rule: Rule): number {
  const l = new Set(rule.lhs.flat());
  return new Set(rule.rhs.flat().filter((x) => !l.has(x))).size;
}

/** Spring layout in world units: edges pull to the rest length, nearby vertices push apart, the root stays put. */
export function relax(p: Plant, r: number, iterations: number): void {
  const L = PLANT.spacing * r;
  const n = p.ids.length;
  for (let it = 0; it < iterations; it++) {
    const fx = new Float64Array(n), fy = new Float64Array(n);
    for (const e of p.edges) {
      for (let j = 0; j + 1 < e.length; j++) {
        const a = p.slot.get(e[j])!, b = p.slot.get(e[j + 1])!;
        if (a === b) continue;
        const dx = wrapd(p.xs[b] - p.xs[a]), dy = wrapd(p.ys[b] - p.ys[a]);
        const d = Math.hypot(dx, dy) || 1e-9;
        const f = (d - L) / L * 0.5;
        fx[a] += (dx / d) * f; fy[a] += (dy / d) * f;
        fx[b] -= (dx / d) * f; fy[b] -= (dy / d) * f;
      }
    }
    for (let a = 0; a < n; a++) {
      for (let b = a + 1; b < n; b++) {
        const dx = wrapd(p.xs[b] - p.xs[a]), dy = wrapd(p.ys[b] - p.ys[a]);
        const d2 = dx * dx + dy * dy;
        if (d2 > 9 * L * L) continue;
        const d = Math.sqrt(d2) || 1e-9;
        const f = Math.min(1, (L * L) / (d2 + 1e-12)) * 0.25;
        fx[a] -= (dx / d) * f; fy[a] -= (dy / d) * f;
        fx[b] += (dx / d) * f; fy[b] += (dy / d) * f;
      }
    }
    let moved = 0;
    for (let a = 0; a < n; a++) {
      if (p.anchored[a]) continue;
      p.vx[a] = (p.vx[a] + fx[a] * L * 0.2) * 0.7;
      p.vy[a] = (p.vy[a] + fy[a] * L * 0.2) * 0.7;
      p.xs[a] = wrap(p.xs[a] + p.vx[a]); p.ys[a] = wrap(p.ys[a] + p.vy[a]);
      moved += Math.abs(p.vx[a]) + Math.abs(p.vy[a]);
    }
    p.heat = n > 1 ? moved / (n * L) : 0;
    if (p.heat < 1e-4) { p.heat = 0; break; }
  }
}

/**
 * Feeds the plants with the contact totals the GPU counted (indexed by global slot,
 * plant p owning slots p·cap … p·cap+cap−1). Returns how many plants grew.
 */
export function feedPlants(plants: Plant[], touches: ArrayLike<number>, tick: number, r: number): number {
  let grew = 0;
  for (const p of plants) {
    for (let s = 0; s < p.ids.length; s++) {
      const total = touches[p.id * PLANT.cap + s] ?? 0;
      // Old or well-fed vertices take root.
      if (!p.anchored[s] && (total >= PLANT.anchorTouch || tick - p.vborn[s] >= PLANT.anchorAge * TICKS_PER_SECOND)) p.anchored[s] = true;
      if (total - p.lastTouch[s] < PLANT.hunger) continue;
      p.lastTouch[s] = total;
      if (grow(p, p.ids[s], tick, r)) grew++;
    }
  }
  return grew;
}

/** Seeded starting flocks: a few groups of flyers, each heading one way. */
export function makeFlyers(seed: number, count: number): { xs: number[]; ys: number[]; vxs: number[]; vys: number[] } {
  const rand = rng((seed ^ 0xb01d5) >>> 0);
  const flocks = 4 + Math.floor(rand() * 3);
  const out = { xs: [] as number[], ys: [] as number[], vxs: [] as number[], vys: [] as number[] };
  for (let f = 0; f < flocks; f++) {
    const cx = rand(), cy = rand(), heading = rand() * Math.PI * 2;
    const size = Math.floor(count / flocks);
    for (let i = 0; i < size; i++) {
      const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * 0.04;
      const h = heading + (rand() - 0.5) * 0.6;
      out.xs.push(wrap(cx + Math.cos(a) * d)); out.ys.push(wrap(cy + Math.sin(a) * d));
      out.vxs.push(Math.cos(h) * 0.05); out.vys.push(Math.sin(h) * 0.05);
    }
  }
  return out;
}

/**
 * Moves unanchored vertices by the pushes particles gave them (velocity changes summed on the GPU,
 * already converted from fixed point) and shoves them out of the ship's way. Returns true if anything moved.
 */
export function pushPlant(p: Plant, dx: Float64Array, dy: Float64Array, shipX: number, shipY: number, shipR: number, dt: number): boolean {
  let moved = false;
  for (let s = 0; s < p.ids.length; s++) {
    if (p.anchored[s]) continue;
    let mx = dx[s] * dt * PLANT.pushGain, my = dy[s] * dt * PLANT.pushGain;
    const ox = wrapd(p.xs[s] - shipX), oy = wrapd(p.ys[s] - shipY);
    const d = Math.hypot(ox, oy), reach = shipR * PLANT.shove;
    if (d < reach && d > 0) { mx += (ox / d) * (reach - d) * 0.5; my += (oy / d) * (reach - d) * 0.5; }
    if (mx || my) {
      p.xs[s] = wrap(p.xs[s] + mx); p.ys[s] = wrap(p.ys[s] + my);
      moved = true;
    }
  }
  if (moved) p.heat = Math.max(p.heat, 0.01);
  return moved;
}
