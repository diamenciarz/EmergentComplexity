import { rng } from '../../lib/rng';
import { parseRules, Rule } from '../hypergraph/model';
import { AMMO, FOOD, TICKS_PER_SECOND, WOOD } from './world';
import { cross, DNA, express, Expressed, randomDNA } from './dna';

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
  /** Collision slots per plant for its edges. */
  edgeCap: 220,
  /** Edge health: one point per red particle impact; a bullet takes `bulletDamage`. */
  edgeHp: 1500,
  bulletDamage: 550,
  /** Seconds a cut-off piece drifts before it takes root. */
  cutRoot: 30,
  /** How far a push from particles moves a vertex: plants are heavier than particles. */
  pushGain: 0.25,
  /** Ship: unanchored vertices within this many ship radii are shoved aside. */
  shove: 3,
  /** Vertices a plant can add from feeding alone before it stalls; each pollination raises the limit. */
  ownGrowth: 20,
  pollenGrowth: 18,
  /** Growth events at a pollinated vertex, and the chance each new vertex there is fruit. */
  burst: 3,
  burstFruit: 0.4,
  /** Chance a pollination also drops a seed, and how far (world widths) it drifts before rooting. */
  seedChance: 0.5,
  seedDrift: [0.05, 0.12] as [number, number],
  /** Seconds before a broken edge of a regrowing plant comes back. */
  regrowTime: 20,
  /** Radius (world widths) of the poison a toxic branch bursts into when it breaks. */
  poisonRadius: 0.012,
  /** Health a thorny branch scratches off your cell per touch, and the pause between scratches (s). */
  thornScratch: 3,
  thornPause: 0.5,
  /** Plants per map at most (GPU slots). */
  maxPlants: 9,
  /** A tip blooms after this many fresh touches by dots of its plant's food colour, only while danger is below `calm`. */
  bloomTouches: 1,
  calm: 0.4,
  maxBlooms: 3,
};

export interface Plant {
  id: number;
  ruleName: string;
  rule: Rule;
  /** Edges as vertex ids, and the tick each edge was made. */
  edges: number[][];
  born: number[];
  /** Per edge: its GPU collision slot (0..EDGE_CAP-1 within this plant, −1 if none was free) and its health. */
  eslot: number[];
  ehp: number[];
  freeSlots: number[];
  /** Vertex slot → tick it was cut off from every anchored vertex (it takes root where it drifts to). */
  cutAt: Map<number, number>;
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
  /** Vertices that lost all their edges and left the plant as free particles; their slots stay empty. */
  freed: boolean[];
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
  /** Index into PLANT_RULES: plants of one species pollinate each other. */
  species: number;
  /** Vertex count above which feeding alone no longer grows the plant. */
  limit: number;
  /** Flowering tips: flyers that brush one pick up its pollen. */
  bloom: boolean[];
  /** Nectar: grown only by pollination; the cell collects it to buy upgrades. */
  nectar: boolean[];
  pollinations: number;
  /** Genes and what they mean in numbers. */
  dna: DNA;
  gx: Expressed;
  /** Broken edges waiting to regrow (plants with the regrow trait). */
  scars: { e: number[]; at: number }[];
  /** Spots where toxic branches broke since the last check: they burst into poison. */
  poison: { x: number; y: number }[];
  /** Layout energy: >0 while springs are still settling. */
  heat: number;
}

const wrap = (x: number) => x - Math.floor(x);
const wrapd = (d: number) => d - Math.round(d);

export function makePlants(seed: number, r: number, count?: number): Plant[] {
  const rand = rng((seed ^ 0x9147a) >>> 0);
  const n = count ?? 5 + Math.floor(rand() * 4);
  const out: Plant[] = [];
  // DNA comes from its own stream, so the layout stream above stays as it was.
  const genes = rng((seed ^ 0xd7a5e) >>> 0);
  for (let p = 0; p < n; p++) {
    const species = Math.floor(rand() * PLANT_RULES.length);
    const feed = [2, 3, 4][Math.floor(rand() * 3)];
    const rootX = rand(), rootY = rand();
    const own = rng(Math.floor(rand() * 2 ** 31));
    const plant = newPlant(p, species, randomDNA(genes, feed), rootX, rootY, own, r, 0);
    // A seedling: a few growth events before the map starts.
    const sprout = 6 + Math.floor(rand() * 10);
    for (let g = 0; g < sprout; g++) grow(plant, plant.ids[Math.floor(plant.rand() * plant.ids.length)], 0, r, true);
    relax(plant, r, 400);
    plant.limit = plant.ids.length + Math.max(6, PLANT.ownGrowth + plant.gx.ownGrowth);
    out.push(plant);
  }
  return out;
}

