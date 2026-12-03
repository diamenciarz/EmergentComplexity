import { rng } from '../../lib/rng';
import { radiusFor } from '../particles/model';

/**
 * Swarm Pilot: a small ship flying through a Particle Life world.
 *
 * Everything about a map follows from one seed: the starting positions, the two
 * attraction matrices the world swings between (a calm one and a stormy one),
 * how each colour reacts to the ship, the slow per-entry wobble, and the season
 * schedule. Nothing in this file touches the GPU, so it is unit-tested and
 * shared with the HUD (which draws the season forecast from it).
 */

/** Colour roles. The numbers are palette indices: red, yellow, green, then two harmless "wildlife" colours. */
export const HAZARD = 0;
export const AMMO = 1;
export const FOOD = 2;
export const K = 5;
/** Flyers (boids) and plant wood have colours of their own, which only ever cause forces. */
export const FLYER = 5;
export const WOOD = 6;
/** Width of the attraction matrix on the GPU: the five particle colours plus flyers and wood. */
export const K_ALL = 7;
export const ROLE_NAMES = ['Hazard', 'Ammo', 'Food', 'Wildlife', 'Wildlife', 'Flyer', 'Plant'];

/** Simulation ticks per second of play. One tick is one Particle Life step. */
export const TICKS_PER_SECOND = 90;
export const N_PARTICLES = 14000;
export const MAX_BULLETS = 32;

export interface Wobble { amp: number; period: number; phase: number }

