/**
 * The slime hunter: a Physarum (slime mould) model on a grid under the particles.
 *
 * Thousands of tiny agents crawl over a trail map. Each one senses the map at three points ahead of it
 * (left, straight, right), turns towards the strongest, steps forward and drops a little trail. Every
 * slime tick the trail map is blurred with a 3×3 convolution and scaled down a little (it evaporates),
 * so trails that many agents follow grow into thick veins and the rest fade. Prey (flyers and the cell)
 * leave scent on a second map that the agents also follow, so veins reach out towards them.
 *
 * Trail above `wall` is solid: particles, flyers and the cell can't pass it. Flyers that touch it are
 * eaten and dots of the slime's food colour are absorbed, which grows the slime (more agents) and, where
 * it fed, slows evaporation for a while (a local change to the convolution's weights, so the slime
 * spikes there). Red dots that hit a vein wear it down; a bullet that hits one bursts and clears it.
 * Seasons scale the convolution too: storms let the slime spread, calm weather makes it recede.
 *
 * The automaton has two copies of the map (A and B) and alternates between them; only copy A, every
 * second slime tick, is drawn and used for collisions, so the slime never flickers.
 */

/** Tuning, kept in one place for playtesting. Distances are in grid cells unless they say otherwise. */
export const SLIME = {
  /** Grid size (cells per world width). */
  size: 256,
  /** Agent slots on the GPU. */
  maxAgents: 6000,
  /** Agents the slime starts with, and the fewest it lives with (below this it dies out and reseeds later). */
  startAgents: 2400,
  minAgents: 150,
  /** One slime tick every this many simulation steps (90 a second). */
  every: 2,
  /** Sensor distance, sensor angle and turn per tick (radians), and step per tick. */
  sensor: 9,
  sensorAngle: 0.39,
  turn: 0.785,
  speed: 0.7,
  /** Chance per tick that an agent turns a random amount (so the slime keeps exploring). */
  wander: 0.02,
  /**
   * Trail dropped per agent per tick, and the trail an agent's sensor likes most: above it, the sensor
   * reads less again (crowding), so agents spread into a body with veins instead of piling into one lump.
   */
  deposit: 5,
  senseCap: 25,
  /** Fraction of trail kept per tick in calm weather and in a storm (the convolution's total weight). */
  keepCalm: 0.86,
  keepStorm: 0.92,
  /** Extra fraction kept where the slime fed recently (on top of the season), and how fast that fades. */
  feedKeep: 0.06,
  feedFade: 0.985,
  /** Trail above this is a wall (the veins); below it the slime's body is a harmless haze. */
  wall: 80,
  /** Highest trail value (keeps feeding spots from running away). */
  cap: 200,
  /** Scent: how strongly agents follow it (and the most it can count), how much prey leaves per tick, and the fraction kept per tick. */
  scentWeight: 3,
  scentCap: 6,
  shipScent: 40,
  flyerScent: 2,
  scentKeep: 0.995,
  /** Trail a red dot rubs off a vein each time it hits one. */
  redWear: 3,
  /** Agents gained per flyer eaten and per food dot absorbed. */
  perFlyer: 15,
  perDot: 1,
  /** Agents gained (storm) or lost (calm) per second, at the extremes of the season. */
  stormGrowth: 12,
  calmShrink: 18,
  /** Bullets that hit a vein clear trail and kill agents within this many blast radii. */
  blastScale: 1.6,
  /** Hull damage per second while the cell touches a vein. */
  bite: 6,
  /** Seconds before a dead slime seeds again somewhere out of sight, and the radius of a new seed patch (world widths). */
  reseed: 45,
  seedRadius: 0.05,
  /** Half-width of the trail patch around the cell that the GPU sends back for collisions. */
  patch: 5,
};

