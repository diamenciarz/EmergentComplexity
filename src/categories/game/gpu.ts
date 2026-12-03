import { DT, frictionFactor, gridSize, Particles, PALETTE } from '../particles/model';
import { tileCounts } from '../particles/gpu';
import { AMMO, FLYER, FOOD, HAZARD, K_ALL, MAX_BULLETS, SHIP, TICKS_PER_SECOND, WorldSpec } from './world';
import { MOLD, MOLD_STAMP, MOLD_STAMP_W, PATCH_W, SLIME, SLIME_CELLS, SLIME_FOOD } from './slime';

/**
 * The Particle Life GPU step from ../particles/gpu.ts, extended for the game:
 *
 * - The ship acts like one extra, very strong particle. Each colour feels it
 *   through its own entry of a "ship column" (which the seasons change), so
 *   hazards hunt the ship in a storm and shy away from it when it is calm.
 * - Bullets act like particles of the ammo colour: every particle feels them
 *   through the ammo column of the attraction matrix. A bullet that touches a
 *   hazard destroys it.
 * - A particle touching the ship is eaten (food, ammo) or bites (hazard).
 * - Eaten and destroyed particles respawn at once somewhere out of sight, at a
 *   position hashed from the map seed, the step and the slot, so the number of
 *   particles of each colour never changes.
 *
 * On top of the particles live the "extras", in the same buffers after the
 * n particles: plant vertices (positions written by the CPU, which grows and
 * lays out the plants) and flyers (boids, moved by their own kernel). Extras
 * get their own grid each step. Particles feel every extra through its column
 * of the attraction matrix, but extras feel nothing from particles: flyers only
 * flock, avoid plants and flee the ship. Particles of a plant's food colour that
 * touch one of its vertices are counted, and the CPU uses those counts to grow it.
 *
 * Events are counted with atomics into a buffer that only ever grows; the CPU
 * reads it back every frame and works with the differences.
 *
 * Extra info word: bits 0–3 colour (15 = empty slot), bit 4 flyer, bits 5–7 the
 * colour a plant vertex feeds on, bits 8+ the extra's own index.
 */

const MAX_GRID = 100;
const MAX_CELLS = MAX_GRID * MAX_GRID;
/** Offset of the extras' grid inside the counts and starts buffers. */
const EOFF = MAX_CELLS + 1;

/** Plant vertex slots (plants × cap), then flyer slots. */
export const PLANT_CAP = 110;
export const MAX_STATIC = 9 * PLANT_CAP;
export const MAX_FLYERS = 480;
/** Plant edges, as collision segments: centre in xy, half-vector to one end in zw. */
export const EDGE_BASE = MAX_STATIC + MAX_FLYERS;
export const MAX_EDGES = 9 * 220;
export const MAX_EXTRA = EDGE_BASE + MAX_EDGES;
/** Freed plant vertices waiting to become particles: each request moves one particle of its colour, from out of sight, to the vertex. */
export const MAX_SPAWNS = 8;
/** Bullet blasts in effect this frame: every red dot inside one is destroyed. */
export const MAX_BLASTS = 8;
export interface Blast { x: number; y: number; radius: number; chain?: number }
/** What the cell's mutations change on the GPU this frame. */
export interface CellEffects { mouth: number; repulsor: number; escort: boolean; camo: boolean; bait: { x: number; y: number } | null; flee: number }
/** Kill spots a chain blast leaves behind: a ring of this many entries (x, y, generations left). */
export const CHAIN_RING = 16;
export interface SpawnRequest { x: number; y: number; colour: number; uid: number }
export const EMPTY = 15;
export const EDGE = 14;
export const FLYER_BIT = 16;
/**
 * Info word of an extra: bits 0–3 colour, 4 flyer, 5–7 feed colour (for a flyer: the tint of the pollen
 * it carries), 8–23 extra index, 24–27 for a flyer the plant id + 1 its pollen came from (0 = none),
 * 28–29 species + 1 (of a plant vertex, or of a flyer's pollen), 30 bloom.
 */
export const BLOOM_BIT = 1 << 30;
/** Plant vertices and edges of a thorny plant (bit 24; a flyer uses bits 24–27 for its pollen instead). */
export const THORN_BIT = 1 << 24;
/** Plant vertices of a plant with glowing blooms. */
export const GLOW_BIT = 0x80000000;
export const packExtra = (colour: number, flyer: boolean, feed: number, index: number, species = -1, bloom = false, thorn = false, glow = false) =>
  (((colour & 15) | (flyer ? FLYER_BIT : 0) | ((feed & 7) << 5) | ((index & 0xffff) << 8) | (((species + 1) & 3) << 28) | (bloom ? BLOOM_BIT : 0) | (thorn ? THORN_BIT : 0)) >>> 0) + (glow ? GLOW_BIT : 0);

/**
 * counters: [bites, food, ammo, kills, tick, pollen picked up, pollen lost to red, pollen delivered, per bullet slot the uid of the last bullet in that
 * slot that hit something, then contact totals per plant vertex slot]. A bullet destroys exactly one
 * hazard: the first one to raise its slot to the bullet's uid with atomicMax wins.
 */
const C_TICK = 4;
const C_HITS = 8;
const C_TOUCH = C_HITS + MAX_BULLETS;
/** Then, per plant vertex slot, the summed push particles gave it (x, y), as wrapping fixed-point integers. */
const C_PUSH = C_TOUCH + MAX_STATIC;
export const PUSH_SCALE = 1e7;
/** Then per edge slot, how many particle-steps red particles spent pressing on it (wear). */
const C_EDGE = C_PUSH + 2 * MAX_STATIC;
/** Then per spawn request, the uid of the last request a particle answered. */
const C_SPAWN = C_EDGE + MAX_EDGES;
/** Then per plant vertex slot, how many pollen-carrying flyers of its species (from another plant) touched it. */
const C_POLLEN = C_SPAWN + MAX_SPAWNS;
/** Then per bullet slot, where the bullet that hit something was (x, y as f32 bits): the centre of its blast. */
const C_BLAST = C_POLLEN + MAX_STATIC;
/** Then how many particle-steps ran into the speed cap (a debug statistic). */
const C_CAPPED = C_BLAST + 2 * MAX_BULLETS;
/** Then the number of chain kills so far, and the ring of their spots. */
const C_CHAIN = C_CAPPED + 1;
/** Then red dots killed by thorns, and per plant vertex slot the plant id + 1 that the last pollen delivered there came from. */
const C_THORN = C_CHAIN + 1 + 3 * CHAIN_RING;
const C_POLLEN_SRC = C_THORN + 1;
/** Then per flyer its energy in ticks (0 = dead), eggs laid per plant vertex slot, and flyers starved or eaten so far. */
const C_ENERGY = C_POLLEN_SRC + MAX_STATIC;
const C_EGGS = C_ENERGY + MAX_FLYERS;
const C_DIED = C_EGGS + MAX_STATIC;
/** Then the slime: the grid cell the trail patch is centred on (x, y), the patch around the cell (f32 bits), agents killed, flyers eaten and food dots absorbed. */
const C_SLIME_ORIGIN = C_DIED + 1;
const C_SLIME_PATCH = C_SLIME_ORIGIN + 2;
const C_SLIME_KILLS = C_SLIME_PATCH + PATCH_W * PATCH_W;
const C_SLIME_FLYERS = C_SLIME_KILLS + 1;
const C_SLIME_DOTS = C_SLIME_FLYERS + 1;
/** Then the mold: its patch around the cell (f32 bits), and per final tick the number of mold wall cells summed, and the number of those ticks. */
const C_MOLD_PATCH = C_SLIME_DOTS + 1;
const C_MOLD_CELLS = C_MOLD_PATCH + PATCH_W * PATCH_W;
const C_MOLD_TICKS = C_MOLD_CELLS + 1;
const COUNTERS = C_MOLD_TICKS + 1;
/**
 * The slime's per-cell atomics live in the counts buffer after the two binning grids: trail deposits by
 * agents, scent left by flyers, red-dot hits and food dots absorbed. The starts buffer holds, at the same
 * offset, the trail of the last even slime tick (f32 bits), which is what particles and flyers collide with.
 */
const SB = 2 * (MAX_CELLS + 1);
const S_DEP = SB, S_SCENT = SB + SLIME_CELLS, S_DMG = SB + 2 * SLIME_CELLS, S_FEED = SB + 3 * SLIME_CELLS;
export const MAX_AGENTS = SLIME.maxAgents;
/** What the slime needs each frame: the convolution's weight (fraction kept), live agents, and the scent the cell leaves (0 when hidden). */
export interface SlimeFrame { keep: number; agents: number; shipScent: number; moldCentre: number }
/** Slots in the header: pollen picked up from blooms, and pollen loads red particles knocked off. */
const C_PICKUP = 5;
const C_STOLEN = 6;
const C_DELIVERED = 7;

/**
 * Hungry flocks: flyers burn one energy point per step, refill by eating green dots, lose energy to red
 * dots that reach them, and lay an egg at a plant once they have plenty. Energy is in steps (90 a second).
 */
export const LIFE = { start: [1800, 3600] as [number, number], food: 250, max: 6000, hungry: 1500, breed: 4500, egg: 2400, bite: 5, maxBite: 15, hatch: 8, newborn: 2000 };

/** Flocking parameters, in units of the interaction radius r and world widths per time unit. */
export const FLOCK = { sight: 1.2, personal: 0.4, maxSpeed: 0.075, minSpeed: 0.035, align: 3, cohere: 1.1, separate: 2, avoid: 3, flee: 4, particles: 0.25 };
/** Collision radius of particles and flyers against plant edges, as a fraction of r. */
export const EDGE_RADIUS = 0.12;
/** Speed into an edge (in r per time unit) that counts as an impact that wears it. */
export const IMPACT_SPEED = 2;

const scanKernel = (name: string, off: number) => /* wgsl */ `
@compute @workgroup_size(256) fn ${name}(@builtin(local_invocation_id) lid: vec3u) {
  let t = lid.x;
  let per = (P.cells + 255u) / 256u;
  let a = min(t * per, P.cells);
  let b = min(a + per, P.cells);
  var s = 0u;
  for (var c = a; c < b; c++) { s += atomicLoad(&counts[${off}u + c]); }
  part[t] = s;
  workgroupBarrier();
  if (t == 0u) {
    var acc = 0u;
    for (var j = 0u; j < 256u; j++) { let v = part[j]; part[j] = acc; acc += v; }
    starts[${off}u + P.cells] = acc;
  }
  workgroupBarrier();
  var acc = part[t];
  for (var c = a; c < b; c++) {
    let v = atomicLoad(&counts[${off}u + c]);
    starts[${off}u + c] = acc;
    atomicStore(&counts[${off}u + c], acc); // becomes the write cursor for scatter
    acc += v;
  }
}`;

