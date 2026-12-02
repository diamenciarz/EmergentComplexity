import { rng } from '../../lib/rng';

/**
 * Life-like (outer-totalistic) cellular automata on a square grid that wraps
 * around. A rule lists the neighbour counts at which a dead cell is born (B)
 * and a live cell survives (S). "Generations" rules add C states: a live cell
 * that does not survive starts dying and passes through C − 2 fading states
 * before it is dead; only live cells count as neighbours.
 */
export type Nbhd = 'moore' | 'vn';

export interface LifeRule {
  /** Bit c set: a dead cell with c live neighbours is born. */
  birth: number;
  /** Bit c set: a live cell with c live neighbours stays alive. */
  survive: number;
  nbhd: Nbhd;
  /** Number of states, 2 for ordinary rules. */
  states: number;
}

export const NBHD_SIZE: Record<Nbhd, number> = { moore: 8, vn: 4 };

const digits = (mask: number, max: number) => {
  let s = '';
  for (let c = 0; c <= max; c++) if (mask & (1 << c)) s += c;
  return s;
};

/** B3/S23, with "V" for the von Neumann neighbourhood and /C for Generations. */
export function formatRule(r: LifeRule): string {
  const m = NBHD_SIZE[r.nbhd];
  return `B${digits(r.birth, m)}/S${digits(r.survive, m)}${r.states > 2 ? `/C${r.states}` : ''}${r.nbhd === 'vn' ? 'V' : ''}`;
}

/**
 * Reads B3/S23, b3s23, S23/B3, 23/3 (survival first, the old notation),
 * B2/S/C3 or 345/2/4 (Generations), with an optional trailing V.
 */
export function parseRule(text: string): LifeRule {
  let s = text.trim().toUpperCase().replace(/\s+/g, '');
  let nbhd: Nbhd = 'moore';
  if (s.endsWith('V')) { nbhd = 'vn'; s = s.slice(0, -1); }
  const max = NBHD_SIZE[nbhd];
  const mask = (d: string) => {
    let m = 0;
    for (const ch of d) {
      const c = Number(ch);
      if (!/[0-9]/.test(ch) || c > max) throw new Error(`Neighbour count ${ch} is not possible with ${max} neighbours`);
      m |= 1 << c;
    }
    return m;
  };
  let birth: number | null = null, survive: number | null = null, states = 2;
  const parts = s.split('/');
  if (/^[0-9]*\/[0-9]*(\/[0-9]+)?$/.test(s)) {
    // S/B or S/B/C
    survive = mask(parts[0]);
    birth = mask(parts[1]);
    if (parts[2]) states = Number(parts[2]);
  } else {
    for (const p of parts.length === 1 ? s.match(/[BSCG][0-9]*/g) ?? [] : parts) {
      if (!p) continue;
      const key = p[0], rest = p.slice(1);
      if (key === 'B') birth = mask(rest);
      else if (key === 'S') survive = mask(rest);
      else if (key === 'C' || key === 'G') states = Number(rest);
      else if (/^[0-9]+$/.test(p) && birth !== null && survive !== null) states = Number(p);
      else throw new Error(`Can’t read “${p}”. Write rules like B3/S23`);
    }
  }
  if (birth === null || survive === null) throw new Error('A rule needs both B (birth) and S (survival) parts, like B3/S23');
  if (!Number.isInteger(states) || states < 2 || states > 64) throw new Error('The number of states must be between 2 and 64');
  return { birth, survive, nbhd, states };
}

/** Rule number: birth bits low, survival bits high (2^18 Moore rules, 2^10 von Neumann). */
export function ruleNumber(r: LifeRule): number {
  return r.birth + r.survive * (1 << (NBHD_SIZE[r.nbhd] + 1));
}

export function ruleFromNumber(n: number, nbhd: Nbhd = 'moore', states = 2): LifeRule {
  const b = NBHD_SIZE[nbhd] + 1;
  return { birth: n & ((1 << b) - 1), survive: (n >>> b) & ((1 << b) - 1), nbhd, states };
}

export function spaceSize(nbhd: Nbhd): number {
  return 2 ** (2 * (NBHD_SIZE[nbhd] + 1));
}

// ------------------------------------------------------------------ the grid

/**
 * Each cell is packed into a 32-bit word: bits 0–7 hold the state (0 dead,
 * 1 alive, 2… dying), bits 8–15 a "heat" that is 255 while a cell is alive
 * and fades after it dies (for trails), bits 16–31 the age of a live cell.
 * The GPU uses exactly the same layout.
 */
export const HEAT_DECAY = 10;