/**
 * Mold: a second, slower growth on the same grid (the fourth number of each cell), run by a plain
 * convolution automaton, the "Slime mould" rule of the convolution automata: each cell becomes
 * act(Σ kernel × neighbours) with act(x) = 1 − 1/(0.89x² + 1). Its strands are walls but don't burn.
 * Small changes to the kernel's centre weight decide whether it spreads, holds or recedes, so the
 * seasons move that weight, and where it fed (on the same blue dots as the slime) it grows faster.
 * Random noise rarely survives this rule, so new mold is always stamped from a patch known to live.
 */
export const MOLD = {
  corner: 0.8,
  edge: -0.85,
  /** Centre weight in calm weather (spreads) and in a storm (holds still; above about −0.16 young patches die). */
  centreCalm: -0.225,
  centreStorm: -0.17,
  /** Extra centre weight where the mold fed recently (more negative grows faster). */
  feedCentre: -0.05,
  /** Above this coverage of the map, calm weather stops helping it spread. */
  maxCover: 0.18,
  /** Mold above this, averaged over a cell and its eight neighbours (the strands are a fine checkerboard), is a wall. */
  wall: 0.3,
  /** Mold a red dot rubs off each time it hits a strand. */
  redWear: 0.15,
  /** Mold patches the map starts with, and seconds before a new one is stamped after it dies out. */
  seeds: 3,
  reseed: 40,
};

/** A small patch of mold that lives and grows under the calm kernel (found by running the rule from noise). 11 × 11, row by row. */
export const MOLD_STAMP_W = 11;
export const MOLD_STAMP = [
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0.01, 0.02, 0.17, 0.13, 0.24, 0.06, 0.04, 0, 0, 0,
  0, 0.02, 0, 0.19, 0.01, 0.26, 0, 0.05, 0, 0, 0,
  0, 0.22, 0.23, 0.66, 0.46, 0.71, 0.35, 0.41, 0.02, 0.02, 0,
  0, 0.18, 0.01, 0.49, 0.05, 0.53, 0.03, 0.3, 0, 0.02, 0,
  0, 0.4, 0.4, 0.77, 0.54, 0.8, 0.5, 0.6, 0.07, 0.06, 0,
  0, 0.16, 0.01, 0.48, 0.05, 0.53, 0.02, 0.3, 0, 0.02, 0,
  0, 0.19, 0.2, 0.63, 0.44, 0.7, 0.35, 0.41, 0.02, 0.02, 0,
  0, 0.01, 0, 0.15, 0, 0.24, 0, 0.05, 0, 0, 0,
  0, 0.01, 0.01, 0.14, 0.12, 0.22, 0.06, 0.04, 0, 0, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
];

/** The kernel's centre weight for the weather, held back from spreading once the mold covers too much. */
export function moldCentre(danger: number, cover: number): number {
  let c = MOLD.centreCalm + (MOLD.centreStorm - MOLD.centreCalm) * danger;
  if (cover > MOLD.maxCover) c = Math.max(c, MOLD.centreStorm);
  return c;
}

/** The colour the slime absorbs (the blue wildlife dots). */
export const SLIME_FOOD = 3;

export const SLIME_CELLS = SLIME.size * SLIME.size;
export const PATCH_W = 2 * SLIME.patch + 1;

/** Fraction of trail kept per tick at a given danger level (0 calm, 1 storm). */
export const slimeKeep = (danger: number) => SLIME.keepCalm + (SLIME.keepStorm - SLIME.keepCalm) * danger;

/** Change in agents per second from the weather alone. */
export const slimeDrift = (danger: number) => (danger > 0.5 ? SLIME.stormGrowth * (danger - 0.5) * 2 : -SLIME.calmShrink * (0.5 - danger) * 2);

/** A new slime: agents scattered over a disc around (x, y), facing every way. */
export function seedAgents(x: number, y: number, count: number, rand: () => number): Float32Array<ArrayBuffer> {
  const a = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const ang = rand() * Math.PI * 2, d = Math.sqrt(rand()) * SLIME.seedRadius;
    const px = x + Math.cos(ang) * d, py = y + Math.sin(ang) * d;
    a.set([px - Math.floor(px), py - Math.floor(py), rand() * Math.PI * 2, 1], i * 4);
  }
  return a;
}