export interface WorldSpec {
  seed: number;
  k: number;
  n: number;
  r: number;
  friction: number;
  force: number;
  beta: number;
  /** k×k matrices, row-major: matrix[i*k + j] is how colour i reacts to colour j. */
  calm: number[];
  storm: number[];
  /** How each particle colour reacts to flyers and to plant wood: k rows × [flyer, wood]. */
  extraCalm: number[];
  extraStorm: number[];
  /** How flyers react to each particle colour (they feel these only weakly). */
  flyerRow: number[];
  /** How each colour reacts to the ship (positive: drawn to it). */
  shipCalm: number[];
  shipStorm: number[];
  /** Small independent drift of every matrix entry, so no two calm spells are quite alike. */
  wobble: Wobble[];
  /** Season schedule: two incommensurate waves, in ticks. */
  season: { p1: number; p2: number; ph1: number; ph2: number; mix: number; bias: number };
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const round2 = (x: number) => Math.round(x * 100) / 100;

export function makeWorld(seed: number): WorldSpec {
  const rand = rng((seed ^ 0x51ab1e) >>> 0);
  const u = (lo: number, hi: number) => lo + (hi - lo) * rand();
  const k = K;
  const at = (i: number, j: number) => i * k + j;

  const calm = Array.from({ length: k * k }, () => round2(u(-0.8, 0.8)));
  calm[at(FOOD, FOOD)] = round2(u(0.55, 0.9)); // food grows in clumps you can harvest
  calm[at(AMMO, AMMO)] = round2(u(0.3, 0.7));
  calm[at(HAZARD, HAZARD)] = round2(u(0.2, 0.6));
  calm[at(HAZARD, FOOD)] = round2(u(-0.4, 0.1)); // in calm weather hazards leave food alone
  calm[at(FOOD, HAZARD)] = round2(u(-0.3, 0.2));

  const storm = calm.map((v) => round2(clamp(v + u(-0.7, 0.7), -1, 1)));
  storm[at(HAZARD, FOOD)] = round2(u(0.6, 1)); // storms: hazards swarm the food...
  storm[at(FOOD, HAZARD)] = round2(u(-0.9, -0.4)); // ...and the food scatters
  storm[at(HAZARD, HAZARD)] = round2(u(-0.2, 0.5));
  storm[at(FOOD, FOOD)] = round2(u(0.1, 0.5));

  // Food is a little skittish even when calm, so it has to be chased rather than vacuumed up.
  const shipCalm = [round2(u(-0.7, -0.2)), round2(u(0, 0.15)), round2(u(-0.35, 0)), round2(u(-0.3, 0.3)), round2(u(-0.3, 0.3))];
  const shipStorm = [round2(u(0.75, 1)), round2(u(-0.1, 0.1)), round2(u(-0.7, -0.35)), round2(u(-0.5, 0.5)), round2(u(-0.5, 0.5))];

  // Reactions to flyers and wood. Wood is mostly something to cling to or keep away from; flyers stir things up.
  // (A separate random stream, so adding these kept every earlier map's matrices and seasons unchanged.)
  const r2 = rng((seed ^ 0x9a7d3) >>> 0);
  const u2 = (lo: number, hi: number) => lo + (hi - lo) * r2();
  const extraCalm: number[] = [], extraStorm: number[] = [];
  for (let i = 0; i < k; i++) {
    extraCalm.push(round2(u2(-0.6, 0.8)), round2(u2(-0.3, 0.7)));
    extraStorm.push(round2(u2(-0.9, 0.9)), round2(u2(-0.5, 0.5)));
  }
  extraStorm[FOOD * 2 + 1] = round2(u2(0.4, 0.8));
  // Flyers chase or shun particle colours; drawn last so the reactions above stay as they were.
  const flyerRow = Array.from({ length: k }, () => round2(u2(-1, 1))); // in storms food shelters in the plants

  const wobble = Array.from({ length: k * k }, () => ({ amp: round2(u(0.04, 0.16)), period: Math.round(u(1800, 7200)), phase: u(0, Math.PI * 2) }));

  const p1 = Math.round(u(100, 160) * TICKS_PER_SECOND);
  const season = { p1, p2: Math.round(p1 * u(0.31, 0.47)), ph1: u(0, Math.PI * 2), ph2: u(0, Math.PI * 2), mix: round2(u(0.2, 0.4)), bias: round2(u(-0.1, 0.1)) };

  const n = N_PARTICLES;
  return { seed, k, n, r: radiusFor(n, 24), friction: 0.05, force: 10, beta: 0.3, calm, storm, extraCalm, extraStorm, flyerRow, shipCalm, shipStorm, wobble, season };
}

/** Danger level in [0, 1] at a given tick: 0 is the calmest weather, 1 a full storm. */
export function danger(w: WorldSpec, tick: number): number {
  const s = w.season;
  const wave = (1 - s.mix) * Math.sin((2 * Math.PI * tick) / s.p1 + s.ph1) + s.mix * Math.sin((2 * Math.PI * tick) / s.p2 + s.ph2);
  // Sharpen the wave a little so seasons have clear calm and stormy stretches rather than lingering in between.
  const x = clamp(0.5 + 0.62 * (wave + s.bias), 0, 1);
  return x * x * (3 - 2 * x);
}

/**
 * The forces in effect at a tick: a K_ALL×K_ALL matrix (rows for particle colours only; flyers and
 * wood feel nothing from it) and how each colour reacts to the ship.
 */
export function forcesAt(w: WorldSpec, tick: number, out?: { matrix: number[]; ship: number[] }): { matrix: number[]; ship: number[] } {
  const d = danger(w, tick);
  const o = out ?? { matrix: new Array(K_ALL * K_ALL).fill(0), ship: new Array(w.k).fill(0) };
  for (let i = 0; i < w.k; i++) {
    for (let j = 0; j < w.k; j++) {
      const e = i * w.k + j, wb = w.wobble[e];
      o.matrix[i * K_ALL + j] = clamp(w.calm[e] + (w.storm[e] - w.calm[e]) * d + wb.amp * Math.sin((2 * Math.PI * tick) / wb.period + wb.phase), -1, 1);
    }
    for (let x = 0; x < 2; x++) o.matrix[i * K_ALL + w.k + x] = w.extraCalm[i * 2 + x] + (w.extraStorm[i * 2 + x] - w.extraCalm[i * 2 + x]) * d;
    o.ship[i] = w.shipCalm[i] + (w.shipStorm[i] - w.shipCalm[i]) * d;
    o.matrix[FLYER * K_ALL + i] = w.flyerRow[i];
  }
  return o;
}

/** The tick a map's game clock starts at: the first calm moment, so every map opens with time to look around. */
export function startTick(w: WorldSpec): number {
  for (let t = 0; t < 1200 * TICKS_PER_SECOND; t += TICKS_PER_SECOND) if (danger(w, t) < 0.2) return t;
  return 0;
}

export type SeasonName = 'Calm' | 'Unsettled' | 'Stormy' | 'Storm';
export function seasonName(d: number): SeasonName {
  return d < 0.3 ? 'Calm' : d < 0.55 ? 'Unsettled' : d < 0.8 ? 'Stormy' : 'Storm';
}

/** Ticks until the danger level next crosses `level` going the other way (null if not within `horizon`). */
export function nextChange(w: WorldSpec, tick: number, level = 0.55, horizon = 600 * TICKS_PER_SECOND): number | null {
  const above = danger(w, tick) >= level;
  const stepT = TICKS_PER_SECOND / 2;
  for (let t = stepT; t <= horizon; t += stepT) if ((danger(w, tick + t) >= level) !== above) return t;
  return null;
}

// --------------------------------------------------------------------- ship

export interface Ship {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Heading in radians; 0 points right, angles grow clockwise on screen (y points down). */
  angle: number;
  hull: number;
  /** Shield points, built up by eating food while the hull is full. Bites take the shield first. */
  armour: number;
  ammo: number;
  food: number;
  kills: number;
  /** Ticks of invulnerability left (after launch). */
  shield: number;
  cooldown: number;
  /** Nectar collected from pollinated plants, spent on upgrades. */
  nectar: number;
  /** Mutations the cell has evolved (ids from EVOLUTION). */
  traits: string[];
  /** Ticks left on an active ability, and ticks until it can be used again. */
  camo: number;
  camoCooldown: number;
  bait: { x: number; y: number; ticks: number } | null;
  baitCooldown: number;
}

/**
 * The evolutionary tree: a few directions the cell can mutate in, each a short chain.
 * A mutation needs the one before it in its branch, and costs nectar.
 */
export interface Mutation { id: string; branch: string; name: string; what: string; cost: number; requires?: string }
export const EVOLUTION: Mutation[] = [
  { id: 'flagellum', branch: 'Motion', name: 'Flagellum', what: '18% faster swimming.', cost: 2 },
  { id: 'cilia', branch: 'Motion', name: 'Cilia', what: 'Sharper turns and fast sideways moves (Q/E).', cost: 3, requires: 'flagellum' },
  { id: 'flagellum2', branch: 'Motion', name: 'Double flagellum', what: 'Another 18% faster.', cost: 5, requires: 'cilia' },
  { id: 'mouth', branch: 'Feeding', name: 'Bigger mouth', what: 'Eat food and ammo from further away.', cost: 2 },
  { id: 'bait', branch: 'Feeding', name: 'Attractor bait', what: 'Press B to drop a lure that draws red dots to it for 6 s.', cost: 4, requires: 'mouth' },
  { id: 'repulsor', branch: 'Feeding', name: 'Repulsor membrane', what: 'Red dots near you are pushed away.', cost: 6, requires: 'bait' },
  { id: 'membrane', branch: 'Defence', name: 'Thick membrane', what: '+25 health and +25 shield.', cost: 2 },
  { id: 'camo', branch: 'Defence', name: 'Camouflage', what: 'Press C: red dots lose track of you for 3 s.', cost: 4, requires: 'membrane' },
  { id: 'regrowth', branch: 'Defence', name: 'Regrowth', what: 'Your shield regrows while you are healthy.', cost: 5, requires: 'camo' },
  { id: 'spores', branch: 'Spores', name: 'Spore burst', what: 'Bigger blasts and 20 more ammo.', cost: 2 },
  { id: 'chain', branch: 'Spores', name: 'Chain shot', what: 'Red dots destroyed by a blast burst too.', cost: 5, requires: 'spores' },
  { id: 'spores2', branch: 'Spores', name: 'Heavy spores', what: 'Even bigger blasts and 20 more ammo.', cost: 5, requires: 'chain' },
  { id: 'pheromone', branch: 'Flock', name: 'Pheromone', what: 'Flocks follow you instead of fleeing.', cost: 3 },
  { id: 'escort', branch: 'Flock', name: 'Escort flock', what: 'Flyers carrying pollen push red dots away.', cost: 5, requires: 'pheromone' },
];
export const BRANCHES = [...new Set(EVOLUTION.map((m) => m.branch))];

export const hasTrait = (s: Pick<Ship, 'traits'>, id: string) => s.traits.includes(id);

/** Whether the cell can evolve this mutation now: not yet owned, its predecessor owned, enough nectar. */
export function canEvolve(s: Ship, id: string): boolean {
  const m = EVOLUTION.find((x) => x.id === id);
  return !!m && !hasTrait(s, id) && (!m.requires || hasTrait(s, m.requires)) && s.nectar >= m.cost;
}

/** Evolves a mutation if possible. Returns true if it happened. */
export function evolve(s: Ship, id: string): boolean {
  if (!canEvolve(s, id)) return false;
  const m = EVOLUTION.find((x) => x.id === id)!;
  s.nectar -= m.cost;
  s.traits.push(id);
  if (id === 'membrane') s.hull += 25;
  return true;
}

/** The ship's numbers after mutations. */
export function shipStats(s: Pick<Ship, 'traits'>) {
  const t = (id: string) => s.traits.includes(id);
  const spores = (t('spores') ? 1 : 0) + (t('spores2') ? 1 : 0);
  return {
    speed: 1 + 0.18 * ((t('flagellum') ? 1 : 0) + (t('flagellum2') ? 1 : 0)),
    strafe: t('cilia') ? 1.8 : 1,
    turn: t('cilia') ? 1.35 : 1,
    mouth: t('mouth') ? 1.45 : 1,
    maxHull: SHIP.maxHull + (t('membrane') ? 25 : 0),
    maxArmour: SHIP.maxArmour + (t('membrane') ? 25 : 0),
    maxAmmo: SHIP.maxAmmo + 20 * spores,
    blast: SHIP.blastRadius * (1 + 0.45 * spores),
    chain: t('chain'),
    /** Shield points regrown per second (while the hull is full). */
    regen: t('regrowth') ? 2 : 0,
    repulsor: t('repulsor') ? 1 : 0,
    pheromone: t('pheromone'),
    escort: t('escort'),
  };
}

/** Uses an active ability (camouflage or bait) if the cell has it and it is ready. */
export function useAbility(s: Ship, id: 'camo' | 'bait'): boolean {
  if (!hasTrait(s, id)) return false;
  if (id === 'camo') {
    if (s.camoCooldown > 0) return false;
    s.camo = Math.round(SHIP.camoTime * TICKS_PER_SECOND);
    s.camoCooldown = Math.round(SHIP.camoCooldown * TICKS_PER_SECOND);
  } else {
    if (s.baitCooldown > 0) return false;
    s.bait = { x: s.x, y: s.y, ticks: Math.round(SHIP.baitTime * TICKS_PER_SECOND) };
    s.baitCooldown = Math.round(SHIP.baitCooldown * TICKS_PER_SECOND);
  }
  return true;
}

/**
 * Keys held this tick. In 'steer' mode up/down push along the heading and left/right turn (strafeLeft/strafeRight
 * slide sideways). In 'swim' mode the four directions move on screen and the cell turns to face where it goes.
 */
export interface Controls { thrust: boolean; reverse: boolean; left: boolean; right: boolean; fire: boolean; strafeLeft?: boolean; strafeRight?: boolean; mode?: ControlMode }
export type ControlMode = 'steer' | 'swim';

/** `id` is the bullet's slot on the GPU (0..MAX_BULLETS-1); `uid` numbers bullets from 1 in the order they were fired. */
export interface Bullet { x: number; y: number; vx: number; vy: number; ttl: number; id: number; uid: number }

export const SHIP = {
  /** Contact radius in world widths: particles closer than this are eaten or bite. */
  radius: 0.0055,
  /** Range at which particles feel the ship, as a multiple of the interaction radius. */
  reach: 3,
  /** How strongly particles react to the ship, relative to the particle-particle force. */
  pull: 2.2,
  thrust: 0.16,
  reverse: 0.08,
  turn: 3.6,
  strafe: 0.12,
  /** Fraction of forward velocity kept per second. */
  drag: 0.3,
  /** Fraction of sideways velocity kept per second in steer mode: grip, so turning changes direction instead of sliding. */
  grip: 0.002,
  /** Swim mode: acceleration, fraction of velocity kept per second, and how fast the cell turns to face its motion. */
  swim: 0.2,
  swimDrag: 0.12,
  swimTurn: 9,
  maxHull: 100,
  /** Largest shield food can build up once health is full. */
  maxArmour: 50,
  /** Shield gained per food dot eaten at full health. */
  armourPerFood: 0.5,
  startAmmo: 15,
  maxAmmo: 60,
  /** Ammo gained per yellow dot picked up. */
  ammoPerDot: 0.5,
  bite: 4,
  repair: 1,
  bulletSpeed: 0.42,
  bulletLife: 1.1,
  bulletRadius: 0.006,
  fireDelay: 0.16,
  shieldTime: 3,
  /** Radius of a bullet's blast (world widths): every red dot inside it is destroyed too. */
  blastRadius: 0.01,
  /** Fastest any dot may move, in world widths per second. The cell's top speed is about 0.13 (0.09 in swim mode); at 0.09 about half of all dots were held back, so the cap sits just above the cell. */
  dotTopSpeed: 0.15,
  /** How close the cell must come to a nectar vertex to collect it. */
  nectarReach: 2.5,
  camoTime: 3,
  camoCooldown: 15,
  baitTime: 6,
  baitCooldown: 14,
  /** How hard the bait pulls red dots, relative to the particle force. */
  baitPull: 3,
};

export function newShip(w: WorldSpec): Ship {
  const r = rng((w.seed ^ 0xc0ffee) >>> 0);
  return { x: r(), y: r(), vx: 0, vy: 0, angle: -Math.PI / 2, hull: SHIP.maxHull, armour: 0, ammo: SHIP.startAmmo, food: 0, kills: 0, shield: SHIP.shieldTime * TICKS_PER_SECOND, cooldown: 0, nectar: 0, traits: [], camo: 0, camoCooldown: 0, bait: null, baitCooldown: 0 };
}

const wrap = (x: number) => x - Math.floor(x);

/** Advances the ship and its bullets by one tick. Returns a bullet if one was fired. */
export function stepShip(s: Ship, c: Controls, bullets: Bullet[], slot: number, uid = 0): Bullet | null {
  const dt = 1 / TICKS_PER_SECOND;
  const st = shipStats(s);
  if ((c.mode ?? 'steer') === 'swim') {
    // Move in screen directions (y points down); face the way you are going.
    const mx = (c.right ? 1 : 0) - (c.left ? 1 : 0), my = (c.reverse ? 1 : 0) - (c.thrust ? 1 : 0);
    const m = Math.hypot(mx, my);
    if (m > 0) {
      s.vx += (mx / m) * SHIP.swim * st.speed * dt; s.vy += (my / m) * SHIP.swim * st.speed * dt;
      const target = Math.atan2(my, mx);
      let da = target - s.angle;
      da -= Math.round(da / (2 * Math.PI)) * 2 * Math.PI;
      s.angle += Math.sign(da) * Math.min(Math.abs(da), SHIP.swimTurn * st.turn * dt);
    }
    const keep = Math.pow(SHIP.swimDrag, dt);
    s.vx *= keep; s.vy *= keep;
  } else {
    if (c.left) s.angle -= SHIP.turn * st.turn * dt;
    if (c.right) s.angle += SHIP.turn * st.turn * dt;
    const fx = Math.cos(s.angle), fy = Math.sin(s.angle);
    const acc = ((c.thrust ? SHIP.thrust : 0) - (c.reverse ? SHIP.reverse : 0)) * st.speed;
    const side = ((c.strafeRight ? SHIP.strafe : 0) - (c.strafeLeft ? SHIP.strafe : 0)) * st.strafe * st.speed;
    s.vx += (fx * acc - fy * side) * dt; s.vy += (fy * acc + fx * side) * dt;
    // Traction: split velocity into forward and sideways parts and let the sideways part die quickly.
    let fwd = s.vx * fx + s.vy * fy, lat = -s.vx * fy + s.vy * fx;
    fwd *= Math.pow(SHIP.drag, dt);
    lat *= Math.pow(side ? SHIP.drag : SHIP.grip, dt);
    s.vx = fx * fwd - fy * lat; s.vy = fy * fwd + fx * lat;
  }
  const ax = Math.cos(s.angle), ay = Math.sin(s.angle);
  s.x = wrap(s.x + s.vx * dt); s.y = wrap(s.y + s.vy * dt);
  if (s.shield > 0) s.shield--;
  if (s.cooldown > 0) s.cooldown--;
  if (s.camo > 0) s.camo--;
  if (s.camoCooldown > 0) s.camoCooldown--;
  if (s.baitCooldown > 0) s.baitCooldown--;
  if (s.bait && --s.bait.ticks <= 0) s.bait = null;
  if (st.regen > 0 && s.hull >= st.maxHull && s.hull > 0) s.armour = Math.min(st.maxArmour, s.armour + st.regen * dt);

  for (const b of bullets) { b.x = wrap(b.x + b.vx * dt); b.y = wrap(b.y + b.vy * dt); b.ttl--; }
  for (let i = bullets.length - 1; i >= 0; i--) if (bullets[i].ttl <= 0) bullets.splice(i, 1);

  if (c.fire && s.cooldown <= 0 && s.ammo >= 1 && bullets.length < MAX_BULLETS && s.hull > 0) {
    s.ammo--;
    s.cooldown = Math.round(SHIP.fireDelay * TICKS_PER_SECOND);
    const nose = SHIP.radius * 1.6;
    const b: Bullet = {
      x: wrap(s.x + ax * nose), y: wrap(s.y + ay * nose),
      vx: s.vx + ax * SHIP.bulletSpeed, vy: s.vy + ay * SHIP.bulletSpeed,
      ttl: Math.round(SHIP.bulletLife * TICKS_PER_SECOND), id: slot, uid,
    };
    bullets.push(b);
    return b;
  }
  return null;
}

/** Applies what the GPU reported since the last frame: particles eaten, bites taken, hazards shot. */
export function applyContacts(s: Ship, d: { bites: number; food: number; ammo: number; kills: number }): void {
  const st = shipStats(s);
  s.food = Math.max(0, s.food + d.food);
  s.kills = Math.max(0, s.kills + d.kills);
  s.ammo = clamp(s.ammo + d.ammo * SHIP.ammoPerDot, 0, st.maxAmmo);
  if (s.shield <= 0) {
    let dmg = d.bites * SHIP.bite;
    const absorbed = Math.min(s.armour, dmg);
    s.armour -= absorbed; dmg -= absorbed;
    s.hull -= dmg;
  }
  // Food heals first; whatever healing isn't needed builds the shield.
  const heal = d.food * SHIP.repair;
  const used = Math.min(heal, Math.max(0, st.maxHull - s.hull));
  s.hull = clamp(s.hull + used, 0, st.maxHull);
  if (heal > used) s.armour = Math.min(st.maxArmour, s.armour + ((heal - used) / SHIP.repair) * SHIP.armourPerFood);
}

// ------------------------------------------------------------------- seeds

/** Map seeds are shown as short codes so they are easy to read out and type. */
export function seedFromQuery(q: URLSearchParams): number | null {
  const v = q.get('seed');
  if (v === null || v === '') return null;
  const x = Number(v);
  return Number.isFinite(x) ? Math.abs(Math.round(x)) % 1_000_000_000 : null;
}