const GAME_STRUCT = /* wgsl */ `
struct Game {
  ship: vec4f,      // x, y, reach (world units), contact radius
  misc: vec4f,      // ship pull, bullet radius, respawn exclusion radius, ship alive (1/0)
  info: vec4u,      // seed, bullet count, extras count, first flyer slot
  react: array<vec4f, 2>,
  flock: array<vec4f, 3>,
  bullets: array<vec4f, ${MAX_BULLETS}>, // x, y, slot, uid (bits of a u32)
  spawns: array<vec4f, ${MAX_SPAWNS}>,   // x, y, colour, uid (bits of a u32; 0 = none)
  blasts: array<vec4f, ${MAX_BLASTS}>,   // x, y, radius (0 = none), chain generations left
  limits: vec4f,    // top particle speed (velocity units; 0 = none), mouth radius, repulsor strength, escort (1/0)
  abil: vec4f,      // camouflage (1/0), bait strength (0 = none), bait x, y
  life: vec4f,      // flyer energy: hungry below, lays eggs above, egg cost, red bite per step
  slime: vec4f,     // fraction of trail kept per tick, live agents, the cell's scent per tick, slime and mold on (1/0)
  mold: vec4f,      // the mold kernel's centre weight (the seasons move it), unused × 3
  bprev: array<vec4f, ${MAX_BULLETS / 2}>, // where each bullet was a frame ago (two bullets per entry), so fast bullets can't skip a vein
};
fn wrapd(d: vec2f) -> vec2f { return d - round(d); }
fn pcg(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
fn unit(h: u32) -> f32 { return f32(h >> 8u) / 16777216.0; }
fn slimeCell(p: vec2f) -> u32 {
  let s = f32(${SLIME.size}u);
  return min(u32(p.y * s), ${SLIME.size - 1}u) * ${SLIME.size}u + min(u32(p.x * s), ${SLIME.size - 1}u);
}
fn bulletPrev(b: u32) -> vec2f { let e = G.bprev[b / 2u]; return select(e.xy, e.zw, (b & 1u) == 1u); }
`;