function newPlant(id: number, species: number, dna: DNA, rootX: number, rootY: number, rand: () => number, r: number, tick: number): Plant {
  const def = PLANT_RULES[species];
  const feed = dna.feed;
  const plant: Plant = {
    id, ruleName: def.name, rule: parseRules(def.rule)[0], edges: [], born: [], eslot: [], ehp: [], freeSlots: Array.from({ length: PLANT.edgeCap }, (_, i) => PLANT.edgeCap - 1 - i), cutAt: new Map(), slot: new Map(), ids: [], xs: [], ys: [], vx: [], vy: [], colour: [], anchored: [], freed: [], vborn: [], bloom: [], nectar: [],
    feed, root: 0, rootX, rootY, nextId: 0, rand, lastTouch: [], growthEvents: 0, heat: 1, species, limit: PLANT.cap, pollinations: 0, dna, gx: express(dna), scars: [], poison: [],
  };
  for (const e of def.init) addEdge(plant, e.slice(), tick, r);
  plant.nextId = Math.max(...def.init.flat()) + 1;
  return plant;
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
    const step = PLANT.spacing * p.gx.spacing * r;
    // Direction: away from the root, turned by up to ±46°; any direction next to the root itself.
    const base = len > 1e-9 ? Math.atan2(sy, sx) + (p.rand() - 0.5) * 1.6 : p.rand() * Math.PI * 2;
    x = p.rootX + sx + Math.cos(base) * step;
    y = p.rootY + sy + Math.sin(base) * step;
  } else if (p.ids.length > 1) {
    const b = p.rand() * Math.PI * 2;
    x += Math.cos(b) * PLANT.spacing * p.gx.spacing * r; y += Math.sin(b) * PLANT.spacing * p.gx.spacing * r;
  }
  p.xs.push(wrap(x)); p.ys.push(wrap(y)); p.vx.push(0); p.vy.push(0);
  const roll = p.rand();
  p.colour.push(s === 0 ? WOOD : roll < PLANT.fruit ? FOOD : roll < PLANT.fruit + PLANT.pod ? AMMO : WOOD);
  p.lastTouch.push(0);
  p.anchored.push(s === 0 || p.rand() < PLANT.anchorChance * p.gx.anchorChance);
  p.freed.push(false);
  p.bloom.push(false);
  p.nectar.push(false);
  p.vborn.push(tick);
}

function addEdge(p: Plant, e: number[], tick: number, r: number): void {
  for (const v of e) addVertex(p, v, e, r, tick);
  p.edges.push(e);
  p.born.push(tick);
  p.eslot.push(p.freeSlots.pop() ?? -1);
  p.ehp.push(PLANT.edgeHp * p.gx.edgeHp);
}

/** Removes edges by index, giving their collision slots back. */
function dropEdges(p: Plant, drop: (i: number) => boolean): void {
  const keep: boolean[] = p.edges.map((_, i) => !drop(i));
  p.edges.forEach((_, i) => { if (!keep[i] && p.eslot[i] >= 0) p.freeSlots.push(p.eslot[i]); });
  p.edges = p.edges.filter((_, i) => keep[i]);
  p.born = p.born.filter((_, i) => keep[i]);
  p.eslot = p.eslot.filter((_, i) => keep[i]);
  p.ehp = p.ehp.filter((_, i) => keep[i]);
}

/** Edges broken by damage: toxic plants leave poison where they break, regrowing ones remember them. */
function breakEdges(p: Plant, drop: (i: number) => boolean, tick: number): void {
  p.edges.forEach((e, i) => {
    if (!drop(i)) return;
    if (p.dna.toxic) {
      const ends = edgeEnds(p, i);
      if (ends) p.poison.push({ x: wrap((ends[0] + ends[2]) / 2), y: wrap((ends[1] + ends[3]) / 2) });
    }
    if (p.dna.regrow) p.scars.push({ e: e.slice(), at: tick });
  });
  dropEdges(p, drop);
}

