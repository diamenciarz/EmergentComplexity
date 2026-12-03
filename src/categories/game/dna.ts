/**
 * Plant genetics. Every plant carries DNA: four continuous genes (0–1) that each sit on a trade-off axis,
 * a food colour, and a few on/off traits. Seeds get their DNA from both parents (the pollinated plant and
 * the plant the pollen came from): continuous genes are averaged and nudged by mutation, the rest come from
 * one parent at random and now and then flip. No plant can be best at everything: each gene buys one
 * strength with another weakness, and every trait costs growth.
 */

export interface DNA {
  /** 0 = slow and tough, 1 = fast-growing and brittle. */
  growth: number;
  /** 0 = dense thicket (good shelter, little reach), 1 = tall and sparse (reaches more food, gappy). */
  reach: number;
  /** 0 = few blooms but rich fruit and two nectar berries per pollination, 1 = many blooms, poor fruit. */
  bloom: number;
  /** 0 = deep roots, seeds land close and strong; 1 = shallow roots, seeds fly far but start small. */
  spread: number;
  /** The particle colour the plant feeds on (2–4). */
  feed: number;
  /** Thorns kill red dots that hit the branches, but flyers shy away and they scratch your cell. */
  thorns: boolean;
  /** Glowing blooms draw flyers in, and red dots too. */
  glow: boolean;
  /** Broken branches burst into poison that kills nearby red dots; fruit is poorer. */
  toxic: boolean;
  /** Your cell can slip through the branches (dots can't), but they break easily. */
  hollow: boolean;
  /** Broken branches grow back after a while, but normal growth is slower. */
  regrow: boolean;
}

export const TRAITS = ['thorns', 'glow', 'toxic', 'hollow', 'regrow'] as const;
export type Trait = (typeof TRAITS)[number];

/** Tuning, kept in one place for playtesting. */
export const DNA_TUNING = {
  /** Chance a starting plant has each trait. */
  traitChance: 0.22,
  /** Standard deviation of the mutation added to each averaged gene. */
  mutation: 0.08,
  /** Chance a trait or the food colour flips when inherited. */
  flip: 0.05,
  /** Growth limit lost per trait the plant carries (the upkeep). */
  traitUpkeep: 4,
};

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Normal-ish noise from a uniform stream (sum of three). */
const noise = (rand: () => number) => (rand() + rand() + rand() - 1.5) * 0.82;

export function randomDNA(rand: () => number, feed: number): DNA {
  return {
    growth: rand(), reach: rand(), bloom: rand(), spread: rand(), feed,
    thorns: rand() < DNA_TUNING.traitChance, glow: rand() < DNA_TUNING.traitChance, toxic: rand() < DNA_TUNING.traitChance,
    hollow: rand() < DNA_TUNING.traitChance, regrow: rand() < DNA_TUNING.traitChance,
  };
}

/** A seed's DNA from two parents. */
export function cross(a: DNA, b: DNA, rand: () => number): DNA {
  const gene = (x: number, y: number) => clamp01((x + y) / 2 + noise(rand) * DNA_TUNING.mutation);
  const pick = <T>(x: T, y: T) => (rand() < 0.5 ? x : y);
  const trait = (x: boolean, y: boolean) => { const v = pick(x, y); return rand() < DNA_TUNING.flip ? !v : v; };
  let feed = pick(a.feed, b.feed);
  if (rand() < DNA_TUNING.flip) feed = 2 + Math.floor(rand() * 3);
  return {
    growth: gene(a.growth, b.growth), reach: gene(a.reach, b.reach), bloom: gene(a.bloom, b.bloom), spread: gene(a.spread, b.spread), feed,
    thorns: trait(a.thorns, b.thorns), glow: trait(a.glow, b.glow), toxic: trait(a.toxic, b.toxic), hollow: trait(a.hollow, b.hollow), regrow: trait(a.regrow, b.regrow),
  };
}

export const traitCount = (d: DNA) => TRAITS.reduce((n, t) => n + (d[t] ? 1 : 0), 0);

/** What a plant's DNA means in numbers, as multipliers of (or replacements for) the PLANT defaults. */
export interface Expressed {
  hunger: number; edgeHp: number; spacing: number; anchorChance: number; maxBlooms: number;
  burstFruit: number; nectarDrops: number; seedDrift: number; seedSprout: number; ownGrowth: number;
}

export function express(d: DNA): Expressed {
  return {
    hunger: lerp(1.5, 0.55, d.growth) * (d.regrow ? 1.3 : 1),
    edgeHp: lerp(1.6, 0.6, d.growth) * (d.hollow ? 0.6 : 1),
    spacing: lerp(0.75, 1.35, d.reach),
    anchorChance: lerp(2.2, 0.3, d.spread),
    maxBlooms: Math.round(lerp(1, 5, d.bloom)),
    burstFruit: lerp(0.65, 0.2, d.bloom) * (d.toxic ? 0.5 : 1),
    nectarDrops: d.bloom < 0.35 ? 2 : 1,
    seedDrift: lerp(0.6, 1.8, d.spread),
    seedSprout: Math.round(lerp(3, 1, d.spread)),
    ownGrowth: -DNA_TUNING.traitUpkeep * traitCount(d),
  };
}

/** Short words for the plant card. */
export const GENE_LABELS: [keyof DNA, string, string][] = [
  ['growth', 'tough', 'fast'],
  ['reach', 'dense', 'tall'],
  ['bloom', 'rich fruit', 'many blooms'],
  ['spread', 'deep roots', 'far seeds'],
];
