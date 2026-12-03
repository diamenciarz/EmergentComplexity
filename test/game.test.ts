import { describe, expect, it } from 'vitest';
import { AMMO, applyContacts, canEvolve, evolve, EVOLUTION, shipStats, useAbility, Bullet, danger, startTick, FOOD, forcesAt, HAZARD, makeWorld, newShip, nextChange, SHIP, stepShip, TICKS_PER_SECOND } from '../src/categories/game/world';

const idle = { thrust: false, reverse: false, left: false, right: false, fire: false };

describe('Swarm Pilot maps', () => {
  it('are fully determined by the seed', () => {
    expect(makeWorld(42)).toEqual(makeWorld(42));
    expect(makeWorld(42).calm).not.toEqual(makeWorld(43).calm);
    expect(forcesAt(makeWorld(7), 12345)).toEqual(forcesAt(makeWorld(7), 12345));
  });

  it('keep matrix entries in range at every season', () => {
    for (const seed of [1, 2, 3, 99, 123456]) {
      const w = makeWorld(seed);
      for (let t = 0; t < 20 * 60 * TICKS_PER_SECOND; t += 997) {
        const f = forcesAt(w, t);
        for (const v of f.matrix) expect(Math.abs(v)).toBeLessThanOrEqual(1);
        const d = danger(w, t);
        expect(d).toBeGreaterThanOrEqual(0);
        expect(d).toBeLessThanOrEqual(1);
      }
    }
  });

  it('has real seasons: calm and storm both happen within ten minutes', () => {
    for (let seed = 0; seed < 30; seed++) {
      const w = makeWorld(seed);
      const ds = Array.from({ length: 600 }, (_, s) => danger(w, s * TICKS_PER_SECOND));
      expect(Math.min(...ds), `seed ${seed}`).toBeLessThan(0.3);
      expect(Math.max(...ds), `seed ${seed}`).toBeGreaterThan(0.7);
    }
  });

  it('makes hazards hunt the ship in a storm and avoid it when calm', () => {
    const w = makeWorld(5);
    expect(w.shipStorm[HAZARD]).toBeGreaterThan(0.5);
    expect(w.shipCalm[HAZARD]).toBeLessThan(0);
    expect(w.storm[HAZARD * w.k + FOOD]).toBeGreaterThan(0.5);
  });

  it('starts every map in calm weather', () => {
    for (let seed = 0; seed < 20; seed++) expect(danger(makeWorld(seed), startTick(makeWorld(seed)))).toBeLessThan(0.2);
  });

  it('forecasts the next change of season', () => {
    const w = makeWorld(11);
    const t = nextChange(w, 0);
    expect(t).not.toBeNull();
    expect((danger(w, 0) >= 0.55)).not.toBe(danger(w, t!) >= 0.55);
  });
});