const COMPUTE = /* wgsl */ `
struct Params { n: u32, k: u32, g: u32, cells: u32, r: f32, beta: f32, force: f32, fric: f32, dt: f32, p0: f32, p1: f32, p2: f32 };
${GAME_STRUCT}
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read_write> A: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> TA: array<u32>;
@group(0) @binding(3) var<storage, read_write> B: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> TB: array<u32>;
@group(0) @binding(5) var<storage, read_write> counts: array<atomic<u32>>;
@group(0) @binding(6) var<storage, read_write> starts: array<u32>;
@group(0) @binding(7) var<storage, read> M: array<f32>;
@group(0) @binding(8) var<storage, read_write> C: array<atomic<u32>>;
@group(0) @binding(9) var<uniform> G: Game;

fn cellXY(p: vec2f) -> vec2u {
  let gf = f32(P.g);
  return vec2u(min(u32(p.x * gf), P.g - 1u), min(u32(p.y * gf), P.g - 1u));
}
fn cellOf(p: vec2f) -> u32 { let c = cellXY(p); return c.x * P.g + c.y; }
/**
 * Walls at a point, as of the last even slime tick: x is the slime's trail and y the mold, each as a
 * multiple of its wall level (above 1 is a wall). They are packed as two 16-bit numbers.
 */
fn wallsAt(p: vec2f) -> vec2f {
  if (G.slime.w < 0.5) { return vec2f(0.0); }
  let w = starts[${SB}u + slimeCell(p)];
  return vec2f(f32(w & 0xffffu), f32(w >> 16u)) / 4096.0;
}
fn solidAt(p: vec2f) -> bool { let w = wallsAt(p); return max(w.x, w.y) > 1.0; }

@compute @workgroup_size(256) fn clear(@builtin(global_invocation_id) id: vec3u) {
  if (id.x < P.cells) { atomicStore(&counts[id.x], 0u); atomicStore(&counts[${EOFF}u + id.x], 0u); }
  if (id.x == 0u) { atomicAdd(&C[${C_TICK}u], 1u); }
}

@compute @workgroup_size(256) fn count(@builtin(global_invocation_id) id: vec3u) {
  if (id.x < P.n) { atomicAdd(&counts[cellOf(A[id.x].xy)], 1u); return; }
  let j = id.x - P.n;
  if (j < G.info.z && (TA[P.n + j] & 15u) != ${EMPTY}u) { atomicAdd(&counts[${EOFF}u + cellOf(A[P.n + j].xy)], 1u); }
}

var<workgroup> part: array<u32, 256>;
${scanKernel('scan', 0)}
${scanKernel('escan', EOFF)}

@compute @workgroup_size(256) fn scatter(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i < P.n) {
    let p = A[i];
    let dst = atomicAdd(&counts[cellOf(p.xy)], 1u);
    B[dst] = p;
    TB[dst] = TA[i];
    return;
  }
  let j = i - P.n;
  if (j >= G.info.z) { return; }
  let info = TA[P.n + j];
  if ((info & 15u) == ${EMPTY}u) { return; }
  let p = A[P.n + j];
  let dst = atomicAdd(&counts[${EOFF}u + cellOf(p.xy)], 1u);
  B[P.n + dst] = p;
  TB[P.n + dst] = info;
}

/** How a pollen load changes the way particles of colour t feel a flyer: red hunts carriers, the others shift a little. */
fn pollenBias(t: u32) -> f32 {
  switch t {
    case ${HAZARD}u: { return select(0.7, -1.2, G.limits.w > 0.5); }
    case 1u: { return 0.1; }
    case 2u: { return -0.15; }
    case 3u: { return 0.15; }
    default: { return -0.1; }
  }
}

fn curve(rn: f32, a: f32) -> f32 {
  if (rn < P.beta) { return rn / P.beta - 1.0; }
  return a * (1.0 - abs(2.0 * rn - 1.0 - P.beta) / (1.0 - P.beta));
}

/** A fresh position for a particle that was eaten or destroyed: random, but never in view of the ship. */
fn respawn(i: u32) -> vec2f {
  let h = pcg(G.info.x ^ pcg(atomicLoad(&C[${C_TICK}u]) * 1664525u + i));
  var x = vec2f(unit(h), unit(pcg(h)));
  if (length(wrapd(x - G.ship.xy)) < G.misc.z) { x = fract(x + vec2f(0.5, 0.5)); }
  return x;
}

fn react(t: u32) -> f32 { return G.react[t / 4u][t % 4u]; }

fn cellRange(c0: vec2i, ox: i32, oy: i32) -> u32 {
  let g = i32(P.g);
  return u32(((c0.x + ox + g) % g) * g + (c0.y + oy + g) % g);
}

/**
 * Swept collision with plant edges: the move from x0 by step is checked against every edge in the
 * 3×3 nearby cells. If it would cross an edge, or end closer than rho to it, it is stopped at distance
 * rho on the side it came from, and the velocity loses its component into the edge, so nothing tunnels
 * through however large its step. With wear, each contact counts towards breaking the edge.
 */
var<private> thorned: bool;

fn collide(x0: vec2f, stepIn: vec2f, vIn: vec2f, rho: f32, wear: bool) -> vec4f {
  thorned = false;
  var d = stepIn;
  var v = vIn;
  let c0 = vec2i(cellXY(x0));
  var lo = -1;
  var hi = 1;
  if (P.g < 3u) { lo = 0; hi = i32(P.g) - 1; }
  for (var ox = lo; ox <= hi; ox++) {
    for (var oy = lo; oy <= hi; oy++) {
      let c = cellRange(c0, ox, oy);
      let ee = starts[${EOFF}u + c + 1u];
      for (var s = starts[${EOFF}u + c]; s < ee; s++) {
        let info = TB[P.n + s];
        if ((info & 15u) != ${EDGE}u) { continue; }
        let e = B[P.n + s];
        let m = wrapd(e.xy - x0);
        let a = m - e.zw;
        let ev = 2.0 * e.zw;
        let L2 = dot(ev, ev);
        if (L2 < 1e-12) { continue; }
        let nrm = vec2f(-ev.y, ev.x) / sqrt(L2);
        let s0 = dot(-a, nrm);
        let s1 = dot(d - a, nrm);
        var hit = false;
        if (s0 * s1 < 0.0) {
          let p = d * (s0 / (s0 - s1));
          let t = dot(p - a, ev) / L2;
          hit = t >= 0.0 && t <= 1.0;
        }
        if (!hit && abs(s1) < rho) {
          let t = dot(d - a, ev) / L2;
          hit = t >= 0.0 && t <= 1.0;
        }
        if (hit) {
          var side = sign(s0);
          if (side == 0.0) { side = -sign(s1); }
          if (side == 0.0) { side = 1.0; }
          d += nrm * (side * rho - s1);
          let vn = dot(v, nrm);
          if (vn * side < 0.0) { v -= nrm * vn; }
          // Wear counts real impacts only: particles resting against an edge don't erode it.
          if (wear && -vn * side > P.r * G.flock[2].w) { atomicAdd(&C[${C_EDGE}u + ((info >> 8u) & 0xffffu) - ${EDGE_BASE}u], 1u); }
          // Thorns: a red dot that runs into a thorny branch dies on it.
          if (wear && (info & ${THORN_BIT}u) != 0u) { thorned = true; }
        }
      }
    }
  }
  return vec4f(d, v);
}

/** Flyers: classic boids (separation, alignment, cohesion) among themselves, steering round plants and away from the ship. */
@compute @workgroup_size(64) fn flock(@builtin(global_invocation_id) id: vec3u) {
  // Only flyer slots: the dispatch rounds up to whole workgroups, and the slots after the flyers are plant edges.
  if (id.x >= ${MAX_FLYERS}u) { return; }
  let j = G.info.w + id.x;
  if (j >= G.info.z) { return; }
  let me = A[P.n + j];
  if ((TA[P.n + j] & 15u) == ${EMPTY}u) { return; }
  let sight = G.flock[0].x * P.r;
  let personal = G.flock[0].y * P.r;
  let c0 = vec2i(cellXY(me.xy));
  var lo = -1;
  var hi = 1;
  if (P.g < 3u) { lo = 0; hi = i32(P.g) - 1; }
  var sep = vec2f(0.0);
  var avgV = vec2f(0.0);
  var centre = vec2f(0.0);
  var mates = 0.0;
  var avoid = vec2f(0.0);
  // Pollen: picked up from a bloom, delivered to a vertex of the same species on another plant.
  let mine = TA[P.n + j];
  // Hunger: every step costs energy; at zero the flyer dies and its slot is free for a hatchling.
  let fi = j - G.info.w;
  let energy = atomicLoad(&C[${C_ENERGY}u + fi]);
  if (energy <= 1u) {
    atomicStore(&C[${C_ENERGY}u + fi], 0u);
    TA[P.n + j] = ${EMPTY}u;
    atomicAdd(&C[${C_DIED}u], 1u);
    return;
  }
  let hungry = f32(energy) < G.life.x;
  var drain = 1u;
  var seek = vec2f(0.0);
  var nest = 0xffffffffu;
  let carrying = ((mine >> 24u) & 15u) != 0u;
  let brush = personal * 0.6;
  var pickup = 0u;
  var lure = vec2f(0.0);
  var deliver = 0xffffffffu;
  for (var ox = lo; ox <= hi; ox++) {
    for (var oy = lo; oy <= hi; oy++) {
      let c = cellRange(c0, ox, oy);
      let e = starts[${EOFF}u + c + 1u];
      for (var s = starts[${EOFF}u + c]; s < e; s++) {
        let o = B[P.n + s];
        let info = TB[P.n + s];
        if (((info >> 8u) & 0xffffu) == j || (info & 15u) == ${EDGE}u) { continue; }
        let d = wrapd(o.xy - me.xy);
        let dist = length(d);
        if (dist <= 0.0 || dist > sight) { continue; }
        if ((info & ${FLYER_BIT}u) != 0u) {
          avgV += o.zw; centre += d; mates += 1.0;
          if (dist < personal) { sep -= d / (dist * dist) * personal; }
        } else {
          // Thorny plants are given a wider berth; glowing blooms draw flyers in.
          let thorny = (info & ${THORN_BIT}u) != 0u;
          if (dist < personal * select(1.5, 3.0, thorny)) { avoid -= d / (dist * dist) * personal * select(1.0, 2.0, thorny); }
          if ((info & ${GLOW_BIT}u) != 0u && (info & ${BLOOM_BIT}u) != 0u) { lure += d / dist; }
          // Well fed: lay an egg on the plant.
          if (f32(energy) > G.life.y && dist < brush * 2.0) { nest = (info >> 8u) & 0xffffu; }
          if (dist < brush && ((info >> 28u) & 3u) != 0u) {
            let slot = (info >> 8u) & 0xffffu;
            let plant = slot / ${PLANT_CAP}u;
            if (!carrying && (info & ${BLOOM_BIT}u) != 0u) { pickup = info; }
            if (carrying && ((info >> 28u) & 3u) == ((mine >> 28u) & 3u) && plant + 1u != ((mine >> 24u) & 15u)) { deliver = slot; }
          }
        }
      }
    }
  }
  // Flyers feel the particles too, but only weakly, through the flyer row of the matrix.
  var pf = vec2f(0.0);
  for (var ox = lo; ox <= hi; ox++) {
    for (var oy = lo; oy <= hi; oy++) {
      let c = cellRange(c0, ox, oy);
      let e = starts[c + 1u];
      for (var s = starts[c]; s < e; s++) {
        let d = wrapd(B[s].xy - me.xy);
        let dist = length(d);
        if (dist > 0.0 && dist < P.r) { pf += d / dist * curve(dist / P.r, M[${FLYER}u * P.k + TB[s]]); }
        if (carrying && TB[s] == ${HAZARD}u && dist < brush * 0.6) { deliver = 0xfffffffeu; }
        // Red dots that reach a flyer feed on it; hungry flyers go after green.
        if (TB[s] == ${HAZARD}u && dist > 0.0) {
          if (dist < brush) { drain += u32(G.life.w); }
          if (dist < personal) { avoid -= d / (dist * dist) * personal * 0.5; }
        }
        if (hungry && TB[s] == ${FOOD}u && dist > 0.0) { seek += d / dist; }
      }
    }
  }
  drain = min(drain, 1u + ${LIFE.maxBite}u);
  if (drain >= energy) {
    atomicStore(&C[${C_ENERGY}u + fi], 0u);
    TA[P.n + j] = ${EMPTY}u;
    atomicAdd(&C[${C_DIED}u], 1u);
    return;
  }
  // Full flyers can't store more than LIFE.max.
  if (energy > ${LIFE.max}u) { atomicStore(&C[${C_ENERGY}u + fi], ${LIFE.max}u - drain); } else { atomicSub(&C[${C_ENERGY}u + fi], drain); }
  if (nest != 0xffffffffu) {
    atomicSub(&C[${C_ENERGY}u + fi], u32(G.life.z));
    atomicAdd(&C[${C_EGGS}u + nest], 1u);
  }
  var acc = sep * G.flock[1].z + avoid * G.flock[1].w + pf * G.flock[2].y + lure * 0.6 + seek * 0.8;
  if (mates > 0.0) {
    acc += (avgV / mates - me.zw) * G.flock[1].x / P.r * 0.02;
    acc += (centre / mates) * G.flock[1].y / P.r * 0.5;
  }
  let toShip = wrapd(G.ship.xy - me.xy);
  let ds = length(toShip);
  if (G.misc.w > 0.5 && ds < G.ship.z && ds > 0.0) { acc -= toShip / ds * G.flock[2].x * (1.0 - ds / G.ship.z); }
  var v = me.zw + acc * P.r * P.dt * 20.0;
  let sp = length(v);
  let maxS = G.flock[0].z;
  let minS = G.flock[0].w;
  if (sp > maxS) { v = v / sp * maxS; } else if (sp < minS && sp > 0.0) { v = v / sp * minS; } else if (sp == 0.0) { v = vec2f(minS, 0.0); }
  // Update the pollen this flyer carries (its own info word; others read the sorted copy).
  let keep = mine & ~((15u << 24u) | (3u << 28u) | (7u << 5u));
  if (deliver == 0xfffffffeu) {
    TA[P.n + j] = keep; atomicAdd(&C[${C_STOLEN}u], 1u);
  } else if (deliver != 0xffffffffu) {
    TA[P.n + j] = keep; atomicAdd(&C[${C_POLLEN}u + deliver], 1u); atomicAdd(&C[${C_DELIVERED}u], 1u);
    atomicStore(&C[${C_POLLEN_SRC}u + deliver], (mine >> 24u) & 15u);
  } else if (pickup != 0u) {
    let plant = ((pickup >> 8u) & 0xffffu) / ${PLANT_CAP}u;
    TA[P.n + j] = keep | (pickup & (7u << 5u)) | ((plant + 1u) << 24u) | (pickup & (3u << 28u));
    atomicAdd(&C[${C_PICKUP}u], 1u);
  }
  let cr = collide(me.xy, v * P.dt, v, P.r * G.flock[2].z, false);
  var x = me.xy + cr.xy;
  x = x - floor(x);
  // The slime: flyers leave scent for it to follow, and one that flies into a vein is eaten.
  if (G.slime.w > 0.5) {
    atomicAdd(&counts[${S_SCENT}u + slimeCell(me.xy)], 1u);
    let wl = wallsAt(x);
    if (wl.x > 1.0) {
      atomicStore(&C[${C_ENERGY}u + fi], 0u);
      TA[P.n + j] = ${EMPTY}u;
      atomicAdd(&C[${C_DIED}u], 1u);
      atomicAdd(&C[${C_SLIME_FLYERS}u], 1u);
      return;
    }
    // Mold strands are only walls: the flyer turns back.
    if (wl.y > 1.0 && wallsAt(me.xy).y <= 1.0) {
      A[P.n + j] = vec4f(me.xy, -cr.zw);
      return;
    }
  }
  A[P.n + j] = vec4f(x, cr.zw);
}

@compute @workgroup_size(256) fn forces(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= P.n) { return; }
  let pi = B[i];
  let ti = TB[i];
  let row = ti * P.k;
  let g = i32(P.g);
  let c0 = vec2i(cellXY(pi.xy));
  var lo = -1;
  var hi = 1;
  if (g < 3) { lo = 0; hi = g - 1; }
  var f = vec2f(0.0);
  let touch = P.r * 0.5;
  var munched = false;
  for (var ox = lo; ox <= hi; ox++) {
    for (var oy = lo; oy <= hi; oy++) {
      let c = cellRange(c0, ox, oy);
      let e = starts[c + 1u];
      for (var s = starts[c]; s < e; s++) {
        if (s == i) { continue; }
        let d = wrapd(B[s].xy - pi.xy);
        let dist = length(d);
        if (dist > 0.0 && dist < P.r) {
          f += d / dist * curve(dist / P.r, M[row + TB[s]]);
        }
      }
      // Plants and flyers push and pull like particles of their own colours, and plants count who touches them.
      let ee = starts[${EOFF}u + c + 1u];
      for (var s = starts[${EOFF}u + c]; s < ee; s++) {
        let info = TB[P.n + s];
        if ((info & 15u) == ${EDGE}u) { continue; }
        let d = wrapd(B[P.n + s].xy - pi.xy);
        let dist = length(d);
        if (dist > 0.0 && dist < P.r) {
          var a = M[row + (info & 15u)];
          if ((info & ${FLYER_BIT}u) != 0u && ((info >> 24u) & 15u) != 0u) { a += pollenBias(ti); }
          if (ti == ${HAZARD}u && (info & ${FLYER_BIT}u) == 0u && (info & ${GLOW_BIT}u) != 0u && (info & ${BLOOM_BIT}u) != 0u) { a += 0.6; }
          let fe = d / dist * curve(dist / P.r, a);
          f += fe;
          // A flyer that touches a green dot eats it (the dot respawns elsewhere).
          // (Only a living flyer: one that died earlier this step is still in the sorted copy.)
          if ((info & ${FLYER_BIT}u) != 0u && ti == ${FOOD}u && dist < touch * 0.35 && !munched) {
            let slotE = ${C_ENERGY}u + ((info >> 8u) & 0xffffu) - ${MAX_STATIC}u;
            if (atomicLoad(&C[slotE]) > 0u) {
              munched = true;
              atomicAdd(&C[slotE], ${LIFE.food}u);
            }
          }
          if ((info & ${FLYER_BIT}u) == 0u) {
            let slot = (info >> 8u) & 0xffffu;
            if (dist < touch && ((info >> 5u) & 7u) == ti) { atomicAdd(&C[${C_TOUCH}u + slot], 1u); }
            // Equal and opposite: the plant vertex is pushed back (the CPU moves it, unless it is anchored).
            let back = -fe * (P.r * P.force * P.dt) * ${PUSH_SCALE.toFixed(1)};
            atomicAdd(&C[${C_PUSH}u + 2u * slot], bitcast<u32>(i32(back.x)));
            atomicAdd(&C[${C_PUSH}u + 2u * slot + 1u], bitcast<u32>(i32(back.y)));
          }
        }
      }
    }
  }

  // Bullets are ammo-coloured particles: everyone feels them through the ammo column.
  let ammoEntry = M[row + ${AMMO}u];
  var shot = 0u;
  for (var b = 0u; b < G.info.y; b++) {
    let bl = G.bullets[b];
    let slot = ${C_HITS}u + u32(bl.z);
    let uid = bitcast<u32>(bl.w);
    if (atomicLoad(&C[slot]) >= uid) { continue; } // already spent
    let d = wrapd(bl.xy - pi.xy);
    let dist = length(d);
    if (dist > 0.0 && dist < P.r) { f += d / dist * curve(dist / P.r, ammoEntry) * 3.0; }
    if (ti == ${HAZARD}u && dist < G.misc.y && shot == 0u) {
      if (atomicMax(&C[slot], uid) < uid) {
        shot = 1u;
        // The bullet bursts here; the CPU reads the spot and sets off a blast around it.
        atomicStore(&C[${C_BLAST}u + 2u * u32(bl.z)], bitcast<u32>(pi.x));
        atomicStore(&C[${C_BLAST}u + 2u * u32(bl.z) + 1u], bitcast<u32>(pi.y));
      }
    }
  }
  // Bullets that run into a slime vein burst there (checked along the way they came this frame).
  if (i < G.info.y && G.slime.w > 0.5) {
    let bl = G.bullets[i];
    let uid = bitcast<u32>(bl.w);
    let slot = ${C_HITS}u + u32(bl.z);
    let prevp = bulletPrev(i);
    let path = wrapd(bl.xy - prevp);
    for (var k = 0u; k <= 8u; k++) {
      let p = fract(prevp + path * (f32(k) / 8.0));
      if (solidAt(p)) {
        if (atomicLoad(&C[slot]) < uid && atomicMax(&C[slot], uid) < uid) {
          atomicStore(&C[${C_BLAST}u + 2u * u32(bl.z)], bitcast<u32>(p.x));
          atomicStore(&C[${C_BLAST}u + 2u * u32(bl.z) + 1u], bitcast<u32>(p.y));
        }
        break;
      }
    }
  }
  if (ti == ${HAZARD}u && shot == 0u) {
    for (var q = 0u; q < ${MAX_BLASTS}u; q++) {
      let bz = G.blasts[q];
      if (bz.z > 0.0 && length(wrapd(bz.xy - pi.xy)) < bz.z) {
        shot = 1u;
        // Chain shot: this dot bursts too; the CPU sets off a smaller blast here.
        if (bz.w >= 1.0) {
          let k = atomicAdd(&C[${C_CHAIN}u], 1u) % ${CHAIN_RING}u;
          atomicStore(&C[${C_CHAIN}u + 1u + 3u * k], bitcast<u32>(pi.x));
          atomicStore(&C[${C_CHAIN}u + 2u + 3u * k], bitcast<u32>(pi.y));
          atomicStore(&C[${C_CHAIN}u + 3u + 3u * k], u32(bz.w) - 1u);
        }
        break;
      }
    }
  }

  // Attractor bait: red dots are drawn to it.
  if (ti == ${HAZARD}u && G.abil.y > 0.0) {
    let d = wrapd(G.abil.zw - pi.xy);
    let dist = length(d);
    let reach = P.r * 4.0;
    if (dist > 0.0 && dist < reach) { f += d / dist * G.abil.y * (1.0 - 0.5 * dist / reach); }
  }

  // The ship: a strong, long-range pull or push that the seasons change, with no repulsive core.
  var eaten = munched;
  if (G.misc.w > 0.5) {
    let d = wrapd(G.ship.xy - pi.xy);
    let dist = length(d);
    let camo = ti == ${HAZARD}u && G.abil.x > 0.5;
    if (dist > 0.0 && dist < G.ship.z && !camo) {
      f += d / dist * react(ti) * G.misc.x * (1.0 - dist / G.ship.z);
    }
    // Repulsor membrane: red dots close by are pushed away.
    if (ti == ${HAZARD}u && G.limits.z > 0.0 && dist > 0.0 && dist < G.ship.z * 0.5) {
      f -= d / dist * G.misc.x * G.limits.z * 1.5 * (1.0 - dist / (G.ship.z * 0.5));
    }
    // A bigger mouth eats food and ammo from further away (bites still need contact).
    if (dist < G.ship.w || (ti != ${HAZARD}u && dist < G.limits.y)) {
      if (ti == ${HAZARD}u) { atomicAdd(&C[0], 1u); eaten = true; }
      else if (ti == ${FOOD}u) { atomicAdd(&C[1], 1u); eaten = true; }
      else if (ti == ${AMMO}u) { atomicAdd(&C[2], 1u); eaten = true; }
    }
  }
  if (shot > 0u) {
    atomicAdd(&C[3], 1u);
    eaten = true;
  }

  // A freed plant vertex becomes a particle: one particle of its colour, out of the ship's sight,
  // answers the request (the first to raise the request's counter to its uid) and moves there.
  if (!eaten && length(wrapd(pi.xy - G.ship.xy)) > G.misc.z) {
    for (var q = 0u; q < ${MAX_SPAWNS}u; q++) {
      let req = G.spawns[q];
      let uid = bitcast<u32>(req.w);
      if (uid == 0u || u32(req.z) != ti) { continue; }
      if (unit(pcg((i * 747796405u) ^ (uid * 2891336453u) ^ atomicLoad(&C[${C_TICK}u]))) > 0.02) { continue; }
      let cur = atomicLoad(&C[${C_SPAWN}u + q]);
      if (cur >= uid) { continue; }
      if (atomicCompareExchangeWeak(&C[${C_SPAWN}u + q], cur, uid).exchanged) {
        A[i] = vec4f(req.xy, 0.0, 0.0);
        TA[i] = ti;
        return;
      }
    }
  }
  if (eaten) {
    A[i] = vec4f(respawn(i), 0.0, 0.0);
  } else {
    var v0 = pi.zw * P.fric + f * (P.r * P.force * P.dt);
    // Speed cap: big swarms can't cross the map faster than the cell can dodge.
    let sp = length(v0);
    if (G.limits.x > 0.0 && sp > G.limits.x) { v0 = v0 * (G.limits.x / sp); atomicAdd(&C[${C_CAPPED}u], 1u); }
    let cr = collide(pi.xy, v0 * P.dt, v0, P.r * G.flock[2].z, ti == ${HAZARD}u);
    if (thorned) {
      atomicAdd(&C[${C_THORN}u], 1u);
      A[i] = vec4f(respawn(i), 0.0, 0.0);
      TA[i] = ti;
      return;
    }
    var v = cr.zw;
    var x = pi.xy + cr.xy;
    x = x - floor(x);
    x = select(x, vec2f(0.0), x >= vec2f(1.0));
    // Slime veins and mold strands are walls (a dot already inside one, because it grew over the dot, may leave).
    if (solidAt(x) && !solidAt(pi.xy)) {
      let sc = slimeCell(x);
      if (ti == ${SLIME_FOOD}u) {
        // The slime's and the mold's food: absorbed, and they grow there.
        atomicAdd(&counts[${S_FEED}u + sc], 1u);
        atomicAdd(&C[${C_SLIME_DOTS}u], 1u);
        A[i] = vec4f(respawn(i), 0.0, 0.0);
        TA[i] = ti;
        return;
      }
      if (ti == ${HAZARD}u) { atomicAdd(&counts[${S_DMG}u + sc], 1u); }
      x = pi.xy;
      v = -v * 0.3;
    }
    A[i] = vec4f(x, v);
  }
  TA[i] = ti;
}
`;