export function stepGrid(src: Uint32Array, dst: Uint32Array, n: number, r: LifeRule): number {
  const vn = r.nbhd === 'vn';
  let changed = 0;
  for (let y = 0; y < n; y++) {
    const ym = ((y + n - 1) % n) * n, y0 = y * n, yp = ((y + 1) % n) * n;
    for (let x = 0; x < n; x++) {
      const xm = (x + n - 1) % n, xp = (x + 1) % n;
      let c = ((src[y0 + xm] & 255) === 1 ? 1 : 0) + ((src[y0 + xp] & 255) === 1 ? 1 : 0) + ((src[ym + x] & 255) === 1 ? 1 : 0) + ((src[yp + x] & 255) === 1 ? 1 : 0);
      if (!vn) c += ((src[ym + xm] & 255) === 1 ? 1 : 0) + ((src[ym + xp] & 255) === 1 ? 1 : 0) + ((src[yp + xm] & 255) === 1 ? 1 : 0) + ((src[yp + xp] & 255) === 1 ? 1 : 0);
      const v = src[y0 + x];
      dst[y0 + x] = nextCell(v, c, r);
      if ((dst[y0 + x] & 255) !== (v & 255)) changed++;
    }
  }
  return changed;
}

export function nextCell(v: number, c: number, r: LifeRule): number {
  const s = v & 255;
  const heat = (v >>> 8) & 255;
  const age = v >>> 16;
  if (s === 1) {
    if (r.survive & (1 << c)) return (Math.min(age + 1, 65535) << 16 | 255 << 8 | 1) >>> 0;
    return r.states > 2 ? (255 << 8 | 2) : (255 - HEAT_DECAY) << 8;
  }
  if (s === 0) {
    if (r.birth & (1 << c)) return 255 << 8 | 1;
    return Math.max(0, heat - HEAT_DECAY) << 8;
  }
  // dying
  const ns = s + 1 >= r.states ? 0 : s + 1;
  return Math.max(0, heat - HEAT_DECAY) << 8 | ns;
}

export class LifeSim {
  a: Uint32Array;
  private b: Uint32Array;
  steps = 0;
  lastChanged = 0;
  constructor(public n: number, public rule: LifeRule) {
    this.a = new Uint32Array(n * n);
    this.b = new Uint32Array(n * n);
  }
  step(): void {
    this.lastChanged = stepGrid(this.a, this.b, this.n, this.rule);
    [this.a, this.b] = [this.b, this.a];
    this.steps++;
  }
  population(): number { return population(this.a); }
}

export function population(a: Uint32Array): number {
  let p = 0;
  for (let i = 0; i < a.length; i++) if ((a[i] & 255) === 1) p++;
  return p;
}

export const ALIVE = 255 << 8 | 1;

// -------------------------------------------------------------- patterns

/** Reads run-length encoded patterns (the format used by Golly and LifeWiki). Returns live-cell coordinates. */
export function parseRLE(rle: string): { w: number; h: number; cells: [number, number][] } {
  const body = rle.split('\n').filter((l) => !l.startsWith('#') && !/^\s*x\s*=/.test(l)).join('');
  const cells: [number, number][] = [];
  let x = 0, y = 0, num = '', w = 0;
  for (const ch of body) {
    if (/[0-9]/.test(ch)) { num += ch; continue; }
    const k = num ? Number(num) : 1;
    num = '';
    if (ch === 'b' || ch === '.') x += k;
    else if (ch === 'o' || ch === 'A' || /[A-Z]/.test(ch)) { for (let i = 0; i < k; i++) cells.push([x + i, y]); x += k; }
    else if (ch === '$') { y += k; x = 0; }
    else if (ch === '!') break;
    w = Math.max(w, x);
  }
  return { w, h: y + 1, cells };
}

export interface Pattern { id: string; name: string; rle: string; note: string }

