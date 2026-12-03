import { addBookmark, thumbnail } from '../../bookmarks/store';
import { h, toast } from '../../ui/dom';
import { replaceQuery } from '../../router';
import { randomSeed, rng } from '../../lib/rng';
import { getDevice } from '../../gpu/device';
import { isDesktop } from '../../desktop/updater';
import { setScreenFullscreen } from '../../ui/focus';
import { css, DT, initParticles, PALETTE } from '../particles/model';
import { MOLD, moldCentre, seedAgents, seedSpot, slimeDrift, slimeKeep, SlimePatch, slideSlime, solidNear, SLIME, SLIME_CELLS } from './slime';
import { LIFE, MAX_FLYERS as FLYER_SLOTS, Blast, CellEffects, CHAIN_RING, Counters, EDGE, MAX_BLASTS, EDGE_BASE, GameGpu, GpuBullet, MAX_FLYERS, MAX_SPAWNS, packExtra, PUSH_SCALE, SpawnRequest } from './gpu';
import { GENE_LABELS, TRAITS } from './dna';
import { closeBlooms, collectNectar, damagePlants, edgeEnds, feedPlants, hitEdge, isDead, makeFlyers, makePlants, Plant, PLANT, plantBounds, pollinate, pushPlant, relax, releaseOrphans, sweepEdges } from './plants';
import {
  AMMO, applyContacts, Bullet, ControlMode, Controls, danger, FOOD, forcesAt, HAZARD, makeWorld, MAX_BULLETS, newShip, nextChange,
  seasonName, seedFromQuery, startTick, K_ALL, WOOD, FLYER, Ship, SHIP, stepShip, TICKS_PER_SECOND, WorldSpec,
  BRANCHES, canEvolve, evolve, EVOLUTION, hasTrait, shipStats, useAbility,
} from './world';

const BG: [number, number, number] = [0.025, 0.03, 0.045];
/** Ticks the world runs before the player can launch, so the first organisms have formed. */
const WARMUP = 300;
const FORECAST_SECONDS = 180;

type Phase = 'loading' | 'ready' | 'playing' | 'paused' | 'evolve' | 'over';

const MODE_KEY = 'swarm-pilot.controls';
function loadMode(): ControlMode {
  try { return localStorage.getItem(MODE_KEY) === 'swim' ? 'swim' : 'steer'; } catch { return 'steer'; }
}
function saveMode(m: ControlMode): void {
  try { localStorage.setItem(MODE_KEY, m); } catch { /* ignore */ }
}

const bestKey = (seed: number) => `swarm-pilot.best.${seed}`;
function loadBest(seed: number): number {
  try { return Number(localStorage.getItem(bestKey(seed))) || 0; } catch { return 0; }
}
function saveBest(seed: number, v: number): void {
  try { localStorage.setItem(bestKey(seed), String(v)); } catch { /* ignore */ }
}

const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
const rgba = (i: number, a: number) => `rgba(${PALETTE[i].join(',')},${a})`;