/**
 * The slime hunter (see slime.ts): agents sense, turn, move and drop trail; then the trail map is blurred
 * and scaled (the convolution) into the other copy. Each kernel is written twice, once per direction
 * (A → B and B → A), since a pass can't swap buffers between dispatches.
 */
const f = (x: number) => x.toFixed(4);
const slimeAgents = (src: string) => /* wgsl */ `
@compute @workgroup_size(64) fn agents_${src}(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= ${MAX_AGENTS}u) { return; }
  var a = ag[i];
  let live = G.slime.y;
  if (f32(i) >= live) { if (a.w > 0.0) { ag[i].w = 0.0; } return; }
  let h = pcg((i * 2654435761u) ^ pcg(atomicLoad(&C[${C_TICK}u])));
  // A dead slot in the living range comes back as an offshoot of a living agent.
  if (a.w <= 0.0) {
    let b = ag[h % max(1u, u32(live))];
    if (b.w <= 0.0) { return; }
    let ang = unit(pcg(h)) * 6.2831853;
    a = vec4f(fract(b.xy + vec2f(cos(ang), sin(ang)) * ${f(1 / SLIME.size)}), ang, 1.0);
  }
  for (var q = 0u; q < ${MAX_BLASTS}u; q++) {
    let bz = G.blasts[q];
    if (bz.z > 0.0 && length(wrapd(bz.xy - a.xy)) < bz.z * ${f(SLIME.blastScale)}) {
      ag[i].w = 0.0;
      atomicAdd(&C[${C_SLIME_KILLS}u], 1u);
      return;
    }
  }
  let reach = ${f(SLIME.sensor / SLIME.size)};
  var s3 = vec3f(0.0);
  for (var k = 0; k < 3; k++) {
    let o = a.z + f32(k - 1) * ${f(SLIME.sensorAngle)};
    let c = ${src}[slimeCell(fract(a.xy + vec2f(cos(o), sin(o)) * reach))];
    let crowd = select(max(0.0, ${f(2 * SLIME.senseCap)} - c.x), c.x, c.x < ${f(SLIME.senseCap)});
    s3[k] = crowd + min(${f(SLIME.scentCap)}, ${f(SLIME.scentWeight)} * log(1.0 + c.y));
  }
  var head = a.z;
  if (unit(pcg(h ^ 0x9e3779b9u)) < ${f(SLIME.wander)}) {
    head += (unit(pcg(h + 17u)) - 0.5) * 2.0;
  } else if (s3.y >= s3.x && s3.y >= s3.z) {
  } else if (s3.x > s3.z) { head -= ${f(SLIME.turn)}; }
  else if (s3.z > s3.x) { head += ${f(SLIME.turn)}; }
  else { head += select(-1.0, 1.0, (h & 1u) == 1u) * ${f(SLIME.turn)}; }
  let np = fract(a.xy + vec2f(cos(head), sin(head)) * ${f(SLIME.speed / SLIME.size)});
  atomicAdd(&counts[${S_DEP}u + slimeCell(np)], 1u);
  ag[i] = vec4f(np, head, 1.0);
}`;