export const PATTERNS: Pattern[] = [
  { id: 'glider', name: 'Glider', rle: 'bob$2bo$3o!', note: 'The smallest spaceship in Life: it moves one cell diagonally every 4 steps.' },
  { id: 'lwss', name: 'Lightweight spaceship', rle: 'bo2bo$o4b$o3bo$4o!', note: 'Moves horizontally at half the speed of light (c/2).' },
  { id: 'rpent', name: 'R-pentomino', rle: 'b2o$2o$bo!', note: 'Five cells that take 1,103 steps to settle in Life, throwing off six gliders.' },
  { id: 'acorn', name: 'Acorn', rle: 'bo5b$3bo3b$2o2b3o!', note: 'Seven cells that grow for 5,206 steps in Life.' },
  { id: 'diehard', name: 'Diehard', rle: '6bob$2o6b$bo3b3o!', note: 'Disappears completely after 130 steps in Life.' },
  { id: 'pulsar', name: 'Pulsar', rle: '2b3o3b3o2b2$o4bobo4bo$o4bobo4bo$o4bobo4bo$2b3o3b3o2b2$2b3o3b3o2b$o4bobo4bo$o4bobo4bo$o4bobo4bo2$2b3o3b3o!', note: 'A period-3 oscillator.' },
  { id: 'gun', name: 'Gosper glider gun', rle: '24bo11b$22bobo11b$12b2o6b2o12b2o$11bo3bo4b2o12b2o$2o8bo5bo3b2o14b$2o8bo3bob2o4bobo11b$10bo5bo7bo11b$11bo3bo20b$12b2o!', note: 'Bill Gosper’s 1970 gun fires a new glider every 30 steps: the first pattern known to grow forever.' },
  { id: 'replicator', name: 'HighLife replicator', rle: '2b3o$bo2bo$o3bo$o2bo$3o!', note: 'Under HighLife (B36/S23) this makes copies of itself every 12 steps.' },
];

export type InitKind = 'soup' | 'pattern' | 'empty';

export interface InitSpec {
  init: InitKind;
  /** Fraction of cells alive in the soup. */
  density: number;
  /** Side of the soup square as a fraction of the grid (1 = everywhere). */
  area: number;
  seed: number;
  pattern: string;
}

export function fillInit(a: Uint32Array, n: number, s: InitSpec): void {
  a.fill(0);
  if (s.init === 'soup') {
    const r = rng(s.seed);
    const side = Math.max(1, Math.round(n * Math.min(1, s.area)));
    const o = Math.floor((n - side) / 2);
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) if (r() < s.density) a[(o + y) * n + o + x] = ALIVE;
  } else if (s.init === 'pattern') {
    const p = PATTERNS.find((q) => q.id === s.pattern) ?? PATTERNS[0];
    stampPattern(a, n, parseRLE(p.rle), n / 2, n / 2);
  }
}

export function stampPattern(a: Uint32Array, n: number, p: { w: number; h: number; cells: [number, number][] }, cx: number, cy: number): void {
  const ox = Math.round(cx - p.w / 2), oy = Math.round(cy - p.h / 2);
  for (const [x, y] of p.cells) a[(((oy + y) % n) + n) % n * n + (((ox + x) % n) + n) % n] = ALIVE;
}

// ------------------------------------------------------------- behaviour

export type LifeBehaviour = 'dies' | 'still' | 'periodic' | 'sparse' | 'chaotic' | 'dense';

export const LIFE_LABEL: Record<LifeBehaviour, string> = {
  dies: 'dies out',
  still: 'freezes',
  periodic: 'repeats',
  sparse: 'sparse activity',
  chaotic: 'chaotic',
  dense: 'fills up',
};

