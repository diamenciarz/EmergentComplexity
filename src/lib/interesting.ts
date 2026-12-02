/**
 * The "Interesting only" filter shared by every gallery and random button.
 *
 * Each family of programs has its own cheap test for "boring" (dies out, goes
 * uniform, freezes, falls into a short cycle, stops growing, or for Particle
 * Life a symmetric matrix). This file holds what they share: the remembered
 * on/off setting (on by default), re-rolling a random pick until it passes,
 * and an incremental scan over numbered seeds for galleries of random rules.
 * The Learn page `interesting` explains each test.
 */

const KEY = 'ec.interestingOnly';
let on: boolean | null = null;
const listeners = new Set<(on: boolean) => void>();

/** Whether boring programs are hidden. Defaults to true. */
export function interestingOnly(): boolean {
  if (on === null) {
    try { on = globalThis.localStorage?.getItem(KEY) !== '0'; } catch { on = true; }
  }
  return on;
}

export function setInterestingOnly(v: boolean): void {
  on = v;
  try { globalThis.localStorage?.setItem(KEY, v ? '1' : '0'); } catch { /* private mode */ }
  listeners.forEach((f) => f(v));
}

/** Calls `f` whenever the setting changes; returns an unsubscribe function. */
export function onInterestingChange(f: (on: boolean) => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

export interface Reroll<T> { value: T; tries: number; found: boolean }

/**
 * Draws from `gen` until `ok` accepts a value, or gives up after `maxTries`
 * draws or `budgetMs` milliseconds (then returns the last draw, found = false).
 * With the filter off it returns the first draw.
 */
export function reroll<T>(gen: () => T, ok: (v: T) => boolean, maxTries = 400, budgetMs = 600, enabled = interestingOnly()): Reroll<T> {
  const t0 = Date.now();
  let value = gen();
  if (!enabled) return { value, tries: 1, found: true };
  for (let tries = 1; ; tries++) {
    if (ok(value)) return { value, tries, found: true };
    if (tries >= maxTries || Date.now() - t0 > budgetMs) return { value, tries, found: false };
    value = gen();
  }
}

/**
 * Seeds 1, 2, 3, … (or from a starting offset) of a seeded random generator, filtered by a test. Galleries
 * of random rules page through `kept`; `fill` scans further seeds (in time
 * slices, yielding to the browser) until enough have passed. The scan stops
 * for good after `maxScan` seeds so a family with nothing interesting in it
 * cannot hang the page.
 */
export class SeedFilter {
  kept: number[] = [];
  scanned = 0;
  /** Seeds start + 1, start + 2, … are tested. */
  constructor(private test: (seed: number) => boolean, public maxScan = 5000, public start = 0) {}

  get exhausted(): boolean { return this.scanned >= this.maxScan; }
  get hidden(): number { return this.scanned - this.kept.length; }

  /** Scans until `count` seeds are kept (or the scan limit). Resolves false if cancelled. */
  async fill(count: number, isCancelled: () => boolean = () => false, progress?: () => void, sliceMs = 30): Promise<boolean> {
    while (this.kept.length < count && !this.exhausted) {
      const t0 = Date.now();
      while (this.kept.length < count && !this.exhausted && Date.now() - t0 < sliceMs) {
        const seed = this.start + ++this.scanned;
        if (this.test(seed)) this.kept.push(seed);
      }
      progress?.();
      await new Promise((r) => setTimeout(r, 0));
      if (isCancelled()) return false;
    }
    return true;
  }
}

/** Text for the count of hidden items, e.g. "312 boring hidden". */
export function hiddenText(hidden: number, of?: number): string {
  if (!hidden) return 'none hidden';
  return `${hidden.toLocaleString()}${of ? ` of ${of.toLocaleString()}` : ''} boring hidden`;
}

const seedFilters = new Map<string, SeedFilter>();

export interface SeedPage { seeds: number[]; hidden: number; scanned: number; exhausted: boolean; cancelled: boolean }

/**
 * One page of seeds for a gallery of random rules. With the filter off this is
 * simply seeds page·per + 1 … (page + 1)·per. With it on, the seeds that pass
 * `test`, found by a scan that is remembered for the session under `key`.
 */
export async function pagedSeeds(key: string, test: (seed: number) => boolean, page: number, per: number, isCancelled: () => boolean, progress?: (f: SeedFilter) => void, maxScan = 5000): Promise<SeedPage> {
  if (!interestingOnly()) {
    return { seeds: Array.from({ length: per }, (_, i) => page * per + i + 1), hidden: 0, scanned: 0, exhausted: false, cancelled: false };
  }
  let f = seedFilters.get(key);
  if (!f) { f = new SeedFilter(test, maxScan); seedFilters.set(key, f); }
  const ok = await f.fill((page + 1) * per, isCancelled, () => progress?.(f!));
  return { seeds: f.kept.slice(page * per, (page + 1) * per), hidden: f.hidden, scanned: f.scanned, exhausted: f.exhausted, cancelled: !ok };
}

/** Status line for a filtered page of seeds. */
export function seedPageText(p: SeedPage, noun: string): string {
  if (!interestingOnly()) return '';
  const base = `${p.hidden.toLocaleString()} boring ${noun} hidden of the first ${p.scanned.toLocaleString()}`;
  return p.exhausted ? `${base} (stopped looking)` : base;
}