const slimeDiffuse = (src: string, dst: string, last: boolean) => /* wgsl */ `
@compute @workgroup_size(16, 16) fn diffuse_${src}${dst}(@builtin(global_invocation_id) id: vec3u) {
  let N = ${SLIME.size}u;
  if (id.x >= N || id.y >= N) { return; }
  let c = id.y * N + id.x;
  let me = ${src}[c];
  // Where the slime fed, the convolution keeps more of the trail for a while: a local growth spike.
  let food0 = me.z;
  var t = 0.0;
  var sc = 0.0;
  // The mold's convolution: corners, edges and a centre weight that the seasons (and food) move.
  var ms = 0.0;
  var mavg = 0.0;
  let centre = G.mold.x + ${f(MOLD.feedCentre)} * min(food0, 1.0);
  for (var oy = 0u; oy < 3u; oy++) {
    for (var ox = 0u; ox < 3u; ox++) {
      let v = ${src}[((id.y + oy + N - 1u) % N) * N + (id.x + ox + N - 1u) % N];
      t += v.x; sc += v.y;
      let side = u32(ox != 1u) + u32(oy != 1u);
      mavg += v.w / 9.0;
      ms += v.w * select(select(${f(MOLD.edge)}, ${f(MOLD.corner)}, side == 2u), centre, side == 0u);
    }
  }
  var m = 1.0 - 1.0 / (0.89 * ms * ms + 1.0);
  let dep = atomicExchange(&counts[${S_DEP}u + c], 0u);
  let smell = atomicExchange(&counts[${S_SCENT}u + c], 0u);
  let hits = atomicExchange(&counts[${S_DMG}u + c], 0u);
  let fed = atomicExchange(&counts[${S_FEED}u + c], 0u);
  let food = min(me.z * ${f(SLIME.feedFade)} + f32(fed), 4.0);
  let keep = min(G.slime.x + ${f(SLIME.feedKeep)} * min(food, 1.0), 0.985);
  t = t / 9.0 * keep + f32(dep) * ${f(SLIME.deposit)} - f32(hits) * ${f(SLIME.redWear)};
  m -= f32(hits) * ${f(MOLD.redWear)};
  sc = sc / 9.0 * ${f(SLIME.scentKeep)} + f32(smell) * ${f(SLIME.flyerScent)};
  let p = (vec2f(id.xy) + 0.5) / f32(N);
  let ship = slimeCell(G.ship.xy);
  if (c == ship && G.misc.w > 0.5) { sc += G.slime.z; }
  for (var q = 0u; q < ${MAX_BLASTS}u; q++) {
    let bz = G.blasts[q];
    if (bz.z > 0.0 && length(wrapd(bz.xy - p)) < bz.z * ${f(SLIME.blastScale)}) { t = 0.0; m = 0.0; }
  }
  t = clamp(t, 0.0, ${f(SLIME.cap)});
  m = clamp(m, 0.0, 1.0);
  ${dst}[c] = vec4f(t, min(sc, 1000.0), food, m);
  ${last ? `
  let wt = u32(min(t / ${f(SLIME.wall)}, 15.0) * 4096.0);
  // The rule's strands are a fine checkerboard of cells, so walls go by the average around a cell.
  let wm = u32(min(mavg / ${f(MOLD.wall)}, 15.0) * 4096.0);
  starts[${SB}u + c] = wt | (wm << 16u);
  if (mavg > ${f(MOLD.wall)}) { atomicAdd(&C[${C_MOLD_CELLS}u], 1u); }
  if (c == 0u) { atomicAdd(&C[${C_MOLD_TICKS}u], 1u); }
  // The patch around the cell, for its collisions on the CPU.
  let o = vec2i(i32(ship % N), i32(ship / N));
  var d = vec2i(id.xy) - o;
  let n = i32(N);
  d = d - n * vec2i(round(vec2f(d) / f32(n)));
  if (abs(d.x) <= ${SLIME.patch} && abs(d.y) <= ${SLIME.patch}) {
    let k = u32((d.y + ${SLIME.patch}) * ${PATCH_W} + d.x + ${SLIME.patch});
    atomicStore(&C[${C_SLIME_PATCH}u + k], bitcast<u32>(t));
    atomicStore(&C[${C_MOLD_PATCH}u + k], bitcast<u32>(mavg));
    if (d.x == 0 && d.y == 0) { atomicStore(&C[${C_SLIME_ORIGIN}u], u32(o.x)); atomicStore(&C[${C_SLIME_ORIGIN}u + 1u], u32(o.y)); }
  }` : ''}
}`;

const SLIME_COMPUTE = /* wgsl */ `
${GAME_STRUCT}
@group(0) @binding(0) var<uniform> G: Game;
@group(0) @binding(1) var<storage, read_write> fa: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> fb: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> ag: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> counts: array<atomic<u32>>;
@group(0) @binding(5) var<storage, read_write> starts: array<u32>;
@group(0) @binding(6) var<storage, read_write> C: array<atomic<u32>>;
${slimeAgents('fa')}
${slimeAgents('fb')}
${slimeDiffuse('fa', 'fb', false)}
${slimeDiffuse('fb', 'fa', true)}
`;

/** The slime, drawn as a full-screen pass under the particles from copy A of the trail map. */
const SLIME_RENDER = /* wgsl */ `
struct SV { centre: vec2f, scale: vec2f, res: vec2f, pad: vec2f };
@group(0) @binding(0) var<uniform> V: SV;
@group(0) @binding(1) var<storage, read> fa: array<vec4f>;
@vertex fn vs(@builtin(vertex_index) vi: u32) -> @builtin(position) vec4f {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  return vec4f(p[vi], 0.0, 1.0);
}
fn cellAt(c: vec2i) -> vec4f {
  let n = ${SLIME.size};
  return fa[u32(((c.y % n) + n) % n * n + ((c.x % n) + n) % n)];
}
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let ndc = vec2f(pos.x / V.res.x * 2.0 - 1.0, 1.0 - pos.y / V.res.y * 2.0);
  let w = V.centre + vec2f(ndc.x / V.scale.x, -ndc.y / V.scale.y);
  // Bilinear sample of the trail, so veins look smooth when zoomed in.
  let g = (w - floor(w)) * f32(${SLIME.size}) - 0.5;
  let c = vec2i(floor(g));
  let t = fract(g);
  let q = mix(mix(cellAt(c), cellAt(c + vec2i(1, 0)), t.x), mix(cellAt(c + vec2i(0, 1)), cellAt(c + vec2i(1, 1)), t.x), t.y);
  let v = q.x;
  // Mold is drawn smoothed (its cells form a fine checkerboard): the mean of a 4×4 block, sampled bilinearly.
  var mb = 0.0;
  for (var oy = -1; oy <= 2; oy++) {
    for (var ox = -1; ox <= 2; ox++) {
      let wx = select(select(1.0 - t.x, 1.0, ox == 0 || ox == 1), t.x, ox == 2);
      let wy = select(select(1.0 - t.y, 1.0, oy == 0 || oy == 1), t.y, oy == 2);
      mb += cellAt(c + vec2i(ox, oy)).w * wx * wy;
    }
  }
  mb = mb / 9.0;
  let wall = ${f(SLIME.wall)};
  let haze = smoothstep(0.0, wall * 0.5, v) * 0.25;
  let solid = smoothstep(wall * 0.8, wall * 1.2, v);
  let a = max(haze, solid * 0.85);
  // Mold: dark moss strands with a faint fuzz around them.
  let mw = ${f(MOLD.wall)};
  let ma = max(smoothstep(0.0, mw, mb) * 0.3, smoothstep(mw * 0.85, mw * 1.15, mb) * 0.8);
  if (max(a, ma) <= 0.003) { discard; }
  let col = mix(vec3f(0.85, 0.75, 0.45), vec3f(1.0, 0.93, 0.7), solid);
  let moss = vec3f(0.42, 0.55, 0.26);
  // Premultiplied: slime over mold.
  let rgb = col * a + moss * ma * (1.0 - a);
  return vec4f(rgb, a + ma * (1.0 - a));
}
`;