describe('the ship', () => {
  it('flies forward, wraps around the world and slows down without thrust', () => {
    const s = newShip(makeWorld(3));
    s.angle = 0;
    const x0 = s.x;
    for (let i = 0; i < TICKS_PER_SECOND; i++) stepShip(s, { ...idle, thrust: true }, [], 0);
    const moved = ((s.x - x0) % 1 + 1) % 1;
    expect(moved).toBeGreaterThan(0.02);
    expect(s.x).toBeGreaterThanOrEqual(0);
    expect(s.x).toBeLessThan(1);
    const v = s.vx;
    for (let i = 0; i < TICKS_PER_SECOND; i++) stepShip(s, idle, [], 0);
    expect(s.vx).toBeLessThan(v * 0.5);
  });

  it('has traction when steering: turning changes direction instead of sliding', () => {
    const s = newShip(makeWorld(3));
    s.angle = 0; s.vx = 0.1; s.vy = 0;
    s.angle = Math.PI / 2; // turned a quarter
    for (let i = 0; i < TICKS_PER_SECOND / 2; i++) stepShip(s, idle, [], 0);
    expect(Math.abs(s.vx)).toBeLessThan(0.01); // the old sideways motion is gone
  });

  it('swims in the direction of the keys and turns to face it', () => {
    const s = newShip(makeWorld(3));
    s.angle = 0;
    for (let i = 0; i < TICKS_PER_SECOND; i++) stepShip(s, { ...idle, reverse: true, mode: 'swim' }, [], 0);
    expect(s.vy).toBeGreaterThan(0.05);
    expect(Math.abs(s.vx)).toBeLessThan(1e-9);
    expect(s.angle).toBeCloseTo(Math.PI / 2, 2);
  });

  it('slides sideways with strafe keys', () => {
    const s = newShip(makeWorld(3));
    s.angle = 0;
    for (let i = 0; i < TICKS_PER_SECOND / 2; i++) stepShip(s, { ...idle, strafeRight: true }, [], 0);
    expect(s.vy).toBeGreaterThan(0.01);
  });

  it('fires bullets that spend ammo, respect the cooldown and expire', () => {
    const s = newShip(makeWorld(3));
    const bullets: Bullet[] = [];
    let fired = 0;
    for (let i = 0; i < TICKS_PER_SECOND; i++) if (stepShip(s, { ...idle, fire: true }, bullets, i % 32)) fired++;
    expect(fired).toBeGreaterThan(3);
    expect(fired).toBeLessThanOrEqual(Math.ceil(1 / SHIP.fireDelay) + 1);
    expect(s.ammo).toBe(SHIP.startAmmo - fired);
    for (let i = 0; i < 3 * TICKS_PER_SECOND; i++) stepShip(s, idle, bullets, 0);
    expect(bullets).toHaveLength(0);
  });

  it('turns food eaten at full health into a shield that takes bites first', () => {
    const s = newShip(makeWorld(3));
    s.shield = 0;
    applyContacts(s, { bites: 0, food: 10, ammo: 0, kills: 0 });
    expect(s.hull).toBe(SHIP.maxHull);
    expect(s.armour).toBeCloseTo(10 * SHIP.armourPerFood);
    applyContacts(s, { bites: 1, food: 0, ammo: 0, kills: 0 });
    expect(s.hull).toBe(SHIP.maxHull);
    expect(s.armour).toBeCloseTo(10 * SHIP.armourPerFood - SHIP.bite);
    applyContacts(s, { bites: 0, food: 1000, ammo: 0, kills: 0 });
    expect(s.armour).toBe(SHIP.maxArmour);
  });

  it('takes bites only after the launch shield is gone, and eats', () => {
    const s = newShip(makeWorld(3));
    applyContacts(s, { bites: 3, food: 0, ammo: 0, kills: 0 });
    expect(s.hull).toBe(SHIP.maxHull);
    s.shield = 0;
    applyContacts(s, { bites: 3, food: 4, ammo: 2, kills: 1 });
    expect(s.hull).toBe(SHIP.maxHull - 3 * SHIP.bite + 4 * SHIP.repair);
    expect(s.food).toBe(4);
    expect(s.ammo).toBe(SHIP.startAmmo + 2 * SHIP.ammoPerDot);
    expect(s.kills).toBe(1);
    expect(AMMO).not.toBe(FOOD);
  });
});

describe('counter resets', () => {
  it('never lets food, ammo or kills go negative', () => {
    const s = newShip(makeWorld(7));
    applyContacts(s, { bites: 0, food: -50, ammo: -50, kills: -5 });
    expect(s.food).toBe(0);
    expect(s.ammo).toBeGreaterThanOrEqual(0);
    expect(s.kills).toBe(0);
  });
});

describe('evolution', () => {
  it('needs nectar and the mutation before it, and changes the cell', () => {
    const s = newShip(makeWorld(3));
    expect(evolve(s, 'flagellum')).toBe(false);
    s.nectar = 100;
    expect(canEvolve(s, 'cilia')).toBe(false);
    const base = shipStats(s);
    expect(evolve(s, 'flagellum')).toBe(true);
    expect(evolve(s, 'flagellum')).toBe(false);
    expect(evolve(s, 'cilia')).toBe(true);
    expect(s.nectar).toBe(100 - EVOLUTION.find((m) => m.id === 'flagellum')!.cost - EVOLUTION.find((m) => m.id === 'cilia')!.cost);
    expect(shipStats(s).speed).toBeGreaterThan(base.speed);
    expect(shipStats(s).strafe).toBeGreaterThan(base.strafe);
  });

  it('every mutation names an earlier one in its own branch as its requirement', () => {
    EVOLUTION.forEach((m, i) => {
      if (!m.requires) return;
      const r = EVOLUTION.findIndex((x) => x.id === m.requires);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThan(i);
      expect(EVOLUTION[r].branch).toBe(m.branch);
    });
  });

  it('abilities need their mutation and then cool down', () => {
    const s = newShip(makeWorld(3));
    expect(useAbility(s, 'camo')).toBe(false);
    s.traits.push('membrane', 'camo');
    expect(useAbility(s, 'camo')).toBe(true);
    expect(s.camo).toBeGreaterThan(0);
    expect(useAbility(s, 'camo')).toBe(false);
    const c = { thrust: false, reverse: false, left: false, right: false, fire: false };
    const n = s.camoCooldown;
    for (let t = 0; t <= n; t++) stepShip(s, c, [], 0);
    expect(s.camo).toBe(0);
    expect(useAbility(s, 'camo')).toBe(true);
  });
});