export function mountGame(root: HTMLElement, q: URLSearchParams): () => void {
  let disposed = false;
  let seed = seedFromQuery(q) ?? randomSeed();
  let world: WorldSpec = makeWorld(seed);
  let ship: Ship = newShip(world);
  let bullets: Bullet[] = [];
  let tick = 0;
  let playTicks = 0;
  let phase: Phase = 'loading';
  let gpu: GameGpu | null = null;
  let last: Counters | null = null;
  let nextUid = 1;
  let zoom = 3.2;
  let raf = 0;
  let acc = 0;
  let prevT = 0;
  let generation = 0;
  let flash = 0;
  const keys = new Set<string>();
  const forces = { matrix: new Array(K_ALL * K_ALL).fill(0), ship: new Array(world.k).fill(0) };
  let plants: Plant[] = [];
  let growth = 0;
  // Pollination: totals for the debug view, and per-slot contact totals at the moment a seed took over a dead plant's slots.
  let pollinations = 0, seeds = 0, pickups = 0, stolen = 0;
  const touchBase = new Uint32Array(PLANT.maxPlants * PLANT.cap);
  let broken = 0;
  // Freed plant vertices on their way to becoming particles: one request per GPU slot, the rest wait.
  let spawnSlots: (SpawnRequest | null)[] = [];
  let spawnQueue: SpawnRequest[] = [];
  let nextSpawn = 1;
  let released = 0;
  let capped = 0, capRate = 0;
  let topSpeed: number = SHIP.dotTopSpeed;
  // Bullet blasts: active ones go to the GPU for a few frames; booms are their rings on screen.
  let blasts: (Blast & { frames: number })[] = [];
  let booms: { x: number; y: number; r: number; t: number; poison?: boolean }[] = [];
  let thornKills = 0, lastScratch = 0;
  // Hungry flocks: eggs laid on plants hatch into free flyer slots (slots whose flyer starved or was eaten).
  let eggs: { x: number; y: number; at: number }[] = [];
  let hatched = 0, laid = 0, died = 0, flyersAlive = 0;
  const reserved = new Set<number>();
  let energy: Uint32Array | null = null;
  let bought = { i: -1, t: 0 };
  let impacts = 0;
  let bounds: { x: number; y: number; r: number }[] = [];
  // The slime hunter: its size in agents (grows when it eats, shrinks when shot and in calm weather), when it
  // died out, the trail patch around the cell for collisions, and totals for the debug view.
  let slimeMass = 0, slimeDeadAt = -1, slimePatch: SlimePatch | null = null;
  let slimeKills = 0, slimeFlyers = 0, slimeDots = 0, slimeSeeds = 0, lastSlimeBite = 0;
  const bulletPrev = new Map<number, [number, number]>();
  // The mold: the fraction of the map its strands cover, when it died out, and how many patches were stamped.
  let moldCover = 0, moldDeadAt = -1, moldSeeds = 0;

  // ------------------------------------------------------------------ DOM
  const canvas = h('canvas', { class: 'sp-canvas', 'data-no-expand': true });
  const hud = h('canvas', { class: 'sp-hud', 'data-no-expand': true });
  const overlay = h('div', { class: 'sp-overlay' });
  const debugBox = h('pre', { class: 'sp-debug', hidden: true });
  const stage = h('div', { class: 'sp-stage', tabIndex: 0 }, canvas, hud, debugBox, overlay);
  const seedIn = h('input', { type: 'text', class: 'sp-seed', value: String(seed), title: 'Map seed: the same seed always gives the same map and the same seasons', inputMode: 'numeric' });
  seedIn.addEventListener('change', () => { const s = seedFromQuery(new URLSearchParams({ seed: seedIn.value })); if (s !== null) loadMap(s); else seedIn.value = String(seed); });
  let mode: ControlMode = loadMode();
  const modeBtn = h('button', { class: 'btn', title: 'Switch controls (M): steer turns and pushes forward; swim moves straight in the direction of the keys' }, '');
  const showMode = () => { modeBtn.textContent = mode === 'swim' ? '🕹 Controls: swim' : '🕹 Controls: steer'; };
  const toggleMode = () => { mode = mode === 'swim' ? 'steer' : 'swim'; saveMode(mode); showMode(); if (phase !== 'playing') showOverlay(); };
  modeBtn.addEventListener('click', () => { toggleMode(); modeBtn.blur(); });
  showMode();
  const focusBtn = h('button', { class: 'btn', title: 'Fill the screen (F)', onclick: () => toggleFocus() }, '⛶ Focus');
  const bar = h('div', { class: 'sp-bar' },
    h('h2', {}, 'Swarm Pilot'),
    h('label', { class: 'sp-seed-label' }, 'Map ', seedIn),
    h('button', { class: 'btn', title: 'A new random map (N)', onclick: () => loadMap(randomSeed()) }, '🎲 New map'),
    h('button', { class: 'btn', title: 'Start this map again (R)', onclick: () => loadMap(seed) }, '↺ Restart'),
    h('button', { class: 'btn', title: 'Save this map to Bookmarks', onclick: () => bookmark() }, '★ Bookmark'),
    modeBtn,
    h('span', { class: 'sp-spacer' }),
    h('a', { class: 'btn ghost', href: '#/learn/swarm-pilot' }, 'How it works'),
    focusBtn);
  const page = h('div', { class: 'sp-page' }, bar, stage);
  root.append(page);

  // ------------------------------------------------------------ overlays
  const legend = () => h('div', { class: 'sp-legend' },
    h('div', {}, h('i', { style: { background: css(HAZARD) } }), h('b', {}, 'Red'), ' bites. Each touch tears your membrane.'),
    h('div', {}, h('i', { style: { background: css(FOOD) } }), h('b', {}, 'Green'), ' is food: score, and it heals the membrane. At full health it builds a shield.'),
    h('div', {}, h('i', { style: { background: css(AMMO) } }), h('b', {}, 'Yellow'), ' is ammo. Fire it back out with Space.'),
    h('div', {}, h('i', { style: { background: css(3) } }), h('i', { style: { background: css(4) } }), h('b', {}, 'Blue, purple'), ' are wildlife, harmless.'),
    h('div', {}, h('i', { style: { background: css(WOOD) } }), h('b', {}, 'Cyan'), ' plants grow where they are fed. Their branches are walls: hide inside from red, but red wears them down, and your shots break them.'),
    h('div', {}, h('i', { style: { background: css(FLYER) } }), h('b', {}, 'Pink'), ' flyers flock and herd the swarms. Harmless.'),
    h('div', {}, h('i', { style: { background: 'rgb(255,237,178)' } }), h('b', {}, 'Cream'), ' slime veins hunt you and the flyers. They are walls that burn to touch; shoot them to break free. The slime absorbs blue dots and grows in storms.'),
    h('div', {}, h('i', { style: { background: 'rgb(107,140,66)' } }), h('b', {}, 'Moss'), ' mold strands creep across the map in calm weather. They are walls (harmless to touch) that red wears down and shots break.'));
  const keysHelp = () => h('p', { class: 'sp-keys' },
    ...(mode === 'swim'
      ? [h('kbd', {}, 'W'), h('kbd', {}, 'A'), h('kbd', {}, 'S'), h('kbd', {}, 'D'), ' or arrows to swim in that direction, ']
      : [h('kbd', {}, 'W'), h('kbd', {}, 'A'), h('kbd', {}, 'D'), ' or arrows to steer, ', h('kbd', {}, 'S'), ' to back off, ', h('kbd', {}, 'Q'), h('kbd', {}, 'E'), ' to slide sideways, ']),
    h('kbd', {}, 'M'), ' switch controls, ', h('kbd', {}, 'Space'), ' to shoot, ', h('kbd', {}, 'T'), ' evolve, ', h('kbd', {}, 'B'), h('kbd', {}, 'C'), ' abilities once evolved, ', h('kbd', {}, 'P'), ' pause, ', h('kbd', {}, 'R'), ' restart, ', h('kbd', {}, 'N'), ' new map, mouse wheel to zoom, ', h('kbd', {}, '`'), ' developer stats.');

  const showOverlay = () => {
    overlay.hidden = phase === 'playing';
    if (phase === 'playing') return;
    if (phase === 'loading') { overlay.replaceChildren(h('div', { class: 'sp-card' }, h('h3', {}, `Map ${seed}`), h('p', {}, 'Letting the first organisms form…'))); return; }
    if (phase === 'ready') {
      const d = danger(world, tick);
      overlay.replaceChildren(h('div', { class: 'sp-card' },
        h('h3', {}, `Map ${seed}`),
        h('h1', {}, 'Swarm Pilot'),
        h('p', {}, 'Every creature here is a swarm of Particle Life dots. Nothing is scripted: the hunting, fleeing and clumping all come from one attraction matrix, and the weather slowly changes it. You are a small cell. Eat green, dodge red, and wait out the storms.'),
        legend(),
        h('p', {}, `Season at launch: ${seasonName(d)}.`),
        keysHelp(),
        h('button', { class: 'btn primary', onclick: () => launch() }, 'Launch (Enter)')));
      return;
    }
    if (phase === 'evolve') {
      const node = (id: string) => {
        const m = EVOLUTION.find((x) => x.id === id)!;
        const owned = hasTrait(ship, id);
        const open = canEvolve(ship, id);
        const locked = !owned && !!m.requires && !hasTrait(ship, m.requires);
        return h('button', {
          class: `sp-evo-node${owned ? ' owned' : open ? ' open' : locked ? ' locked' : ''}`,
          disabled: !open,
          title: m.what,
          onclick: () => { if (evolve(ship, id)) { bought = { i: EVOLUTION.indexOf(m), t: performance.now() }; showOverlay(); } },
        }, h('b', {}, m.name), h('span', {}, m.what), h('em', {}, owned ? 'evolved' : `${m.cost} nectar`));
      };
      overlay.replaceChildren(h('div', { class: 'sp-card sp-evo-card' },
        h('h1', {}, 'Evolve'),
        h('p', {}, `You have ${ship.nectar} nectar. Pollinated plants grow golden berries: touch them to collect nectar. Each branch is a direction your cell can mutate in; a mutation needs the one above it.`),
        h('div', { class: 'sp-evo' }, ...BRANCHES.map((b) => h('div', { class: 'sp-evo-branch' }, h('h4', {}, b), ...EVOLUTION.filter((m) => m.branch === b).map((m) => node(m.id))))),
        h('button', { class: 'btn primary', onclick: () => setPhase('playing') }, 'Back to the game (T)')));
      return;
    }
    if (phase === 'paused') {
      overlay.replaceChildren(h('div', { class: 'sp-card' }, h('h1', {}, 'Paused'), legend(), keysHelp(), h('button', { class: 'btn primary', onclick: () => setPhase('playing') }, 'Resume (P)')));
      return;
    }
    const best = loadBest(seed);
    overlay.replaceChildren(h('div', { class: 'sp-card' },
      h('h1', {}, 'Your cell burst'),
      h('p', {}, `You collected ${ship.food} food, shot ${ship.kills} hazards and lasted ${mmss(playTicks / TICKS_PER_SECOND)}.`),
      h('p', {}, ship.food >= best && ship.food > 0 ? `New best for map ${seed}!` : `Best on map ${seed}: ${best} food.`),
      h('div', { class: 'row' },
        h('button', { class: 'btn primary', onclick: () => loadMap(seed) }, 'Retry this map (R)'),
        h('button', { class: 'btn', onclick: () => loadMap(randomSeed()) }, 'New map (N)'))));
  };
  const setPhase = (p: Phase) => { phase = p; showOverlay(); if (p === 'playing') stage.focus(); };

  // --------------------------------------------------------------- maps
  async function loadMap(s: number): Promise<void> {
    const gen = ++generation;
    seed = s;
    seedIn.value = String(s);
    replaceQuery('swarm-pilot', new URLSearchParams({ seed: String(s) }));
    world = makeWorld(s);
    ship = newShip(world);
    bullets = [];
    const t0 = startTick(world);
    tick = t0 - WARMUP;
    playTicks = 0;
    last = null;
    nextUid = 1;
    spawnSlots = new Array(MAX_SPAWNS).fill(null);
    blasts = []; booms = [];
    spawnQueue = [];
    nextSpawn = 1;
    released = 0;
    setPhase('loading');
    if (!gpu) return;
    gpu.load(initParticles(world.n, world.k, s), world);
    plants = makePlants(s, world.r);
    growth = 0;
    pollinations = 0; seeds = 0; pickups = 0; stolen = 0;
    touchBase.fill(0);
    broken = 0;
    gpu.useStatics();
    for (const p of plants) uploadPlant(p, true);
    const fl = makeFlyers(s, MAX_FLYERS);
    const er = rng((s ^ 0xe6e7) >>> 0);
    gpu.setFlyers(fl.xs, fl.ys, fl.vxs, fl.vys, fl.xs.map(() => Math.round(LIFE.start[0] + er() * (LIFE.start[1] - LIFE.start[0]))));
    eggs = []; hatched = 0; laid = 0; flyersAlive = fl.xs.length; reserved.clear();
    slimeKills = 0; slimeFlyers = 0; slimeDots = 0; slimeSeeds = 0; slimePatch = null;
    seedSlime(rng((s ^ 0x511e) >>> 0));
    moldCover = 0; moldDeadAt = -1; moldSeeds = 0;
    const mr = rng((s ^ 0x3017) >>> 0);
    for (let i = 0; i < MOLD.seeds; i++) stampMold(mr);
    // Run the warm-up in chunks so the page stays responsive on slow adapters.
    while (tick < t0) {
      const n = Math.min(30, t0 - tick);
      upload(false);
      gpu.step(n);
      tick += n;
      await gpu.readCounters();
      if (disposed || gen !== generation) return;
    }
    // The baseline must be a read of this world; retry while an older read is still in flight.
    last = null;
    // A null read means another read is still in flight: wait a moment so it can finish (spinning on
    // already-resolved promises would never give the browser a chance to complete it, and the page froze).
    while (!last || last.epoch !== gpu.counterEpoch) {
      last = await gpu.readCounters();
      if (disposed || gen !== generation) return;
      if (!last || last.epoch !== gpu.counterEpoch) await new Promise((r) => setTimeout(r, 16));
      if (disposed || gen !== generation) return;
    }
    ship = newShip(world);
    bullets = [];
    setPhase('ready');
  }

  /** A new slime, somewhere well away from the cell. */
  const seedSlime = (rand: () => number) => {
    if (!gpu) return;
    const [x, y] = seedSpot(ship.x, ship.y, Math.max(0.3, exclusion()), rand);
    gpu.seedSlime(seedAgents(x, y, SLIME.startAgents, rand));
    slimeMass = SLIME.startAgents;
    slimeDeadAt = -1;
    slimeSeeds++;
  };

  /** A patch of living mold, stamped somewhere out of sight. */
  const stampMold = (rand: () => number) => {
    if (!gpu) return;
    const [x, y] = seedSpot(ship.x, ship.y, Math.max(0.25, exclusion()), rand);
    gpu.stampMold(x, y, Math.floor(rand() * 4));
    moldSeeds++;
  };

  /** The slime grows from what it eats, loses the agents shots kill, and drifts with the weather; when it gets too small it dies, and later seeds again. */
  const tendSlime = (c: Counters, prev: Counters) => {
    const ate = Math.max(0, c.slimeFlyers - prev.slimeFlyers), dots = Math.max(0, c.slimeDots - prev.slimeDots), killed = Math.max(0, c.slimeKills - prev.slimeKills);
    slimeFlyers += ate; slimeDots += dots; slimeKills += killed;
    const secs = Math.max(0, c.tick - prev.tick) / TICKS_PER_SECOND;
    slimePatch = { ox: c.slimeOrigin[0], oy: c.slimeOrigin[1], values: c.slimePatch, mold: c.moldPatch };
    // Mold: its coverage steers the season's kernel; when it has died out, a new patch is stamped later.
    const mt = c.moldTicks - prev.moldTicks;
    if (mt > 0) {
      const cells = (c.moldCells - prev.moldCells) / mt;
      moldCover = cells / SLIME_CELLS;
      if (cells === 0 && moldDeadAt < 0) moldDeadAt = tick;
      else if (cells > 0) moldDeadAt = -1;
    }
    if (moldDeadAt >= 0 && tick - moldDeadAt > MOLD.reseed * TICKS_PER_SECOND) { stampMold(rng((seed ^ tick ^ 0x3017) >>> 0)); moldDeadAt = -1; }
    if (slimeDeadAt >= 0) {
      if (tick - slimeDeadAt > SLIME.reseed * TICKS_PER_SECOND) seedSlime(rng((seed ^ tick ^ 0x51) >>> 0));
      return;
    }
    slimeMass += ate * SLIME.perFlyer + dots * SLIME.perDot - killed + slimeDrift(danger(world, tick)) * secs;
    slimeMass = Math.min(SLIME.maxAgents, slimeMass);
    if (slimeMass < SLIME.minAgents) { slimeMass = 0; slimeDeadAt = tick; }
  };

  /** The cell can't pass slime veins; touching one burns. */
  const collideWithSlime = (x0: number, y0: number) => {
    const r = slideSlime(slimePatch, x0, y0, ship.x, ship.y, SHIP.radius);
    ship.x = r.x; ship.y = r.y;
    if (r.hitX) ship.vx = 0;
    if (r.hitY) ship.vy = 0;
    if (phase === 'playing' && ship.shield <= 0 && solidNear(slimePatch, ship.x, ship.y, SHIP.radius * 1.2, true)) {
      const dmg = SLIME.bite / TICKS_PER_SECOND, absorbed = Math.min(ship.armour, dmg);
      ship.armour -= absorbed; ship.hull -= dmg - absorbed;
      if (tick - lastSlimeBite > TICKS_PER_SECOND / 3) { flash = Math.max(flash, 0.3); lastSlimeBite = tick; }
    }
  };

  const launch = () => {
    if (phase !== 'ready') return;
    setPhase('playing');
  };

  const freeSlot = (): number => {
    const used = new Set(bullets.map((b) => b.id));
    for (let i = 0; i < MAX_BULLETS; i++) if (!used.has(i)) return i;
    return -1;
  };

  /** Sends a plant's vertex positions (and, after growth, its colours) to its GPU slots. */
  const uploadPlant = (p: Plant, withInfo: boolean) => {
    if (!gpu) return;
    const base = p.id * PLANT.cap;
    let info: Uint32Array<ArrayBuffer> | null = null;
    if (withInfo) {
      info = new Uint32Array(PLANT.cap).fill(15);
      for (let s = 0; s < p.ids.length; s++) if (!p.freed[s]) info[s] = packExtra(p.colour[s], false, p.feed, base + s, p.species, p.bloom[s], p.dna.thorns, p.dna.glow);
    }
    gpu.setStatics(base, p.xs, p.ys, info);
    // Edges: collision segments (centre and half-vector) in this plant's edge slots.
    const cap = PLANT.edgeCap;
    const seg = new Float32Array(cap * 4), einfo = new Uint32Array(cap).fill(15);
    p.edges.forEach((_, i) => {
      const sl = p.eslot[i], ends = edgeEnds(p, i);
      if (sl < 0 || !ends) return;
      const mx = (ends[0] + ends[2]) / 2, my = (ends[1] + ends[3]) / 2;
      seg.set([mx - Math.floor(mx), my - Math.floor(my), (ends[2] - ends[0]) / 2, (ends[3] - ends[1]) / 2], sl * 4);
      einfo[sl] = packExtra(EDGE, false, 0, EDGE_BASE + p.id * cap + sl, -1, false, p.dna.thorns);
    });
    gpu.setEdges(p.id * cap, seg, einfo);
  };
  /** Plants: feed them with the contact counts, let new growth settle, and keep the GPU copy current. */
  const pdx = new Float64Array(PLANT.cap), pdy = new Float64Array(PLANT.cap);
  const tendPlants = (touch: Uint32Array | null, push: Int32Array | null, prevPush: Int32Array | null, wear: Uint32Array | null, prevWear: Uint32Array | null, pollen: Uint32Array | null = null, prevPollen: Uint32Array | null = null, pollenSrc: Uint32Array | null = null) => {
    const grown = new Set<Plant>();
    const moved = new Set<Plant>();
    const calm = danger(world, tick) < PLANT.calm;
    if (!calm) for (const p of plants) if (closeBlooms(p)) grown.add(p);
    // Flyers delivered pollen: growth bursts, fruit, and sometimes a seed that roots nearby.
    if (pollen && prevPollen) {
      for (const p of [...plants]) {
        for (let s = 0; s < p.ids.length; s++) {
          const k = p.id * PLANT.cap + s;
          if (pollen[k] === prevPollen[k]) continue;
          const dead = plants.find(isDead);
          const seedId = plants.length < PLANT.maxPlants ? plants.length : dead ? dead.id : null;
          const src = pollenSrc ? pollenSrc[k] : 0;
          const mate = src > 0 ? plants[src - 1] ?? null : null;
          const seed = pollinate(p, s, tick, world.r, seedId, mate && !isDead(mate) ? mate : null);
          pollinations++;
          grown.add(p);
          if (seed) {
            seeds++;
            if (touch) for (let q = 0; q < PLANT.cap; q++) touchBase[seed.id * PLANT.cap + q] = touch[seed.id * PLANT.cap + q];
            if (seed.id < plants.length) plants[seed.id] = seed; else plants.push(seed);
            grown.add(seed);
          }
        }
      }
    }
    if (wear && prevWear && (phase === 'playing' || phase === 'over')) {
      const before = plants.map((p) => p.edges.length);
      broken += damagePlants(plants, (p, sl) => { const d = wear[p.id * PLANT.edgeCap + sl] - prevWear[p.id * PLANT.edgeCap + sl]; impacts += d; return d; }, tick);
      plants.forEach((p, i) => { if (p.edges.length !== before[i]) grown.add(p); });
    }
    for (const p of plants) {
      pdx.fill(0); pdy.fill(0);
      if (push && prevPush) {
        for (let s = 0; s < p.ids.length; s++) {
          const k = 2 * (p.id * PLANT.cap + s);
          pdx[s] = ((push[k] - prevPush[k]) | 0) / PUSH_SCALE;
          pdy[s] = ((push[k + 1] - prevPush[k + 1]) | 0) / PUSH_SCALE;
        }
      }
      if (pushPlant(p, pdx, pdy, ship.x, ship.y, phase === 'playing' ? SHIP.radius : 0, DT)) moved.add(p);
    }
    if (touch) {
      const fed = touch.map((v, i) => v - touchBase[i]);
      for (const p of plants) {
        const before = p.growthEvents;
        feedPlants([p], fed, tick, world.r, calm);
        if (p.growthEvents !== before) { grown.add(p); growth += p.growthEvents - before; }
      }
    }
    // Vertices with no edges left leave their plant as free particles.
    for (const p of plants) {
      const free = releaseOrphans(p);
      if (!free.length) continue;
      grown.add(p);
      released += free.length;
      for (const v of free) spawnQueue.push({ ...v, uid: nextSpawn++ });
    }
    for (const p of plants) {
      if (p.heat > 0 || grown.has(p) || moved.has(p)) { relax(p, world.r, 4); uploadPlant(p, grown.has(p)); }
    }
  };

  /** The cell and the bullets can't pass plant edges either; bullets that hit one damage it and are spent. */
  const collideWithPlants = (x0: number, y0: number) => {
    const wd = (d: number) => d - Math.round(d);
    const dx = wd(ship.x - x0), dy = wd(ship.y - y0);
    const pos = { x: x0, y: y0, vx: ship.vx, vy: ship.vy };
    // Hollow plants let the cell slip through; thorny ones scratch it.
    const solid = plants.map((p, i) => (p.dna.hollow ? { x: 0, y: 0, r: -1 } : bounds[i]));
    const sw = sweepEdges(plants, solid, pos, dx, dy, SHIP.radius);
    if (sw.hits.some((h) => h.plant.dna.thorns) && phase === 'playing' && tick - lastScratch > PLANT.thornPause * TICKS_PER_SECOND && ship.shield <= 0) {
      lastScratch = tick;
      const dmg = PLANT.thornScratch, absorbed = Math.min(ship.armour, dmg);
      ship.armour -= absorbed; ship.hull -= dmg - absorbed;
      flash = 0.5;
    }
    if (sw.hits.length) {
      ship.x = (x0 + sw.dx) - Math.floor(x0 + sw.dx); ship.y = (y0 + sw.dy) - Math.floor(y0 + sw.dy);
      ship.vx = pos.vx; ship.vy = pos.vy;
    }
    const dt = 1 / TICKS_PER_SECOND;
    const changed = new Set<Plant>();
    bullets = bullets.filter((b) => {
      const bx = b.x - b.vx * dt, by = b.y - b.vy * dt;
      const bp = { x: bx, y: by, vx: b.vx, vy: b.vy };
      const hit = sweepEdges(plants, bounds, bp, b.vx * dt, b.vy * dt, SHIP.bulletRadius * 0.5).hits[0];
      if (!hit) return true;
      if (hitEdge(hit.plant, hit.edge, PLANT.bulletDamage, tick)) broken++;
      changed.add(hit.plant);
      return false;
    });
    for (const p of changed) uploadPlant(p, false);
  };

  /** Eggs hatch after LIFE.hatch seconds, into a flyer slot that is free (its flyer died). */
  const hatchEggs = () => {
    if (!gpu || !energy) return;
    const due = eggs.filter((e) => tick - e.at >= LIFE.hatch * TICKS_PER_SECOND);
    if (!due.length) return;
    const hr = rng((seed ^ tick) >>> 0);
    for (const e of due) {
      let slot = -1;
      for (let i = 0; i < FLYER_SLOTS; i++) if (energy[i] === 0 && !reserved.has(i)) { slot = i; break; }
      if (slot < 0) break; // no room: the egg waits
      reserved.add(slot);
      const a = hr() * Math.PI * 2;
      gpu.setFlyer(slot, e.x, e.y, Math.cos(a) * 0.05, Math.sin(a) * 0.05, LIFE.newborn);
      eggs.splice(eggs.indexOf(e), 1);
      hatched++;
    }
  };

  const upload = (alive: boolean, ticks = 0) => {
    if (!gpu) return;
    forcesAt(world, tick, forces);
    const gb: GpuBullet[] = bullets.map((b) => {
      const pv = bulletPrev.get(b.uid);
      return { x: b.x, y: b.y, slot: b.id, uid: b.uid, px: pv ? pv[0] : b.x - b.vx * ticks / TICKS_PER_SECOND, py: pv ? pv[1] : b.y - b.vy * ticks / TICKS_PER_SECOND };
    });
    for (let i = 0; i < MAX_SPAWNS; i++) if (!spawnSlots[i] && spawnQueue.length) spawnSlots[i] = spawnQueue.shift()!;
    const st = shipStats(ship);
    const cell: CellEffects = { mouth: SHIP.radius * st.mouth, repulsor: st.repulsor, escort: st.escort, camo: ship.camo > 0, bait: ship.bait, flee: st.pheromone ? -0.4 : 1 };
    const slime = { keep: slimeKeep(danger(world, tick)), agents: Math.round(slimeMass), shipScent: alive && ship.camo <= 0 ? SLIME.shipScent : 0, moldCentre: moldCentre(danger(world, tick), moldCover) };
    gpu.setFrame(world, forces.matrix, forces.ship, ship.x, ship.y, alive, gb, exclusion(), spawnSlots, blasts, topSpeed, cell, slime);
    blasts = blasts.filter((b) => --b.frames > 0);
  };

  /** Respawned particles go further away than the visible area, so nothing pops into view. */
  const exclusion = () => {
    const w = hud.clientWidth || 800, hh = hud.clientHeight || 600;
    const base = Math.min(w, hh) * zoom;
    return Math.min(0.42, (0.5 * Math.hypot(w, hh)) / base + 0.03);
  };

  // ---------------------------------------------------------------- input
  const controls = (): Controls => ({
    thrust: keys.has('w') || keys.has('arrowup'),
    reverse: keys.has('s') || keys.has('arrowdown'),
    left: keys.has('a') || keys.has('arrowleft'),
    right: keys.has('d') || keys.has('arrowright'),
    fire: keys.has(' '),
    strafeLeft: keys.has('q'),
    strafeRight: keys.has('e'),
    mode,
  });
  const typing = (e: KeyboardEvent) => !!(e.target as HTMLElement).closest?.('input,select,textarea,[contenteditable]');
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
    const k = e.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'q', 'e', ' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) { keys.add(k); e.preventDefault(); }
    if (e.repeat) return;
    if (k === 'enter') { if (phase === 'ready') launch(); else if (phase === 'over') void loadMap(seed); }
    else if (k === 'p') { if (phase === 'playing') setPhase('paused'); else if (phase === 'paused') setPhase('playing'); }
    else if (k === 'r') void loadMap(seed);
    else if (k === 'n') void loadMap(randomSeed());
    else if (k === 't') { if (phase === 'playing' || phase === 'paused') setPhase('evolve'); else if (phase === 'evolve') setPhase('playing'); }
    else if (k === 'escape' && phase === 'evolve') setPhase('playing');
    else if (k === 'b') { if (phase === 'playing') useAbility(ship, 'bait'); }
    else if (k === 'c') { if (phase === 'playing') useAbility(ship, 'camo'); }
    else if (k === 'f') toggleFocus();
    else if (k === 'm') toggleMode();
    else if (k === '`' || e.key === 'F3') { e.preventDefault(); toggleDebug(); }
    else if (k === 'escape' && focused) toggleFocus();
  };
  const onKeyUp = (e: KeyboardEvent) => keys.delete(e.key.toLowerCase());
  const onBlur = () => { keys.clear(); if (phase === 'playing') setPhase('paused'); };
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  stage.addEventListener('wheel', (e) => { e.preventDefault(); zoom = Math.max(1.5, Math.min(9, zoom * Math.exp(-e.deltaY * 0.0015))); }, { passive: false });

  let focused = false;
  const toggleFocus = () => {
    focused = !focused;
    page.classList.toggle('focused', focused);
    document.body.classList.toggle('focus-mode', focused);
    focusBtn.textContent = focused ? '✕ Leave focus' : '⛶ Focus';
    if (isDesktop()) void setScreenFullscreen(focused);
  };

  const bookmark = () => {
    if (gpu) gpu.draw(camera(), BG);
    addBookmark({ category: 'swarm-pilot', title: `Swarm Pilot map ${seed}`, query: `seed=${seed}`, thumb: thumbnail(canvas) });
    toast('Map bookmarked');
  };

  // ------------------------------------------------------------ debug mode
  /** Developer overlay: where the frame time goes, per GPU stage and per kind of interaction. */
  let debugOn = false;
  const perf = { fps: 0, frameMs: 0, jsMs: 0, ticksPerSec: 0, readMs: 0, drainMs: 0, lastText: 0 };
  const toggleDebug = () => {
    debugOn = !debugOn;
    debugBox.hidden = !debugOn;
    if (gpu) gpu.profiling = debugOn;
  };
  const ease = (old: number, v: number) => (old ? old * 0.9 + v * 0.1 : v);
  const plantVerts = () => plants.reduce((a, p) => a + p.ids.length, 0);
  const updateDebug = (now: number) => {
    if (!debugOn || !gpu || now - perf.lastText < 250) return;
    perf.lastText = now;
    void gpu.drain().then((ms) => { perf.drainMs = ease(perf.drainMs, ms); });
    const n = world.n, cells = gpu.gridCells, perCell = n / cells;
    const pairChecks = n * 9 * perCell;
    const inReach = n * Math.PI * (world.r * world.r);
    const shipReach = n * Math.PI * (SHIP.reach * world.r) ** 2;
    const t = gpu.lastTimes;
    const tps = perf.ticksPerSec;
    const fmt = (x: number, d = 2) => x.toFixed(d).padStart(6);
    const lines = [
      `DEV STATS (\` to hide)`,
      `frame      ${fmt(perf.frameMs, 1)} ms   ${perf.fps.toFixed(0)} fps`,
      `js/frame   ${fmt(perf.jsMs)} ms   (ship, HUD, uploads)`,
      `sim speed  ${fmt(tps, 0)} ticks/s of ${TICKS_PER_SECOND} wanted${tps < TICKS_PER_SECOND * 0.9 && phase === 'playing' ? '  ← GPU-bound, game slowed' : ''}`,
      `gpu queue  ${fmt(perf.drainMs)} ms   (wait for all submitted work)`,
      `readback   ${fmt(perf.readMs)} ms   (event counters → CPU)`,
      '',
      t ? `GPU per step (timestamp queries)` : gpu.canTime ? 'GPU per step: waiting for samples…' : 'GPU per step: this adapter has no timestamp queries',
      ...(t ? [
        `  grid binning ${fmt(t.binning, 3)} ms   clear+count+scan+scatter (particles and extras)`,
        `  flocking     ${fmt(t.flock, 3)} ms   ${gpu.flyers} flyers`,
        `  forces       ${fmt(t.forces, 3)} ms   pairs + plants/flyers + bullets + ship + respawn`,
        `  render       ${fmt(t.render, 3)} ms   per frame`,
        `  per second   ${fmt(((t.binning + t.flock + t.forces) * tps + t.render * perf.fps) / 10, 1)} % of GPU time`,
      ] : []),
      '',
      `Workload per step`,
      `  particles        ${n.toLocaleString()}  in a ${Math.round(Math.sqrt(cells))}² grid, ${perCell.toFixed(1)} per cell`,
      `  pair checks      ${Math.round(pairChecks).toLocaleString()}  (${(pairChecks / n).toFixed(0)} per particle, ~${inReach.toFixed(0)} in reach)`,
      `  extra checks     ~${Math.round(n * 9 * (plantVerts() + gpu.flyers) / cells).toLocaleString()}  (${plantVerts()} plant vertices in ${plants.length} plants, ${gpu.flyers} flyers)`,
      `  bullet checks    ${(n * bullets.length).toLocaleString()}  (${bullets.length} bullets × every particle)`,
      `  thorns           ${thornKills} red dots killed on thorny branches`,
      `  slime            ${slimeDeadAt >= 0 ? 'dead, seeds again soon' : `${Math.round(slimeMass)} agents`} on a ${SLIME.size}² trail map, ${slimeFlyers} flyers eaten, ${slimeDots} blue dots absorbed, ${slimeKills} agents shot, ${slimeSeeds} seeds`,
      `  mold             ${(moldCover * 100).toFixed(1)}% of the map, kernel centre ${moldCentre(danger(world, tick), moldCover).toFixed(3)}, ${moldSeeds} patches stamped${moldDeadAt >= 0 ? ', died out' : ''}`,
      `  flocks           ${flyersAlive} alive, ${died} starved or eaten, ${laid} eggs laid, ${hatched} hatched, ${eggs.length} waiting`,
      `  speed cap        ${(capRate * 100).toFixed(1)}% of particle steps held to ${topSpeed} world widths/s (SHIP.dotTopSpeed)`,
      `  plant growth     ${growth} events, ${broken} edges broken, ${released} vertices freed, ${pickups} pollen picked up, ${stolen} lost to red, ${pollinations} pollinations, ${seeds} seeds, ${ship.nectar} nectar, ${impacts} red impacts (CPU: rule matching, layout, wear)`,
      `  edge collisions  swept segment tests against ${plants.reduce((a, p) => a + p.edges.length, 0)} edges for every particle and flyer`,
      `  ship checks      ${n.toLocaleString()}  (~${shipReach.toFixed(0)} particles inside its reach)`,
      `  season update    ${K_ALL * K_ALL} matrix entries uploaded per frame`,
    ];
    debugBox.textContent = lines.join('\n');
  };

  // ----------------------------------------------------------------- loop
  const camera = () => {
    const w = canvas.clientWidth || 800, hh = canvas.clientHeight || 600;
    const dot = Math.max(1.4, Math.min(7, Math.min(w, hh) * zoom * world.r * 0.075));
    return { cx: ship.x, cy: ship.y, zoom, dot };
  };

  const absorb = (c: Counters | null) => {
    // Ignore reads from before the last map load: their totals belong to the old world.
    if (!c || !gpu || c.epoch !== gpu.counterEpoch) return;
    if (!last || last.epoch !== c.epoch) { last = c; return; }
    tendPlants(c.touch, c.push, last.push, c.wear, last.wear, c.pollen, last.pollen, c.pollenSrc);
    tendSlime(c, last);
    thornKills = c.thorned;
    died = c.died;
    energy = c.energy;
    flyersAlive = 0;
    for (let i = 0; i < FLYER_SLOTS; i++) { if (c.energy[i] > 0) { flyersAlive++; reserved.delete(i); } }
    for (const p of plants) {
      for (let s2 = 0; s2 < p.ids.length; s2++) {
        const k = p.id * PLANT.cap + s2;
        const n = Math.max(0, c.eggs[k] - last.eggs[k]);
        for (let q = 0; q < n; q++) { eggs.push({ x: p.xs[s2], y: p.ys[s2], at: tick }); laid++; }
      }
    }
    hatchEggs();
    // Toxic branches that broke burst into poison: a blast that kills the red dots around it.
    for (const p of plants) {
      for (const q of p.poison) {
        blasts.push({ x: q.x, y: q.y, radius: PLANT.poisonRadius, chain: 0, frames: 3 });
        booms.push({ x: q.x, y: q.y, r: PLANT.poisonRadius, t: performance.now(), poison: true });
      }
      p.poison = [];
    }
    pickups += Math.max(0, c.pickups - last.pickups);
    const dt = c.tick - last.tick;
    if (dt > 0) capRate = ease(capRate, (c.capped - last.capped) / (dt * world.n));
    capped = c.capped;
    stolen += Math.max(0, c.stolen - last.stolen);
    const diff = (a: number, b: number) => Math.max(0, a - b);
    const d = { bites: diff(c.bites, last.bites), food: diff(c.food, last.food), ammo: diff(c.ammo, last.ammo), kills: diff(c.kills, last.kills) };
    if (phase === 'playing') {
      const before = ship.hull + ship.armour;
      applyContacts(ship, d);
      if (ship.hull + ship.armour < before) flash = ship.hull < before - ship.armour ? 1 : 0.4;
      if (ship.hull <= 0) {
        if (ship.food > loadBest(seed)) saveBest(seed, ship.food);
        setPhase('over');
      }
    }
    // A bullet that destroyed something is used up.
    // A bullet that hit a red dot bursts there: every red dot within the blast radius goes too.
    const st = shipStats(ship);
    const radius = st.blast;
    for (const b of bullets) {
      if (c.spent[b.id] < b.uid) continue;
      const x = c.blast[2 * b.id], y = c.blast[2 * b.id + 1];
      blasts.push({ x, y, radius, chain: st.chain ? 2 : 0, frames: 3 });
      booms.push({ x, y, r: radius, t: performance.now() });
    }
    // Chain shot: red dots a blast destroyed burst in turn, a little smaller each generation.
    const fresh = Math.min(CHAIN_RING, Math.max(0, c.chained - last.chained));
    for (let j = 0; j < fresh; j++) {
      const e = c.chain[(c.chained - 1 - j) % CHAIN_RING];
      blasts.push({ x: e.x, y: e.y, radius: radius * 0.75, chain: e.left, frames: 2 });
      booms.push({ x: e.x, y: e.y, r: radius * 0.75, t: performance.now() });
    }
    blasts = blasts.slice(-MAX_BLASTS);
    bullets = bullets.filter((b) => c.spent[b.id] < b.uid);
    // A spawn request is done once a particle answered it.
    spawnSlots = spawnSlots.map((q, i) => (q && c.spawned[i] >= q.uid ? null : q));
    last = c;
  };

  const frame = (t: number) => {
    if (disposed) return;
    raf = requestAnimationFrame(frame);
    const rawDt = prevT ? (t - prevT) / 1000 : 0;
    const dt = Math.min(0.1, rawDt);
    prevT = t;
    const js0 = performance.now();
    let ticked = 0;
    if (gpu && (phase === 'playing' || phase === 'over')) {
      acc += dt * TICKS_PER_SECOND;
      const n = Math.min(4, Math.floor(acc));
      acc -= n;
      if (acc > 4) acc = 0; // the GPU can't keep up: slow the game down rather than stutter
      if (n > 0) {
        const c = controls();
        bounds = plants.map(plantBounds);
        bulletPrev.clear();
        for (const b of bullets) bulletPrev.set(b.uid, [b.x, b.y]);
        for (let i = 0; i < n; i++) {
          const x0 = ship.x, y0 = ship.y;
          if (phase === 'playing') {
            const slot = freeSlot();
            if (stepShip(ship, { ...c, fire: c.fire && slot >= 0 }, bullets, slot, nextUid)) nextUid++;
            playTicks++;
          } else {
            stepShip(ship, { thrust: false, reverse: false, left: false, right: false, fire: false }, bullets, 0);
          }
          collideWithSlime(x0, y0);
          collideWithPlants(x0, y0);
          if (phase === 'playing') ship.nectar += collectNectar(plants, ship.x, ship.y, SHIP.radius * SHIP.nectarReach * shipStats(ship).mouth);
        }
        upload(phase === 'playing', n);
        gpu.step(n);
        tick += n;
        ticked = n;
        const r0 = performance.now();
        void gpu.readCounters().then((c) => { if (c) perf.readMs = ease(perf.readMs, performance.now() - r0); absorb(c); });
      }
    }
    if (gpu) gpu.draw(camera(), BG);
    drawHud(dt);
    if (debugOn && rawDt > 0) {
      perf.jsMs = ease(perf.jsMs, performance.now() - js0);
      perf.frameMs = ease(perf.frameMs, rawDt * 1000);
      perf.fps = 1000 / perf.frameMs;
      perf.ticksPerSec = ease(perf.ticksPerSec, ticked / rawDt);
      updateDebug(t);
    }
  };

  // ------------------------------------------------------------------ HUD
  const drawHud = (dt: number) => {
    const dpr = window.devicePixelRatio || 1;
    const W = hud.clientWidth, H = hud.clientHeight;
    if (hud.width !== Math.round(W * dpr) || hud.height !== Math.round(H * dpr)) { hud.width = Math.round(W * dpr); hud.height = Math.round(H * dpr); }
    const g = hud.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const base = Math.min(W, H) * zoom;
    const cx = W / 2, cy = H / 2;

    // Damage flash around the edge of the screen.
    if (flash > 0) {
      const grad = g.createRadialGradient(cx, cy, Math.min(W, H) * 0.3, cx, cy, Math.max(W, H) * 0.75);
      grad.addColorStop(0, 'rgba(255,60,60,0)');
      grad.addColorStop(1, `rgba(255,60,60,${0.45 * flash})`);
      g.fillStyle = grad;
      g.fillRect(0, 0, W, H);
      flash = Math.max(0, flash - dt * 2.5);
    }

    // Plants: edges as faint lines under the GPU-drawn vertices; anchored vertices get a ring.
    const toScreen = (x: number, y: number): [number, number] => {
      let dx = x - ship.x, dy = y - ship.y;
      dx -= Math.round(dx); dy -= Math.round(dy);
      return [cx + dx * base, cy + dy * base];
    };
    g.lineWidth = Math.max(1.5, base * world.r * 0.07);
    for (const p of plants) {
      const [rx, ry] = toScreen(p.rootX, p.rootY);
      if (rx < -W || rx > 2 * W || ry < -H || ry > 2 * H) continue;
      // Edges are walls now: drawn solid, shading from cyan to red as they wear down.
      // Toxic plants are tinted violet; hollow stems are dashed; thorny branches get spikes below.
      const shades = p.dna.toxic ? ['rgba(170,120,255,0.75)', 'rgba(250,180,80,0.8)', 'rgba(255,84,84,0.9)'] : ['rgba(70,224,224,0.7)', 'rgba(250,180,80,0.8)', 'rgba(255,84,84,0.9)'];
      g.setLineDash(p.dna.hollow ? [base * world.r * 0.12, base * world.r * 0.08] : []);
      for (let shade = 0; shade < 3; shade++) {
        g.strokeStyle = shades[shade];
        g.beginPath();
        p.edges.forEach((e, i) => {
          const hp = p.ehp[i] / (PLANT.edgeHp * p.gx.edgeHp);
          if ((hp > 0.6 ? 0 : hp > 0.3 ? 1 : 2) !== shade) return;
          const a = p.slot.get(e[0])!, b = p.slot.get(e[e.length - 1])!;
          const [x1, y1] = toScreen(p.xs[a], p.ys[a]);
          const x2 = x1 + (p.xs[b] - p.xs[a] - Math.round(p.xs[b] - p.xs[a])) * base;
          const y2 = y1 + (p.ys[b] - p.ys[a] - Math.round(p.ys[b] - p.ys[a])) * base;
          g.moveTo(x1, y1); g.lineTo(x2, y2);
        });
        g.stroke();
      }
      g.setLineDash([]);
      if (p.dna.thorns) {
        // Little spikes at the middle of each branch, on both sides.
        g.strokeStyle = 'rgba(220,240,240,0.8)';
        g.beginPath();
        const spike = Math.max(3, base * world.r * 0.12);
        p.edges.forEach((e) => {
          const a = p.slot.get(e[0])!, b = p.slot.get(e[e.length - 1])!;
          const [x1, y1] = toScreen(p.xs[a], p.ys[a]);
          const ex = (p.xs[b] - p.xs[a] - Math.round(p.xs[b] - p.xs[a])) * base, ey = (p.ys[b] - p.ys[a] - Math.round(p.ys[b] - p.ys[a])) * base;
          const len = Math.hypot(ex, ey) || 1, nx = -ey / len, ny = ex / len;
          for (const t of [0.33, 0.66]) {
            const mx = x1 + ex * t, my = y1 + ey * t;
            g.moveTo(mx - nx * spike, my - ny * spike); g.lineTo(mx + nx * spike, my + ny * spike);
          }
        });
        g.stroke();
      }
      g.strokeStyle = 'rgba(230,240,255,0.3)';
      g.beginPath();
      const ring = Math.max(2.5, base * world.r * 0.16);
      for (let s2 = 0; s2 < p.ids.length; s2++) {
        if (!p.anchored[s2]) continue;
        const [x, y] = toScreen(p.xs[s2], p.ys[s2]);
        g.moveTo(x + ring, y); g.arc(x, y, ring, 0, Math.PI * 2);
      }
      g.stroke();
      // Blooms: a pulsing glow in the plant's colour.
      const pulse = 0.75 + 0.25 * Math.sin(performance.now() / 260);
      for (let s2 = 0; s2 < p.ids.length; s2++) {
        if (!p.bloom[s2]) continue;
        const [x, y] = toScreen(p.xs[s2], p.ys[s2]);
        const rr = ring * 2.6 * pulse;
        const [cr, cg, cb] = PALETTE[p.feed % PALETTE.length];
        const grad = g.createRadialGradient(x, y, 0, x, y, rr);
        grad.addColorStop(0, `rgba(${cr},${cg},${cb},0.85)`);
        grad.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
        g.fillStyle = grad;
        g.beginPath(); g.arc(x, y, rr, 0, Math.PI * 2); g.fill();
      }
    }

    // Eggs: small pink ovals on the plants until they hatch.
    g.fillStyle = 'rgba(255,170,220,0.9)';
    for (const e of eggs) {
      const [x, y] = toScreen(e.x, e.y);
      const er = Math.max(2.5, base * world.r * 0.08);
      g.beginPath(); g.ellipse(x + er, y - er, er, er * 1.35, 0.4, 0, Math.PI * 2); g.fill();
    }

    // Nectar: golden drops on pollinated plants, collected by touching them.
    {
      const pulse = 0.8 + 0.2 * Math.sin(performance.now() / 180);
      for (const p of plants) {
        for (let s2 = 0; s2 < p.ids.length; s2++) {
          if (!p.nectar[s2] || p.freed[s2]) continue;
          const [x, y] = toScreen(p.xs[s2], p.ys[s2]);
          const rr = Math.max(6, base * world.r * 0.4) * pulse;
          const grad = g.createRadialGradient(x, y, 0, x, y, rr);
          grad.addColorStop(0, 'rgba(255,236,150,1)');
          grad.addColorStop(0.35, 'rgba(255,196,60,0.85)');
          grad.addColorStop(1, 'rgba(255,170,30,0)');
          g.fillStyle = grad;
          g.beginPath(); g.arc(x, y, rr * 1.6, 0, Math.PI * 2); g.fill();
          // The berry itself: a solid gold drop with a highlight, so it never reads as an ordinary food dot.
          const br = Math.max(3.5, rr * 0.45);
          g.fillStyle = 'rgb(255,190,40)';
          g.strokeStyle = 'rgba(120,60,0,0.9)';
          g.lineWidth = 1.2;
          g.beginPath(); g.arc(x, y, br, 0, Math.PI * 2); g.fill(); g.stroke();
          g.fillStyle = 'rgba(255,255,255,0.85)';
          g.beginPath(); g.arc(x - br * 0.35, y - br * 0.35, br * 0.3, 0, Math.PI * 2); g.fill();
        }
      }
      // Blast rings.
      const now = performance.now();
      booms = booms.filter((b) => now - b.t < 400);
      for (const b of booms) {
        const k = (now - b.t) / 400;
        const [x, y] = toScreen(b.x, b.y);
        g.strokeStyle = b.poison ? `rgba(190,110,255,${0.8 * (1 - k)})` : `rgba(255,214,90,${0.8 * (1 - k)})`;
        g.lineWidth = 2;
        g.beginPath(); g.arc(x, y, b.r * base * (0.4 + 0.6 * k), 0, Math.PI * 2); g.stroke();
      }
    }

    // Attractor bait: a pulsing lure that red dots swarm to.
    if (ship.bait) {
      const [x, y] = toScreen(ship.bait.x, ship.bait.y);
      const k = 0.7 + 0.3 * Math.sin(performance.now() / 120);
      const rr = Math.max(8, base * world.r * 0.6) * k;
      const grad = g.createRadialGradient(x, y, 0, x, y, rr * 2);
      grad.addColorStop(0, 'rgba(255,120,160,0.95)');
      grad.addColorStop(1, 'rgba(255,60,90,0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(x, y, rr * 2, 0, Math.PI * 2); g.fill();
    }

    // Bullets, at their wrapped offset from the ship.
    for (const b of bullets) {
      let dx = b.x - ship.x, dy = b.y - ship.y;
      dx -= Math.round(dx); dy -= Math.round(dy);
      const x = cx + dx * base, y = cy + dy * base;
      const r = Math.max(2.5, SHIP.bulletRadius * base * 0.45);
      g.fillStyle = rgba(AMMO, 0.25);
      g.beginPath(); g.arc(x, y, r * 2.4, 0, Math.PI * 2); g.fill();
      g.fillStyle = rgba(AMMO, 1);
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }

    // The player: a small cell with a wobbling membrane, a nucleus and a flagellum that beats when it moves.
    if (phase !== 'over') {
      // Camouflaged: the cell fades out while red dots lose track of it.
      g.globalAlpha = ship.camo > 0 ? 0.35 + 0.1 * Math.sin(performance.now() / 90) : 1;
      drawCell(g, cx, cy, Math.max(9, SHIP.radius * base * 1.15));
      g.globalAlpha = 1;
    }

    // Status: hull, ammo, food, kills, time.
    const pad = 14;
    g.font = '600 13px Inter, system-ui, sans-serif';
    g.textBaseline = 'middle';
    const hullW = 160;
    g.fillStyle = 'rgba(10,13,20,0.6)';
    roundRect(g, pad - 8, pad - 8, hullW + 250, 78, 8); g.fill();
    g.fillStyle = '#cfd6e4';
    g.fillText('Cell', pad, pad + 6);
    g.fillStyle = 'rgba(255,255,255,0.12)';
    g.fillRect(pad + 40, pad, hullW, 12);
    const st = shipStats(ship);
    const hp = Math.max(0, ship.hull) / st.maxHull;
    g.fillStyle = hp > 0.5 ? '#4ade80' : hp > 0.25 ? '#facc15' : '#f87171';
    g.fillRect(pad + 40, pad, hullW * hp, 12);
    g.fillStyle = '#cfd6e4';
    if (ship.armour > 0) {
      // The shield as a blue band over the health bar.
      g.fillStyle = 'rgba(96,165,250,0.95)';
      g.fillRect(pad + 40, pad - 3, hullW * (ship.armour / st.maxArmour), 4);
    }
    g.fillStyle = '#cfd6e4';
    g.fillText(`${Math.ceil(Math.max(0, ship.hull))}${ship.armour >= 1 ? ` +${Math.floor(ship.armour)}` : ''}`, pad + 48 + hullW, pad + 6);
    const stat = (x: number, y: number, colour: number, label: string) => {
      g.fillStyle = css(colour);
      g.beginPath(); g.arc(x + 5, y, 5, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#e8ecf4';
      g.fillText(label, x + 16, y);
    };
    stat(pad, pad + 32, FOOD, `${ship.food} food`);
    stat(pad + 100, pad + 32, AMMO, `${Math.floor(ship.ammo)} ammo`);
    stat(pad + 200, pad + 32, HAZARD, `${ship.kills} shot`);
    stat(pad + 290, pad + 32, FLYER, `${flyersAlive} flyers`);
    g.fillStyle = '#8d93a3';
    g.fillText(`${mmss(playTicks / TICKS_PER_SECOND)} · best ${loadBestCached()}`, pad, pad + 56);

    drawSeason(g, W, pad);
    drawUpgrades(g, H, pad);
    drawPlantCard(g, W, H, pad);
  };

  /** Bottom-right: the DNA of the plant the cell is in or next to, so breeding is something you can see. */
  const drawPlantCard = (g: CanvasRenderingContext2D, W: number, H: number, pad: number) => {
    const wd = (d: number) => d - Math.round(d);
    let best: Plant | null = null, bestD = Infinity;
    plants.forEach((p, i) => {
      if (isDead(p)) return;
      const b = bounds[i] ?? plantBounds(p);
      const d = Math.hypot(wd(ship.x - b.x), wd(ship.y - b.y)) - b.r;
      if (d < 0.02 && d < bestD) { best = p; bestD = d; }
    });
    const p = best as Plant | null;
    if (!p) return;
    const w = 250, rowH = 17;
    const traits = TRAITS.filter((t) => p.dna[t]);
    const h = 44 + GENE_LABELS.length * rowH + (traits.length ? 20 : 0);
    const x0 = W - pad - w + 8, y0 = H - pad - h + 8;
    g.fillStyle = 'rgba(10,13,20,0.7)';
    roundRect(g, x0, y0, w, h, 8); g.fill();
    g.font = '600 13px Inter, system-ui, sans-serif';
    g.fillStyle = css(p.feed);
    g.beginPath(); g.arc(x0 + 14, y0 + 16, 5, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#e8ecf4';
    g.fillText(`Plant ${p.id + 1} · ${p.ruleName.split(' (')[0]}`, x0 + 26, y0 + 16);
    g.font = '11px Inter, system-ui, sans-serif';
    g.fillStyle = '#8d93a3';
    g.fillText(`${p.pollinations} pollinations · ${p.ids.length - p.freed.filter(Boolean).length} vertices`, x0 + 26, y0 + 32);
    GENE_LABELS.forEach(([key, lo, hi], i) => {
      const y = y0 + 50 + i * rowH;
      const v = p.dna[key] as number;
      g.fillStyle = '#aab1c0';
      g.textAlign = 'right'; g.fillText(lo, x0 + 76, y);
      g.textAlign = 'left'; g.fillText(hi, x0 + 176, y);
      g.fillStyle = 'rgba(255,255,255,0.15)';
      g.fillRect(x0 + 82, y - 1, 88, 2);
      g.fillStyle = '#e8ecf4';
      g.beginPath(); g.arc(x0 + 82 + 88 * v, y, 3.5, 0, Math.PI * 2); g.fill();
    });
    if (traits.length) {
      g.fillStyle = '#fde68a';
      g.fillText(traits.join(' · '), x0 + 14, y0 + 50 + GENE_LABELS.length * rowH + 4);
    }
  };

  /** Bottom-left: nectar, what it can evolve, and the abilities' cooldowns. */
  const drawUpgrades = (g: CanvasRenderingContext2D, H: number, pad: number) => {
    const ready = EVOLUTION.filter((m) => canEvolve(ship, m.id)).length;
    const abilities: [string, string, number, number][] = [];
    if (hasTrait(ship, 'bait')) abilities.push(['B', 'Bait', ship.bait ? -1 : ship.baitCooldown, SHIP.baitCooldown * TICKS_PER_SECOND]);
    if (hasTrait(ship, 'camo')) abilities.push(['C', 'Camouflage', ship.camo > 0 ? -1 : ship.camoCooldown, SHIP.camoCooldown * TICKS_PER_SECOND]);
    const w = 300, h = 34 + abilities.length * 18;
    const x0 = pad - 8, y0 = H - pad - h + 8;
    g.fillStyle = 'rgba(10,13,20,0.6)';
    roundRect(g, x0, y0, w, h, 8); g.fill();
    g.font = '600 13px Inter, system-ui, sans-serif';
    g.fillStyle = 'rgb(255,200,70)';
    g.beginPath(); g.arc(pad + 5, y0 + 17, 5, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#e8ecf4';
    g.fillText(`${ship.nectar} nectar`, pad + 16, y0 + 17);
    const pulse = ready > 0 ? 0.6 + 0.4 * Math.sin(performance.now() / 200) : 1;
    g.fillStyle = ready > 0 ? `rgba(253,230,138,${pulse})` : '#8d93a3';
    g.font = '12px Inter, system-ui, sans-serif';
    g.fillText(ready > 0 ? `T: evolve (${ready} ready)` : `T: evolution tree · ${ship.traits.length} evolved`, pad + 96, y0 + 17);
    abilities.forEach(([key, name, cd, full], i) => {
      const y = y0 + 36 + i * 18;
      g.fillStyle = '#e8ecf4';
      g.fillText(`${key}  ${name}`, pad, y);
      const bw = 120, bx = pad + 120;
      g.fillStyle = 'rgba(255,255,255,0.12)';
      g.fillRect(bx, y - 4, bw, 8);
      g.fillStyle = cd < 0 ? '#93c5fd' : cd === 0 ? '#4ade80' : '#8d93a3';
      g.fillRect(bx, y - 4, bw * (cd < 0 ? 1 : 1 - cd / full), 8);
    });
    if (bought.i >= 0 && performance.now() - bought.t < 1500) {
      g.fillStyle = '#fde68a';
      g.font = '600 13px Inter, system-ui, sans-serif';
      g.fillText(`Evolved: ${EVOLUTION[bought.i].name}`, pad, y0 - 12);
    }
  };


  const drawCell = (g: CanvasRenderingContext2D, cx: number, cy: number, s: number) => {
    const now = performance.now() / 1000;
    const speed = Math.hypot(ship.vx, ship.vy);
    const st = shipStats(ship);
    const hp = Math.max(0, ship.hull) / st.maxHull;
    g.save();
    g.translate(cx, cy);
    if (phase === 'playing' && ship.shield > 0) {
      g.strokeStyle = `rgba(140,200,255,${0.3 + 0.25 * Math.sin(now * 11)})`;
      g.lineWidth = 2;
      g.beginPath(); g.arc(0, 0, s * 1.8, 0, Math.PI * 2); g.stroke();
    }
    if (ship.armour > 0) {
      // Shield: a soft blue halo whose strength follows the shield points.
      const a = ship.armour / st.maxArmour;
      g.strokeStyle = `rgba(96,165,250,${0.25 + 0.5 * a})`;
      g.lineWidth = Math.max(1.5, s * (0.08 + 0.12 * a));
      g.beginPath(); g.arc(0, 0, s * 1.45, 0, Math.PI * 2); g.stroke();
    }
    g.rotate(ship.angle);
    // Flagellum: a travelling wave behind the cell, faster and longer when swimming fast.
    const beat = Math.min(1, speed / 0.1);
    g.strokeStyle = 'rgba(190,230,255,0.75)';
    g.lineWidth = Math.max(1.2, s * 0.12);
    g.lineCap = 'round';
    g.beginPath();
    const tail = s * (1.6 + 1.2 * beat);
    for (let i = 0; i <= 24; i++) {
      const u = i / 24;
      const x = -s * 0.9 - u * tail;
      const y = Math.sin(u * 7 - now * (6 + 18 * beat)) * s * 0.35 * u;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
    // Membrane: a circle stretched along the heading, with a slow wobble. It reddens as health drops.
    const pts = 40;
    g.beginPath();
    for (let i = 0; i <= pts; i++) {
      const a = (i / pts) * Math.PI * 2;
      const wob = 1 + 0.06 * Math.sin(a * 3 + now * 2.3) + 0.04 * Math.sin(a * 5 - now * 3.1);
      const rx = s * (1.12 + 0.15 * beat) * wob, ry = s * (0.92 - 0.08 * beat) * wob;
      const x = Math.cos(a) * rx, y = Math.sin(a) * ry;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    const grad = g.createRadialGradient(s * 0.2, 0, s * 0.1, 0, 0, s * 1.2);
    const r = Math.round(120 + 135 * (1 - hp)), gg = Math.round(200 * hp + 80 * (1 - hp)), b = Math.round(255 * hp + 120 * (1 - hp));
    grad.addColorStop(0, `rgba(${r},${gg},${b},0.30)`);
    grad.addColorStop(1, `rgba(${r},${gg},${b},0.12)`);
    g.fillStyle = grad;
    g.fill();
    g.strokeStyle = `rgba(${r},${gg},${b},0.95)`;
    g.lineWidth = Math.max(1.5, s * 0.14);
    g.stroke();
    // Nucleus, leaning towards the front, and a few organelles.
    g.fillStyle = 'rgba(200,170,255,0.85)';
    g.beginPath(); g.ellipse(s * 0.25, 0, s * 0.32, s * 0.27, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(230,240,255,0.5)';
    for (let i = 0; i < 3; i++) {
      const a = i * 2.1 + now * 0.4;
      g.beginPath(); g.arc(-s * 0.3 + Math.cos(a) * s * 0.25, Math.sin(a) * s * 0.4, s * 0.08, 0, Math.PI * 2); g.fill();
    }
    g.restore();
  };

  let bestCache = { seed: -1, v: 0, at: 0 };
  const loadBestCached = () => {
    const now = performance.now();
    if (bestCache.seed !== seed || now - bestCache.at > 2000) bestCache = { seed, v: loadBest(seed), at: now };
    return bestCache.v;
  };

  /** The season panel: current danger, a forecast of the next three minutes, and what the hazards are doing. */
  const drawSeason = (g: CanvasRenderingContext2D, W: number, pad: number) => {
    const pw = Math.min(320, W - 360 > 200 ? 320 : W - 2 * pad), ph = 78;
    const x0 = W - pw - pad, y0 = pad - 8;
    if (x0 < 330 && W < 700) return;
    g.fillStyle = 'rgba(10,13,20,0.6)';
    roundRect(g, x0 - 8, y0, pw + 16, ph, 8); g.fill();
    const d = danger(world, tick);
    const name = seasonName(d);
    const col = (v: number) => `hsl(${Math.round(130 - 130 * v)}, 80%, 58%)`;
    g.fillStyle = col(d);
    g.fillText(`${name === 'Calm' ? '☀' : name === 'Storm' ? '⚡' : '☁'} ${name}`, x0, y0 + 14);
    const ch = nextChange(world, tick);
    g.fillStyle = '#cfd6e4';
    g.textAlign = 'right';
    const hunting = forces.ship[HAZARD] > 0.25;
    const txt = ch === null ? '' : d >= 0.55 ? `calms in ${mmss(ch / TICKS_PER_SECOND)}` : `storm in ${mmss(ch / TICKS_PER_SECOND)}`;
    g.fillText(`${hunting ? 'red hunts you' : forces.ship[HAZARD] < -0.15 ? 'red keeps away' : 'red is restless'}${txt ? ' · ' + txt : ''}`, x0 + pw, y0 + 14);
    g.textAlign = 'left';
    // Forecast sparkline: danger over the next few minutes, now at the left edge.
    const fy = y0 + 28, fh = ph - 36;
    const steps = 90;
    for (let s = 0; s < steps; s++) {
      const v = danger(world, tick + (s / steps) * FORECAST_SECONDS * TICKS_PER_SECOND);
      g.fillStyle = col(v);
      g.globalAlpha = 0.85;
      const bh = Math.max(2, v * fh);
      g.fillRect(x0 + (s / steps) * pw, fy + fh - bh, pw / steps - 0.5, bh);
    }
    g.globalAlpha = 1;
    g.fillStyle = '#8d93a3';
    g.font = '11px Inter, system-ui, sans-serif';
    g.fillText('now', x0, fy + fh + 7);
    g.textAlign = 'right';
    g.fillText(`+${FORECAST_SECONDS / 60} min`, x0 + pw, fy + fh + 7);
    g.textAlign = 'left';
    g.font = '600 13px Inter, system-ui, sans-serif';
  };

  // ---------------------------------------------------------------- start
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__swarmGo = (i: number) => { const p = plants[i % plants.length]; const b = plantBounds(p); ship.x = (b.x + b.r + 0.01) % 1; ship.y = b.y; ship.vx = ship.vy = 0; };
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__swarmNectar = (n: number) => { ship.nectar += n; };
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__swarmTop = (v: number) => { topSpeed = v; };
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__swarmBloom = () => { for (const p of plants) { for (let s = 0; s < Math.min(p.ids.length, 12); s++) p.bloom[s] = !p.freed[s]; uploadPlant(p, true); } };
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__swarmBreak = (i: number, k: number) => { const p = plants[i % plants.length]; for (let e = Math.min(k, p.edges.length) - 1; e >= 0; e--) hitEdge(p, e, 1e9, tick); };
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__swarmSlime = (dx = 0.08) => {
    if (!gpu) return;
    const r = rng(7), x = (ship.x + dx) % 1, y = ship.y;
    gpu.seedSlime(seedAgents(x, y, SLIME.startAgents, r));
    slimeMass = SLIME.startAgents; slimeDeadAt = -1;
  };
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__swarmMold = (dx = 0.05) => { gpu?.stampMold((ship.x + dx) % 1, ship.y); };
  if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__swarm = () => ({ moldCover, moldDeadAt, moldSeeds, slimeMass, slimeDeadAt, slimeFlyers, slimeDots, slimeKills, slimeSeeds, slimeWall: slimePatch ? Array.from(slimePatch.values).filter((v) => v > SLIME.wall).length : -1, energySum: energy ? energy.reduce((a, b) => a + b, 0) : 0, flyersAlive, died, laid, hatched, capped, nectar: ship.nectar, traits: ship.traits, kills: ship.kills, delivered: last?.delivered, broken, released, pickups, stolen, pollinations, seeds, blooms: plants.reduce((a, p) => a + p.bloom.filter(Boolean).length, 0), plants: plants.length, pendingSpawns: spawnQueue.length + spawnSlots.filter(Boolean).length, impacts, edges: plants.reduce((a, p) => a + p.edges.length, 0), ship, tick, playTicks, phase, bullets: bullets.length, danger: danger(world, tick) });
  showOverlay();
  void getDevice().then((device) => {
    if (disposed) return;
    if (!device) {
      overlay.replaceChildren(h('div', { class: 'sp-card' }, h('h1', {}, 'Swarm Pilot needs WebGPU'),
        h('p', {}, 'The world is fourteen thousand particles simulated on the graphics card. This browser or computer has no WebGPU, or it is switched off.'),
        h('a', { class: 'btn', href: '#/gpu' }, 'GPU settings')));
      return;
    }
    try {
      gpu = new GameGpu(device, canvas);
    } catch (e) {
      overlay.replaceChildren(h('div', { class: 'sp-card' }, h('h1', {}, 'Could not start the GPU'), h('p', {}, String((e as Error).message))));
      return;
    }
    if (q.get('debug') === '1') toggleDebug();
    void loadMap(seed);
    raf = requestAnimationFrame(frame);
  });

  return () => {
    disposed = true;
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
    if (focused) toggleFocus();
    gpu?.destroy();
  };
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, hh: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + hh, r);
  g.arcTo(x + w, y + hh, x, y + hh, r);
  g.arcTo(x, y + hh, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