const RENDER = /* wgsl */ `
// range = (first index, count) of the slice of the state buffer to draw.
struct View { centre: vec2f, scale: vec2f, size: vec2f, range: vec2u, tiles: vec4u, palette: array<vec4f, 8> };
@group(0) @binding(0) var<uniform> V: View;
@group(0) @binding(1) var<storage, read> A: array<vec4f>;
@group(0) @binding(2) var<storage, read> TA: array<u32>;
struct VO { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) col: vec3f, @location(2) glow: f32 };
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) inst: u32) -> VO {
  var corners = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0), vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0));
  let n = V.range.y;
  let i = V.range.x + inst % n;
  let copy = inst / n;
  let tile = vec2f(f32(copy % V.tiles.z) - f32(V.tiles.x), f32(copy / V.tiles.z) - f32(V.tiles.y));
  let info = TA[i];
  let t = info & 15u;
  var o: VO;
  if (t >= ${EDGE}u) { o.pos = vec4f(2.0, 2.0, 0.0, 1.0); return o; }
  // Hazards, food and ammo get a soft halo so they read at a glance; flyers are drawn larger.
  var glow = 0.0;
  if (t <= 2u) { glow = 1.0; }
  // Flyers carrying pollen take on a tint of the plant's colour and a faint halo.
  let pollen = (info & ${FLYER_BIT}u) != 0u && ((info >> 24u) & 15u) != 0u && i >= arrayLength(&TA) - ${MAX_EXTRA}u;
  if (pollen) { glow = 0.5; }
  var grow = 1.0;
  if ((info & ${FLYER_BIT}u) != 0u && i >= arrayLength(&TA) - ${MAX_EXTRA}u) { grow = 1.6; }
  let c = corners[vi] * (1.0 + glow);
  var d = A[i].xy - V.centre;
  d = d - round(d) + tile;
  let ndc = d * V.scale * vec2f(1.0, -1.0) + c * V.size * grow;
  o.pos = vec4f(ndc, 0.0, 1.0);
  o.uv = c;
  o.col = V.palette[t % 8u].rgb;
  if (pollen) { o.col = mix(o.col, V.palette[(info >> 5u) & 7u].rgb, 0.45); }
  o.glow = glow;
  return o;
}
@fragment fn fs(i: VO) -> @location(0) vec4f {
  let r2 = dot(i.uv, i.uv);
  if (r2 > (1.0 + i.glow) * (1.0 + i.glow)) { discard; }
  let core = 1.0 - smoothstep(0.55, 1.0, r2);
  let halo = i.glow * 0.22 * (1.0 - smoothstep(0.0, 4.0, r2));
  let a = max(core, halo);
  return vec4f(i.col * a, a);
}
`;

export interface Camera { cx: number; cy: number; zoom: number; dot: number }
export interface GpuBullet { x: number; y: number; slot: number; uid: number; px?: number; py?: number }
/** `spent[slot]` is the uid of the last bullet fired from that slot that has hit something; `touch[s]` is the contact total of plant vertex slot s. */
/** `epoch` counts world loads: a read taken before the latest `load` carries an older epoch and must be ignored. */
export interface Counters { epoch: number; bites: number; food: number; ammo: number; kills: number; tick: number; spent: number[]; touch: Uint32Array; push: Int32Array; wear: Uint32Array; spawned: number[]; capped: number; energy: Uint32Array; eggs: Uint32Array; died: number; thorned: number; pollenSrc: Uint32Array; chained: number; chain: { x: number; y: number; left: number }[]; blast: Float32Array; delivered: number; pickups: number; stolen: number; pollen: Uint32Array; slimeOrigin: [number, number]; slimePatch: Float32Array; slimeKills: number; slimeFlyers: number; slimeDots: number; moldPatch: Float32Array; moldCells: number; moldTicks: number }

/** GPU time per stage, in milliseconds, from timestamp queries (one simulation step and one frame's drawing). */
export interface StageTimes { binning: number; flock: number; forces: number; render: number }

const STAGES = 4;
/** Size of the Game uniform: 8 vec4 header fields, the arrays, then limits, abil, life, slime and the bullets' previous spots. */
const GAME_BYTES = 16 * 8 + 16 * (MAX_BULLETS + MAX_SPAWNS + MAX_BLASTS + 5) + 16 * (MAX_BULLETS / 2);
const VIEW_BYTES = 48 + 8 * 16;

export class GameGpu {
  n = 0;
  /** Extras in use: plant slots, then flyers. */
  extras = 0;
  flyers = 0;
  /** When on, the first step of each batch and the drawing are timed with timestamp queries (where supported). */
  profiling = false;
  readonly canTime: boolean;
  private query: GPUQuerySet | null = null;
  private queryResolve: GPUBuffer | null = null;
  private queryRead: GPUBuffer | null = null;
  private queryReading = false;
  private queryPending = false;
  lastTimes: StageTimes | null = null;
  private A!: GPUBuffer;
  private TA!: GPUBuffer;
  private B!: GPUBuffer;
  private TB!: GPUBuffer;
  private counts: GPUBuffer;
  private starts: GPUBuffer;
  private matrix: GPUBuffer;
  private params: GPUBuffer;
  private game: GPUBuffer;
  private counters: GPUBuffer;
  private viewBuf: GPUBuffer;
  private viewExtra: GPUBuffer;
  private layout: GPUBindGroupLayout;
  private pipes: Record<'clear' | 'count' | 'scan' | 'escan' | 'scatter' | 'flock' | 'forces', GPUComputePipeline>;
  private render: GPURenderPipeline;
  private bind!: GPUBindGroup;
  private renderBind!: GPUBindGroup;
  private renderBindExtra!: GPUBindGroup;
  private ctx: GPUCanvasContext;
  private format: GPUTextureFormat;
  private cells = 1;
  private reading = false;
  private epoch = 0;
  private staging: GPUBuffer;
  /** The slime: two copies of the trail map (trail, scent, recent food, unused per cell), its agents, and its pipelines. */
  private fieldA: GPUBuffer;
  private fieldB: GPUBuffer;
  private agents: GPUBuffer;
  private slimePipes: Record<'agents_fa' | 'agents_fb' | 'diffuse_fafb' | 'diffuse_fbfa', GPUComputePipeline>;
  private slimeBind: GPUBindGroup;
  private slimeRender: GPURenderPipeline;
  private slimeRenderBind: GPUBindGroup;
  private slimeView: GPUBuffer;
  /** Simulation steps since the map loaded, and slime ticks run (even ticks write copy B, odd ones copy A). */
  private steps = 0;
  private slimeTicks = 0;
  slimeOn = true;