/** A place for a new slime, at least `away` world widths from (x, y) on the torus. */
export function seedSpot(x: number, y: number, away: number, rand: () => number): [number, number] {
  for (let t = 0; t < 50; t++) {
    const sx = rand(), sy = rand();
    const dx = sx - x - Math.round(sx - x), dy = sy - y - Math.round(sy - y);
    if (Math.hypot(dx, dy) >= away) return [sx, sy];
  }
  return [(x + 0.5) % 1, (y + 0.5) % 1];
}

/**
 * The trail patch around the cell, as the GPU last saw it: `values[(dy + p) * W + dx + p]` is the trail
 * in cell (ox + dx, oy + dy). `solidNear` says whether a disc of radius r at (x, y) overlaps a wall cell.
 */
export interface SlimePatch { ox: number; oy: number; values: Float32Array; mold?: Float32Array }

/** Whether patch cell k is a wall (slime vein or mold strand), and whether it burns (slime only). */
const solidAt = (patch: SlimePatch, k: number) => patch.values[k] > SLIME.wall || (!!patch.mold && patch.mold[k] > MOLD.wall);

export function solidNear(patch: SlimePatch | null, x: number, y: number, r: number, burnOnly = false): boolean {
  if (!patch) return false;
  const S = SLIME.size, p = SLIME.patch;
  const cx = x * S, cy = y * S, rr = r * S;
  const x0 = Math.floor(cx - rr), x1 = Math.floor(cx + rr), y0 = Math.floor(cy - rr), y1 = Math.floor(cy + rr);
  for (let gy = y0; gy <= y1; gy++) {
    for (let gx = x0; gx <= x1; gx++) {
      // Offset from the patch centre, the shorter way round the torus.
      let dx = gx - patch.ox, dy = gy - patch.oy;
      dx -= Math.round(dx / S) * S; dy -= Math.round(dy / S) * S;
      if (Math.abs(dx) > p || Math.abs(dy) > p) continue;
      const k = (dy + p) * PATCH_W + dx + p;
      if (burnOnly ? patch.values[k] <= SLIME.wall : !solidAt(patch, k)) continue;
      // Closest point of the cell square to the disc centre.
      const nx = Math.max(gx, Math.min(cx, gx + 1)), ny = Math.max(gy, Math.min(cy, gy + 1));
      if (Math.hypot(nx - cx, ny - cy) < rr) return true;
    }
  }
  return false;
}

/**
 * Moves the cell from (x0, y0) to (x1, y1) unless that runs into a wall: then it tries sliding along x
 * or y alone, and stops if neither is free. A cell that is already inside the slime moves freely (it is
 * being eaten; it has to shoot its way out, but it shouldn't be stuck forever).
 */
export function slideSlime(patch: SlimePatch | null, x0: number, y0: number, x1: number, y1: number, r: number): { x: number; y: number; hitX: boolean; hitY: boolean } {
  const wrap = (v: number) => v - Math.floor(v);
  if (!patch || solidNear(patch, x0, y0, r) || !solidNear(patch, x1, y1, r)) return { x: x1, y: y1, hitX: false, hitY: false };
  const dx = x1 - x0 - Math.round(x1 - x0), dy = y1 - y0 - Math.round(y1 - y0);
  if (!solidNear(patch, wrap(x0 + dx), y0, r)) return { x: wrap(x0 + dx), y: y0, hitX: false, hitY: true };
  if (!solidNear(patch, x0, wrap(y0 + dy), r)) return { x: x0, y: wrap(y0 + dy), hitX: true, hitY: false };
  return { x: x0, y: y0, hitX: true, hitY: true };
}