/** Per-cell hash, combined by XOR so the GPU can build it in any order. */
export function cellHash(i: number, s: number): number {
  let h = Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(s, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return (h ^ (h >>> 15)) >>> 0;
}

export function hash(a: Uint32Array): number {
  let h = 0;
  for (let i = 0; i < a.length; i++) { const s = a[i] & 255; if (s) h ^= cellHash(i, s); }
  return h >>> 0;
}

/**
 * Runs a random soup and names what happens: whether it dies, stops changing,
 * falls into a short cycle, or stays active (sparse, chaotic or dense).
 * Returns the simulation too, so callers can draw its final state.
 */
export const SCAN = { n: 60, steps: 300, window: 20, probe: 64, seed: 1, density: 0.35 };

export function classifyRule(r: LifeRule, seed = SCAN.seed): { kind: LifeBehaviour; sim: LifeSim } {
  // 60, not a power of two: additive rules such as B1357/S1357 die out on a 2^k torus.
  const { n, steps, window, density } = SCAN;
  const sim = new LifeSim(n, r);
  fillInit(sim.a, n, { init: 'soup', density, area: 1, seed, pattern: '' });
  let changed = 0;
  for (let t = 0; t < steps; t++) {
    sim.step();
    if (t >= steps - window) changed += sim.lastChanged;
  }
  return { kind: classifyState(sim, changed, window), sim };
}

/**
 * Names the behaviour of a running simulation from its current state;
 * `changed` cells changed over the last `window` steps. Integer comparisons,
 * so the GPU scan (scan.ts) gets exactly the same answers.
 */
export function classifyState(sim: LifeSim, changed: number, window: number): LifeBehaviour {
  const N = sim.n * sim.n;
  const pop = sim.population();
  if (sim.lastChanged === 0) return pop === 0 && !sim.a.some((v) => (v & 255) > 1) ? 'dies' : 'still';
  // A cycle: the state comes back within 64 steps (checked on a copy).
  const probe = new LifeSim(sim.n, sim.rule);
  probe.a.set(sim.a);
  const h0 = hash(probe.a);
  for (let t = 0; t < SCAN.probe; t++) {
    probe.step();
    if (hash(probe.a) === h0) return 'periodic';
  }
  if (pop * 5 > N * 3) return 'dense'; // over 60% alive
  if (pop * 25 < N * 3 || changed * 100 < 3 * N * window) return 'sparse'; // under 12% alive, or under 3% changing per step
  return 'chaotic';
}

// ------------------------------------------------------------- named rules

export interface NamedRule { rule: string; name: string; note: string }

export const NAMED_RULES: NamedRule[] = [
  { rule: 'B3/S23', name: 'Game of Life', note: 'John Conway’s 1970 rule. Soups settle into still lifes, blinkers and gliders after a long, chaotic transient.' },
  { rule: 'B36/S23', name: 'HighLife', note: 'Life plus birth on 6. Very similar, but has a small replicator.' },
  { rule: 'B3678/S34678', name: 'Day & Night', note: 'Symmetric under swapping live and dead cells: dark islands in light seas behave exactly like light islands in dark seas.' },
  { rule: 'B2/S', name: 'Seeds', note: 'Every live cell dies at once; birth on exactly 2. Explosive.' },
  { rule: 'B3/S012345678', name: 'Life without death', note: 'Cells never die, so patterns only grow, often in ladder-like streaks.' },
  { rule: 'B3/S12345', name: 'Maze', note: 'Grows into a maze of corridors.' },
  { rule: 'B3/S1234', name: 'Mazectric', note: 'Like Maze, with longer straight corridors.' },
  { rule: 'B1357/S1357', name: 'Replicator', note: 'Every pattern makes copies of itself: the rule is additive (XOR of neighbours), so the result is nested.' },
  { rule: 'B36/S125', name: '2×2', note: 'Patterns made of 2×2 blocks stay made of blocks.' },
  { rule: 'B34/S34', name: '34 Life', note: 'Many small oscillators and spaceships.' },
  { rule: 'B35678/S5678', name: 'Diamoeba', note: 'Grows big diamond-shaped blobs whose edges wobble.' },
  { rule: 'B368/S245', name: 'Morley (Move)', note: 'Rich in spaceships; soups produce many moving objects.' },
  { rule: 'B4678/S35678', name: 'Anneal', note: 'Majority vote with a twist: boundaries between regions shrink, like a cooling metal.' },
  { rule: 'B3/S45678', name: 'Coral', note: 'Slowly grows coral-like branches.' },
  { rule: 'B1/S1', name: 'Gnarl', note: 'From one cell, an intricate growing pattern.' },
  { rule: 'B345/S5', name: 'Long life', note: 'Has oscillators with very long periods.' },
  { rule: 'B357/S1358', name: 'Amoeba', note: 'Chaotic blobs with fairly stable borders.' },
  { rule: 'B345/S4567', name: 'Assimilation', note: 'Diamond-shaped growths that absorb what they touch.' },
  { rule: 'B378/S235678', name: 'Coagulations', note: 'Chaotic expanding blobs that thicken.' },
  { rule: 'B45678/S2345', name: 'Walled cities', note: 'Areas fill in and are walled off from each other.' },
  { rule: 'B3678/S235678', name: 'Stains', note: 'Patterns grow into stable stains.' },
  { rule: 'B3/S023', name: 'DotLife', note: 'Life where single cells survive.' },
  { rule: 'B234/S', name: 'Serviettes', note: 'Grows symmetric, lace-like patterns from small seeds.' },
  { rule: 'B2/S/C3', name: 'Brian’s Brain', note: 'A Generations rule: live cells always start dying (one dying state). Full of fast spaceships.' },
  { rule: 'B2/S345/C4', name: 'Star Wars', note: 'Generations rule with two dying states: battles of moving and stationary structures.' },
  { rule: 'B3/S23/C8', name: 'Life with trails', note: 'Life’s births and survivals, but dying takes 6 extra steps during which cells don’t count.' },
  { rule: 'B1/SV', name: 'Von Neumann seeds', note: 'Von Neumann neighbourhood: every cell with exactly one live neighbour among its four is born; all die. Nested diamonds.' },
  { rule: 'B1/S1V', name: 'Von Neumann B1/S1', note: 'Four neighbours only: a growing nested pattern.' },
];