  constructor(private device: GPUDevice, private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('webgpu');
    if (!ctx) throw new Error('No WebGPU canvas context');
    this.ctx = ctx;
    this.format = navigator.gpu.getPreferredCanvasFormat();
    ctx.configure({ device, format: this.format, alphaMode: 'opaque' });

    const S = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
    const U = GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST;
    this.counts = device.createBuffer({ size: (SB + 4 * SLIME_CELLS) * 4, usage: S });
    this.starts = device.createBuffer({ size: (SB + SLIME_CELLS) * 4, usage: S });
    this.fieldA = device.createBuffer({ size: SLIME_CELLS * 16, usage: S });
    this.fieldB = device.createBuffer({ size: SLIME_CELLS * 16, usage: S });
    this.agents = device.createBuffer({ size: MAX_AGENTS * 16, usage: S });
    this.slimeView = device.createBuffer({ size: 32, usage: U });
    this.matrix = device.createBuffer({ size: K_ALL * K_ALL * 4, usage: S });
    this.params = device.createBuffer({ size: 48, usage: U });
    this.game = device.createBuffer({ size: GAME_BYTES, usage: U });
    this.counters = device.createBuffer({ size: COUNTERS * 4, usage: S });
    this.staging = device.createBuffer({ size: COUNTERS * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    this.viewBuf = device.createBuffer({ size: VIEW_BYTES, usage: U });
    this.viewExtra = device.createBuffer({ size: VIEW_BYTES, usage: U });
    this.canTime = device.features.has('timestamp-query');
    if (this.canTime) {
      this.query = device.createQuerySet({ type: 'timestamp', count: STAGES * 2 });
      this.queryResolve = device.createBuffer({ size: STAGES * 16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
      this.queryRead = device.createBuffer({ size: STAGES * 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    }

    const st = (binding: number, type: GPUBufferBindingType = 'storage'): GPUBindGroupLayoutEntry => ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: { type } });
    this.layout = device.createBindGroupLayout({
      entries: [st(0, 'uniform'), st(1), st(2), st(3), st(4), st(5), st(6), st(7, 'read-only-storage'), st(8), st(9, 'uniform')],
    });
    const module = device.createShaderModule({ code: COMPUTE });
    const pl = device.createPipelineLayout({ bindGroupLayouts: [this.layout] });
    const mk = (entryPoint: string) => device.createComputePipeline({ layout: pl, compute: { module, entryPoint } });
    this.pipes = { clear: mk('clear'), count: mk('count'), scan: mk('scan'), escan: mk('escan'), scatter: mk('scatter'), flock: mk('flock'), forces: mk('forces') };

    const slayout = device.createBindGroupLayout({ entries: [st(0, 'uniform'), st(1), st(2), st(3), st(4), st(5), st(6)] });
    const smod = device.createShaderModule({ code: SLIME_COMPUTE });
    const spl = device.createPipelineLayout({ bindGroupLayouts: [slayout] });
    const smk = (entryPoint: string) => device.createComputePipeline({ layout: spl, compute: { module: smod, entryPoint } });
    this.slimePipes = { agents_fa: smk('agents_fa'), agents_fb: smk('agents_fb'), diffuse_fafb: smk('diffuse_fafb'), diffuse_fbfa: smk('diffuse_fbfa') };
    this.slimeBind = device.createBindGroup({
      layout: slayout,
      entries: [this.game, this.fieldA, this.fieldB, this.agents, this.counts, this.starts, this.counters].map((buffer, binding) => ({ binding, resource: { buffer } })),
    });
    const blend: GPUBlendState = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } };
    const srmod = device.createShaderModule({ code: SLIME_RENDER });
    this.slimeRender = device.createRenderPipeline({
      layout: 'auto',
      vertex: { module: srmod, entryPoint: 'vs' },
      fragment: { module: srmod, entryPoint: 'fs', targets: [{ format: this.format, blend }] },
      primitive: { topology: 'triangle-list' },
    });
    this.slimeRenderBind = device.createBindGroup({
      layout: this.slimeRender.getBindGroupLayout(0),
      entries: [this.slimeView, this.fieldA].map((buffer, binding) => ({ binding, resource: { buffer } })),
    });

    const rmod = device.createShaderModule({ code: RENDER });
    this.render = device.createRenderPipeline({
      layout: 'auto',
      vertex: { module: rmod, entryPoint: 'vs' },
      fragment: {
        module: rmod, entryPoint: 'fs',
        targets: [{ format: this.format, blend: { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }],
      },
      primitive: { topology: 'triangle-list' },
    });
  }

  /** Uploads a new world: its starting particles and its fixed parameters. Resets the event counters and clears the extras. */
  load(p: Particles, w: WorldSpec): void {
    this.epoch++;
    const n = p.x.length;
    const d = this.device;
    const total = n + MAX_EXTRA;
    if (n !== this.n || !this.A) {
      for (const b of [this.A, this.TA, this.B, this.TB]) b?.destroy();
      const S = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC;
      this.A = d.createBuffer({ size: total * 16, usage: S });
      this.TA = d.createBuffer({ size: total * 4, usage: S });
      this.B = d.createBuffer({ size: total * 16, usage: S });
      this.TB = d.createBuffer({ size: total * 4, usage: S });
      this.n = n;
      this.bind = d.createBindGroup({
        layout: this.layout,
        entries: [this.params, this.A, this.TA, this.B, this.TB, this.counts, this.starts, this.matrix, this.counters, this.game].map((buffer, binding) => ({ binding, resource: { buffer } })),
      });
      const rb = (view: GPUBuffer) => d.createBindGroup({
        layout: this.render.getBindGroupLayout(0),
        entries: [view, this.A, this.TA].map((buffer, binding) => ({ binding, resource: { buffer } })),
      });
      this.renderBind = rb(this.viewBuf);
      this.renderBindExtra = rb(this.viewExtra);
    }
    const a = new Float32Array(total * 4);
    for (let i = 0; i < n; i++) { a[i * 4] = p.x[i]; a[i * 4 + 1] = p.y[i]; }
    d.queue.writeBuffer(this.A, 0, a);
    const t = new Uint32Array(total).fill(EMPTY);
    t.set(p.type);
    d.queue.writeBuffer(this.TA, 0, t);
    d.queue.writeBuffer(this.counters, 0, new Uint32Array(COUNTERS));
    this.clearSlime();
    this.extras = 0;
    this.flyers = 0;

    const g = Math.min(MAX_GRID, gridSize(w.r));
    this.cells = g * g;
    const buf = new ArrayBuffer(48);
    const u = new Uint32Array(buf), f = new Float32Array(buf);
    u[0] = n; u[1] = K_ALL; u[2] = g; u[3] = this.cells;
    f[4] = w.r; f[5] = w.beta; f[6] = w.force; f[7] = frictionFactor(w.friction); f[8] = DT;
    d.queue.writeBuffer(this.params, 0, buf);
  }

  /** Removes all slime: trail maps, agents, pending deposits and the collision copy. */
  clearSlime(): void {
    const q = this.device.queue;
    const zero = new Float32Array(SLIME_CELLS * 4);
    q.writeBuffer(this.fieldA, 0, zero);
    q.writeBuffer(this.fieldB, 0, zero);
    q.writeBuffer(this.agents, 0, new Float32Array(MAX_AGENTS * 4));
    q.writeBuffer(this.counts, SB * 4, new Uint32Array(4 * SLIME_CELLS));
    q.writeBuffer(this.starts, SB * 4, new Uint32Array(SLIME_CELLS));
    this.steps = 0;
    this.slimeTicks = 0;
  }

  /** Seeds a slime: its agents into slots [0, agents.length / 4). */
  seedSlime(agents: Float32Array<ArrayBuffer>): void {
    this.device.queue.writeBuffer(this.agents, 0, agents);
  }

  /** Stamps a patch of living mold (MOLD_STAMP) centred on (x, y), in both copies of the map, turned a quarter `turn` times. */
  stampMold(x: number, y: number, turn = 0): void {
    const q = this.device.queue, N = SLIME.size, W = MOLD_STAMP_W, h = W >> 1;
    const cx = Math.floor(x * N), cy = Math.floor(y * N);
    for (let sy = 0; sy < W; sy++) {
      for (let sx = 0; sx < W; sx++) {
        // Quarter turns keep the pattern alive (the rule's kernel is symmetric).
        let ux = sx, uy = sy;
        for (let k = 0; k < (turn & 3); k++) [ux, uy] = [W - 1 - uy, ux];
        const gx = (((cx + ux - h) % N) + N) % N, gy = (((cy + uy - h) % N) + N) % N;
        const v = new Float32Array([MOLD_STAMP[sy * W + sx]]);
        q.writeBuffer(this.fieldA, (gy * N + gx) * 16 + 12, v);
        q.writeBuffer(this.fieldB, (gy * N + gx) * 16 + 12, v);
      }
    }
  }

  /** Writes plant vertices into static slots [from, from + xs.length): positions and packed info words. */
  setStatics(from: number, xs: ArrayLike<number>, ys: ArrayLike<number>, info: Uint32Array<ArrayBuffer> | null): void {
    const m = xs.length;
    if (!m) return;
    const a = new Float32Array(m * 4);
    for (let i = 0; i < m; i++) { a[i * 4] = xs[i]; a[i * 4 + 1] = ys[i]; }
    this.device.queue.writeBuffer(this.A, (this.n + from) * 16, a);
    if (info) this.device.queue.writeBuffer(this.TA, (this.n + from) * 4, info);
  }

  /** Places the flyers (once per map); after this only the flocking kernel moves them. */
  setFlyers(xs: number[], ys: number[], vxs: number[], vys: number[], energies?: number[]): void {
    const m = Math.min(MAX_FLYERS, xs.length);
    const a = new Float32Array(m * 4), t = new Uint32Array(m);
    for (let i = 0; i < m; i++) { a.set([xs[i], ys[i], vxs[i], vys[i]], i * 4); t[i] = packExtra(FLYER, true, 0, MAX_STATIC + i); }
    this.device.queue.writeBuffer(this.A, (this.n + MAX_STATIC) * 16, a);
    this.device.queue.writeBuffer(this.TA, (this.n + MAX_STATIC) * 4, t);
    this.flyers = m;
    this.extras = MAX_EXTRA;
    const e = new Uint32Array(MAX_FLYERS);
    for (let i = 0; i < m; i++) e[i] = energies?.[i] ?? LIFE.start[0];
    this.device.queue.writeBuffer(this.counters, C_ENERGY * 4, e);
  }

  /** Brings a flyer slot to life (a hatchling) at (x, y). */
  setFlyer(slot: number, x: number, y: number, vx: number, vy: number, energy: number): void {
    this.device.queue.writeBuffer(this.A, (this.n + MAX_STATIC + slot) * 16, new Float32Array([x, y, vx, vy]));
    this.device.queue.writeBuffer(this.TA, (this.n + MAX_STATIC + slot) * 4, new Uint32Array([packExtra(FLYER, true, 0, MAX_STATIC + slot)]));
    this.device.queue.writeBuffer(this.counters, (C_ENERGY + slot) * 4, new Uint32Array([energy]));
  }

  /** Per-frame inputs: the current matrix and ship reactions, the ship and the bullets. */
  setFrame(w: WorldSpec, matrix: number[], ship: number[], sx: number, sy: number, alive: boolean, bullets: GpuBullet[], exclusion: number, spawns: (SpawnRequest | null)[] = [], blasts: Blast[] = [], topSpeed = 0, cell: CellEffects = { mouth: 0, repulsor: 0, escort: false, camo: false, bait: null, flee: 1 }, slime: SlimeFrame | null = null): void {
    const m = new Float32Array(K_ALL * K_ALL);
    m.set(matrix.slice(0, K_ALL * K_ALL));
    this.device.queue.writeBuffer(this.matrix, 0, m);
    const buf = new ArrayBuffer(GAME_BYTES);
    const f = new Float32Array(buf), u = new Uint32Array(buf);
    f.set([sx, sy, SHIP.reach * w.r, SHIP.radius, SHIP.pull, SHIP.bulletRadius, exclusion, alive ? 1 : 0]);
    u[8] = w.seed >>> 0; u[9] = Math.min(MAX_BULLETS, bullets.length); u[10] = this.extras; u[11] = MAX_STATIC;
    f.set(ship.slice(0, 8), 12);
    f.set([FLOCK.sight, FLOCK.personal, FLOCK.maxSpeed, FLOCK.minSpeed, FLOCK.align, FLOCK.cohere, FLOCK.separate, FLOCK.avoid, FLOCK.flee * cell.flee, FLOCK.particles, EDGE_RADIUS, IMPACT_SPEED], 20);
    bullets.slice(0, MAX_BULLETS).forEach((b, i) => { f.set([b.x, b.y, b.slot], 32 + i * 4); u[35 + i * 4] = b.uid >>> 0; });
    const s0 = 32 + MAX_BULLETS * 4;
    spawns.slice(0, MAX_SPAWNS).forEach((q, i) => { if (!q) return; f.set([q.x, q.y, q.colour], s0 + i * 4); u[s0 + 3 + i * 4] = q.uid >>> 0; });
    const b0 = s0 + MAX_SPAWNS * 4;
    blasts.slice(0, MAX_BLASTS).forEach((q, i) => f.set([q.x, q.y, q.radius, q.chain ?? 0], b0 + i * 4));
    // Top speed in world widths per second, as a velocity (positions move by v·dt per step, TICKS_PER_SECOND steps a second).
    const l0 = b0 + MAX_BLASTS * 4;
    f.set([topSpeed > 0 ? topSpeed / (DT * TICKS_PER_SECOND) : 0, cell.mouth, cell.repulsor, cell.escort ? 1 : 0], l0);
    f.set([cell.camo ? 1 : 0, cell.bait ? SHIP.baitPull : 0, cell.bait?.x ?? 0, cell.bait?.y ?? 0], l0 + 4);
    f.set([LIFE.hungry, LIFE.breed, LIFE.egg, LIFE.bite], l0 + 8);
    this.slimeOn = !!slime;
    f.set([slime?.keep ?? 0, slime?.agents ?? 0, slime?.shipScent ?? 0, this.slimeOn ? 1 : 0], l0 + 12);
    f.set([slime?.moldCentre ?? MOLD.centreStorm, 0, 0, 0], l0 + 16);
    bullets.slice(0, MAX_BULLETS).forEach((b, i) => f.set([b.px ?? b.x, b.py ?? b.y], l0 + 20 + i * 2));
    this.device.queue.writeBuffer(this.game, 0, buf);
  }

  step(count: number): void {
    if (!this.n || count <= 0) return;
    const enc = this.device.createCommandEncoder();
    const wgAll = Math.ceil((this.n + this.extras) / 256), wgN = Math.ceil(this.n / 256), wgC = Math.ceil(this.cells / 256);
    const wgF = Math.ceil(this.flyers / 64);
    const timed = this.profiling && !!this.query && !this.queryReading;
    const binning = (pass: GPUComputePassEncoder) => {
      pass.setPipeline(this.pipes.clear); pass.dispatchWorkgroups(wgC);
      pass.setPipeline(this.pipes.count); pass.dispatchWorkgroups(wgAll);
      pass.setPipeline(this.pipes.scan); pass.dispatchWorkgroups(1);
      pass.setPipeline(this.pipes.escan); pass.dispatchWorkgroups(1);
      pass.setPipeline(this.pipes.scatter); pass.dispatchWorkgroups(wgAll);
    };
    const flock = (pass: GPUComputePassEncoder) => { if (wgF) { pass.setPipeline(this.pipes.flock); pass.dispatchWorkgroups(wgF); } };
    const wgS = Math.ceil(SLIME.size / 16), wgA = Math.ceil(MAX_AGENTS / 64);
    /** A slime tick every SLIME.every steps: agents move and drop trail, then the convolution writes the other copy. */
    const slime = (pass: GPUComputePassEncoder) => {
      if (!this.slimeOn || this.steps++ % SLIME.every !== 0) return;
      const even = this.slimeTicks++ % 2 === 0;
      pass.setBindGroup(0, this.slimeBind);
      pass.setPipeline(even ? this.slimePipes.agents_fa : this.slimePipes.agents_fb); pass.dispatchWorkgroups(wgA);
      pass.setPipeline(even ? this.slimePipes.diffuse_fafb : this.slimePipes.diffuse_fbfa); pass.dispatchWorkgroups(wgS, wgS);
      pass.setBindGroup(0, this.bind);
    };
    const forces = (pass: GPUComputePassEncoder) => { pass.setPipeline(this.pipes.forces); pass.dispatchWorkgroups(wgN); slime(pass); };
    let from = 0;
    if (timed) {
      // The first step runs as separately timed passes; the rest of the batch as usual.
      const stage = (k: number, fn: (p: GPUComputePassEncoder) => void) => {
        const p = enc.beginComputePass({ timestampWrites: { querySet: this.query!, beginningOfPassWriteIndex: 2 * k, endOfPassWriteIndex: 2 * k + 1 } });
        p.setBindGroup(0, this.bind); fn(p); p.end();
      };
      stage(0, binning); stage(1, flock); stage(2, forces);
      this.queryPending = true;
      from = 1;
    }
    if (from < count) {
      const pass = enc.beginComputePass();
      pass.setBindGroup(0, this.bind);
      for (let s = from; s < count; s++) { binning(pass); flock(pass); forces(pass); }
      pass.end();
    }
    this.device.queue.submit([enc.finish()]);
  }

  /** Resolves the timestamps written this frame and reads them back in the background. */
  private collectTimes(enc: GPUCommandEncoder): (() => void) | null {
    if (!this.query || !this.queryResolve || !this.queryRead || !this.queryPending || this.queryReading) return null;
    enc.resolveQuerySet(this.query, 0, STAGES * 2, this.queryResolve, 0);
    enc.copyBufferToBuffer(this.queryResolve, 0, this.queryRead, 0, STAGES * 16);
    this.queryPending = false;
    this.queryReading = true;
    const read = this.queryRead;
    return () => {
      read.mapAsync(GPUMapMode.READ).then(() => {
        const t = new BigInt64Array(read.getMappedRange().slice(0));
        read.unmap();
        const ms = (i: number) => Math.max(0, Number(t[i * 2 + 1] - t[i * 2])) / 1e6;
        this.lastTimes = { binning: ms(0), flock: ms(1), forces: ms(2), render: ms(3) };
      }).catch(() => { /* device lost or page closed */ }).finally(() => { this.queryReading = false; });
    };
  }

  get gridCells(): number { return this.cells; }

  /** Increases with every `load`; counter reads carry the epoch they were taken in. */
  get counterEpoch(): number { return this.epoch; }

  /** The running totals of game events, or null while the previous read is still in flight. */
  async readCounters(): Promise<Counters | null> {
    if (this.reading) return null;
    this.reading = true;
    const epoch = this.epoch;
    try {
      const enc = this.device.createCommandEncoder();
      enc.copyBufferToBuffer(this.counters, 0, this.staging, 0, COUNTERS * 4);
      this.device.queue.submit([enc.finish()]);
      await this.staging.mapAsync(GPUMapMode.READ);
      const c = new Uint32Array(this.staging.getMappedRange().slice(0));
      this.staging.unmap();
      return { epoch, bites: c[0], food: c[1], ammo: c[2], kills: c[3], tick: c[C_TICK], spent: Array.from(c.subarray(C_HITS, C_HITS + MAX_BULLETS)), touch: c.subarray(C_TOUCH, C_TOUCH + MAX_STATIC), push: new Int32Array(c.buffer, C_PUSH * 4, 2 * MAX_STATIC), delivered: c[C_DELIVERED], capped: c[C_CAPPED], energy: c.subarray(C_ENERGY, C_ENERGY + MAX_FLYERS), eggs: c.subarray(C_EGGS, C_EGGS + MAX_STATIC), died: c[C_DIED], thorned: c[C_THORN], pollenSrc: c.subarray(C_POLLEN_SRC, C_POLLEN_SRC + MAX_STATIC), chained: c[C_CHAIN], chain: Array.from({ length: CHAIN_RING }, (_, k) => ({ x: new Float32Array(c.buffer, (C_CHAIN + 1 + 3 * k) * 4, 1)[0], y: new Float32Array(c.buffer, (C_CHAIN + 2 + 3 * k) * 4, 1)[0], left: c[C_CHAIN + 3 + 3 * k] })), blast: new Float32Array(c.buffer.slice(C_BLAST * 4, (C_BLAST + 2 * MAX_BULLETS) * 4)), pickups: c[C_PICKUP], stolen: c[C_STOLEN], pollen: c.subarray(C_POLLEN, C_POLLEN + MAX_STATIC), wear: c.subarray(C_EDGE, C_EDGE + MAX_EDGES), spawned: Array.from(c.subarray(C_SPAWN, C_SPAWN + MAX_SPAWNS)), slimeOrigin: [c[C_SLIME_ORIGIN], c[C_SLIME_ORIGIN + 1]], slimePatch: new Float32Array(c.buffer.slice(C_SLIME_PATCH * 4, (C_SLIME_PATCH + PATCH_W * PATCH_W) * 4)), slimeKills: c[C_SLIME_KILLS], slimeFlyers: c[C_SLIME_FLYERS], slimeDots: c[C_SLIME_DOTS], moldPatch: new Float32Array(c.buffer.slice(C_MOLD_PATCH * 4, (C_MOLD_PATCH + PATCH_W * PATCH_W) * 4)), moldCells: c[C_MOLD_CELLS], moldTicks: c[C_MOLD_TICKS] };
    } catch {
      return null;
    } finally {
      this.reading = false;
    }
  }

  private writeView(buf: GPUBuffer, v: Camera, w: number, hgt: number, first: number, count: number, dot: number): number {
    const dpr = window.devicePixelRatio || 1;
    const base = Math.min(w, hgt) * v.zoom;
    const [tx, ty] = tileCounts(w, hgt, base);
    const ab = new ArrayBuffer(VIEW_BYTES);
    const data = new Float32Array(ab);
    data.set([v.cx, v.cy, (2 * base) / w, (2 * base) / hgt, (2 * dot * dpr) / w, (2 * dot * dpr) / hgt]);
    new Uint32Array(ab, 24, 2).set([first, count]);
    new Uint32Array(ab, 32, 4).set([tx, ty, 2 * tx + 1, 0]);
    PALETTE.forEach((c, i) => data.set([c[0] / 255, c[1] / 255, c[2] / 255, 1], 12 + i * 4));
    this.device.queue.writeBuffer(buf, 0, ab);
    return (2 * tx + 1) * (2 * ty + 1);
  }

  draw(v: Camera, background: [number, number, number]): void {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr)), hgt = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== hgt) { this.canvas.width = w; this.canvas.height = hgt; }
    const copies = this.writeView(this.viewBuf, v, w, hgt, 0, this.n, v.dot);
    if (this.extras) this.writeView(this.viewExtra, v, w, hgt, this.n, this.extras, v.dot * 1.15);
    const enc = this.device.createCommandEncoder();
    const timed = this.queryPending && !this.queryReading && !!this.query;
    const pass = enc.beginRenderPass({
      colorAttachments: [{ view: this.ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: background[0], g: background[1], b: background[2], a: 1 } }],
      ...(timed ? { timestampWrites: { querySet: this.query!, beginningOfPassWriteIndex: 6, endOfPassWriteIndex: 7 } } : {}),
    });
    if (this.n && this.slimeOn) {
      const base = Math.min(w, hgt) * v.zoom;
      this.device.queue.writeBuffer(this.slimeView, 0, new Float32Array([v.cx, v.cy, (2 * base) / w, (2 * base) / hgt, w, hgt, 0, 0]));
      pass.setPipeline(this.slimeRender);
      pass.setBindGroup(0, this.slimeRenderBind);
      pass.draw(3);
    }
    if (this.n) {
      pass.setPipeline(this.render);
      pass.setBindGroup(0, this.renderBind);
      pass.draw(6, this.n * copies);
      if (this.extras) {
        pass.setBindGroup(0, this.renderBindExtra);
        pass.draw(6, this.extras * copies);
      }
    }
    pass.end();
    const after = timed ? this.collectTimes(enc) : null;
    this.device.queue.submit([enc.finish()]);
    after?.();
  }

  /** Milliseconds until the GPU has finished everything submitted so far (whole-frame GPU latency). */
  async drain(): Promise<number> {
    const t0 = performance.now();
    await this.device.queue.onSubmittedWorkDone();
    return performance.now() - t0;
  }

  /** Writes plant edges into edge slots [from, from + n): centre and half-vector per edge, and info words. */
  setEdges(from: number, seg: Float32Array<ArrayBuffer>, info: Uint32Array<ArrayBuffer>): void {
    this.device.queue.writeBuffer(this.A, (this.n + EDGE_BASE + from) * 16, seg);
    this.device.queue.writeBuffer(this.TA, (this.n + EDGE_BASE + from) * 4, info);
  }

  /** Makes the extras active up to the end of the plant slots even before flyers are placed. */
  useStatics(): void { if (this.extras < MAX_STATIC) this.extras = MAX_STATIC; }

  destroy(): void {
    for (const b of [this.A, this.TA, this.B, this.TB, this.counts, this.starts, this.matrix, this.params, this.game, this.counters, this.staging, this.viewBuf, this.viewExtra, this.fieldA, this.fieldB, this.agents, this.slimeView, this.queryResolve, this.queryRead]) b?.destroy();
    this.query?.destroy();
  }
}