/**
 * Applies the plant's rule once, at a match that includes vertex `v`. With `force`, age doesn't
 * matter (used for the seedling). Returns true if the plant grew.
 */
export function grow(p: Plant, v: number, tick: number, r: number, force = false): boolean {
  const lhs = p.rule.lhs;
  if (p.ids.length + countFresh(p.rule) > (force ? PLANT.cap : Math.min(PLANT.cap, p.limit))) return false;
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
  dropEdges(p, (i) => chosen.includes(i));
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
  const L = PLANT.spacing * p.gx.spacing * r;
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
      if (p.freed[a]) continue;
      for (let b = a + 1; b < n; b++) {
        if (p.freed[b]) continue;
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
      if (p.anchored[a] || p.freed[a]) continue;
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
export function feedPlants(plants: Plant[], touches: ArrayLike<number>, tick: number, r: number, calm = true): number {
  let grew = 0;
  for (const p of plants) {
    // Regrowth: broken edges come back after a while if both ends are still part of the plant.
    if (p.scars.length) {
      const due = p.scars.filter((sc) => tick - sc.at >= PLANT.regrowTime * TICKS_PER_SECOND);
      p.scars = p.scars.filter((sc) => tick - sc.at < PLANT.regrowTime * TICKS_PER_SECOND);
      for (const sc of due) {
        if (sc.e.every((v) => p.slot.has(v) && !p.freed[p.slot.get(v)!])) { addEdge(p, sc.e, tick, r); p.growthEvents++; }
      }
    }
    const deg = degrees(p);
    let blooms = p.bloom.reduce((a, b) => a + (b ? 1 : 0), 0);
    for (let s = 0; s < p.ids.length; s++) {
      if (p.freed[s]) continue;
      const total = touches[p.id * PLANT.cap + s] ?? 0;
      // Old, well-fed or long-adrift vertices take root.
      const cut = p.cutAt.get(s);
      if (!p.anchored[s] && (total >= PLANT.anchorTouch || tick - p.vborn[s] >= PLANT.anchorAge * TICKS_PER_SECOND || (cut !== undefined && tick - cut >= PLANT.cutRoot * TICKS_PER_SECOND))) {
        p.anchored[s] = true;
        p.cutAt.delete(s);
      }
      // A tip flowers once a dot of its food colour touches it, but only in calm weather.
      if (calm && !p.bloom[s] && blooms < p.gx.maxBlooms && deg[s] === 1 && total - p.lastTouch[s] >= PLANT.bloomTouches) { p.bloom[s] = true; blooms++; p.growthEvents++; }
      if (total - p.lastTouch[s] < PLANT.hunger * p.gx.hunger) continue;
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
    if (p.anchored[s] || p.freed[s]) continue;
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

/**
 * Wears edges down: `wear(plant, slot)` returns the damage an edge's collision slot took since the last
 * call (red particles pressing on it, counted on the GPU). Edges at zero health break. Pieces that are
 * left with no anchored vertex drift free and take root after a while. Returns the number of edges broken.
 */
export function damagePlants(plants: Plant[], wear: (p: Plant, slot: number) => number, tick: number): number {
  let broken = 0;
  for (const p of plants) {
    let any = false;
    p.edges.forEach((_, i) => {
      if (p.eslot[i] >= 0) p.ehp[i] -= wear(p, p.eslot[i]);
      if (p.ehp[i] <= 0) any = true;
    });
    if (!any) continue;
    const before = p.edges.length;
    breakEdges(p, (i) => p.ehp[i] <= 0, tick);
    broken += before - p.edges.length;
    markCutOff(p, tick);
    p.heat = Math.max(p.heat, 0.01);
  }
  return broken;
}

/** Flags vertices that no longer connect to any anchored vertex, so they can take root later. */
export function markCutOff(p: Plant, tick: number): void {
  const n = p.ids.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  for (const e of p.edges) for (let j = 0; j + 1 < e.length; j++) parent[find(p.slot.get(e[j])!)] = find(p.slot.get(e[j + 1])!);
  const rooted = new Set<number>();
  for (let s = 0; s < n; s++) if (p.anchored[s]) rooted.add(find(s));
  for (let s = 0; s < n; s++) if (!p.freed[s] && !rooted.has(find(s)) && !p.cutAt.has(s)) p.cutAt.set(s, tick);
}

/**
 * Vertices left with no edges leave the plant (anchored ones are uprooted) and become free particles.
 * Fruit and pods keep their colour; wood turns into the colour the plant fed on. Returns where they are.
 */
function degrees(p: Plant): Uint16Array {
  const deg = new Uint16Array(p.ids.length);
  for (const e of p.edges) for (const v of e) deg[p.slot.get(v)!]++;
  return deg;
}

/** Storms close every bloom. Returns true if any closed. */
export function closeBlooms(p: Plant): boolean {
  const any = p.bloom.some(Boolean);
  p.bloom.fill(false);
  return any;
}

/**
 * A flyer carrying pollen of this plant's species (from another plant) touched vertex slot `s`:
 * the plant may grow further, grows a few times right there (often fruit), and may drop a seed,
 * which is returned as a new plant with id `seedId` (or null). Seeded by the plant's own random stream.
 */
export function pollinate(p: Plant, s: number, tick: number, r: number, seedId: number | null, mate: Plant | null = null): Plant | null {
  if (p.freed[s]) return null;
  p.pollinations++;
  p.limit = Math.min(PLANT.cap, p.limit + PLANT.pollenGrowth);
  const v = p.ids[s];
  const first = p.ids.length;
  for (let k = 0; k < PLANT.burst; k++) {
    const before = p.ids.length;
    // Grow at the vertex if the rule matches there, else at its neighbours (a tip often can't match on its own).
    const near = [v, ...new Set(p.edges.filter((e) => e.includes(v)).flat())];
    if (!near.some((u) => grow(p, u, tick, r, true))) break;
    for (let n = before; n < p.ids.length; n++) if (p.rand() < p.gx.burstFruit) p.colour[n] = FOOD;
  }
  // Every pollination grows nectar on the new growth: two drops on plants bred for rich fruit.
  for (let k = 0; k < p.gx.nectarDrops && first + k < p.ids.length; k++) { p.nectar[first + k] = true; p.colour[first + k] = FOOD; }
  p.bloom[s] = false;
  if (seedId === null || p.rand() > PLANT.seedChance) return null;
  const a = p.rand() * Math.PI * 2;
  const d = (PLANT.seedDrift[0] + p.rand() * (PLANT.seedDrift[1] - PLANT.seedDrift[0])) * p.gx.seedDrift;
  const seedRand = rng(Math.floor(p.rand() * 2 ** 31));
  // The seed's DNA mixes both parents (or copies this plant, mutated, if the pollen's source is unknown).
  const dna = cross(p.dna, (mate ?? p).dna, seedRand);
  const seed = newPlant(seedId, p.species, dna, wrap(p.xs[s] + Math.cos(a) * d), wrap(p.ys[s] + Math.sin(a) * d), seedRand, r, tick);
  for (let k = 0; k < p.gx.seedSprout; k++) grow(seed, seed.ids[Math.floor(seed.rand() * seed.ids.length)], tick, r, true);
  relax(seed, r, 200);
  seed.limit = seed.ids.length + Math.max(6, PLANT.ownGrowth + seed.gx.ownGrowth);
  return seed;
}

/** Collects every nectar drop within `reach` of (x, y). Returns how many. */
export function collectNectar(plants: Plant[], x: number, y: number, reach: number): number {
  let n = 0;
  for (const p of plants) {
    for (let s = 0; s < p.ids.length; s++) {
      if (!p.nectar[s] || p.freed[s]) continue;
      if (Math.hypot(wrapd(p.xs[s] - x), wrapd(p.ys[s] - y)) < reach) { p.nectar[s] = false; n++; }
    }
  }
  return n;
}

/** A plant with every vertex gone. Its GPU slots can host a seed. */
export const isDead = (p: Plant) => p.freed.every(Boolean);

export function releaseOrphans(p: Plant): { x: number; y: number; colour: number }[] {
  const deg = degrees(p);
  const out: { x: number; y: number; colour: number }[] = [];
  for (let s = 0; s < p.ids.length; s++) {
    if (p.freed[s] || deg[s] > 0) continue;
    p.freed[s] = true;
    p.bloom[s] = false;
    p.nectar[s] = false;
    p.anchored[s] = false;
    p.cutAt.delete(s);
    out.push({ x: p.xs[s], y: p.ys[s], colour: p.colour[s] === WOOD ? p.feed : p.colour[s] });
  }
  return out;
}

/** Damages one edge directly (a bullet hit). Returns true if it broke. */
export function hitEdge(p: Plant, i: number, damage: number, tick: number): boolean {
  p.ehp[i] -= damage;
  if (p.ehp[i] > 0) return false;
  breakEdges(p, (k) => k === i, tick);
  markCutOff(p, tick);
  p.heat = Math.max(p.heat, 0.01);
  return true;
}

/** The two ends of edge i, as world positions (b given relative to a, unwrapped). Null for a loop. */
export function edgeEnds(p: Plant, i: number): [number, number, number, number] | null {
  const e = p.edges[i];
  const a = p.slot.get(e[0])!, b = p.slot.get(e[e.length - 1])!;
  if (a === b) return null;
  return [p.xs[a], p.ys[a], p.xs[a] + wrapd(p.xs[b] - p.xs[a]), p.ys[a] + wrapd(p.ys[b] - p.ys[a])];
}

/** Rough bounding circle of a plant, for skipping far-away plants in collision checks. */
export function plantBounds(p: Plant): { x: number; y: number; r: number } {
  let r = 0;
  for (let s = 0; s < p.ids.length; s++) if (!p.freed[s]) r = Math.max(r, Math.hypot(wrapd(p.xs[s] - p.rootX), wrapd(p.ys[s] - p.rootY)));
  return { x: p.rootX, y: p.rootY, r };
}

export interface EdgeHit { plant: Plant; edge: number }

/**
 * Swept collision of a moving circle (the cell or a bullet) with plant edges: the move from (x, y) by
 * (dx, dy) is stopped at distance `rad` from any edge it would cross or touch, and the velocity loses its
 * component into the edge. Same rule as the GPU uses for particles. Returns the edges hit.
 */
export function sweepEdges(plants: Plant[], bounds: { x: number; y: number; r: number }[], pos: { x: number; y: number; vx: number; vy: number }, dx: number, dy: number, rad: number): { dx: number; dy: number; hits: EdgeHit[] } {
  const hits: EdgeHit[] = [];
  plants.forEach((p, pi) => {
    const b = bounds[pi];
    if (Math.hypot(wrapd(pos.x - b.x), wrapd(pos.y - b.y)) > b.r + rad + Math.hypot(dx, dy) + 0.01) return;
    for (let i = 0; i < p.edges.length; i++) {
      const ends = edgeEnds(p, i);
      if (!ends) continue;
      const ax = wrapd(ends[0] - pos.x), ay = wrapd(ends[1] - pos.y);
      const bx = ax + (ends[2] - ends[0]), by = ay + (ends[3] - ends[1]);
      const ex = bx - ax, ey = by - ay, L2 = ex * ex + ey * ey;
      if (L2 < 1e-14) continue;
      const L = Math.sqrt(L2), nx = -ey / L, ny = ex / L;
      const s0 = -ax * nx - ay * ny, s1 = (dx - ax) * nx + (dy - ay) * ny;
      let hit = false;
      if (s0 * s1 < 0) {
        const u = s0 / (s0 - s1), px = dx * u, py = dy * u;
        const t = ((px - ax) * ex + (py - ay) * ey) / L2;
        hit = t >= 0 && t <= 1;
      }
      if (!hit && Math.abs(s1) < rad) {
        const t = ((dx - ax) * ex + (dy - ay) * ey) / L2;
        hit = t >= 0 && t <= 1;
      }
      if (!hit) continue;
      let side = Math.sign(s0) || -Math.sign(s1) || 1;
      dx += nx * (side * rad - s1); dy += ny * (side * rad - s1);
      const vn = pos.vx * nx + pos.vy * ny;
      if (vn * side < 0) { pos.vx -= nx * vn; pos.vy -= ny * vn; }
      hits.push({ plant: p, edge: i });
    }
  });
  return { dx, dy, hits };
}
