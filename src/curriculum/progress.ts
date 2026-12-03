import { AREAS, CURRICULUM, CurriculumTopic, Status } from './data';

/*
 * What the reader already knows. Each topic starts at its status in data.ts;
 * changes made in the app are kept in localStorage, per browser.
 */

const KEY = 'stutorials.curriculum';
const byId = new Map(CURRICULUM.map((t) => [t.id, t]));
const listeners = new Set<() => void>();

function load(): Record<string, Status> {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, Status>; } catch { return {}; }
}

let overrides = load();

export function curriculumTopic(id: string): CurriculumTopic | undefined {
  return byId.get(id);
}

export function statusOf(id: string): Status {
  return overrides[id] ?? byId.get(id)?.status ?? 'todo';
}

export function setStatus(id: string, s: Status): void {
  const base = byId.get(id)?.status;
  if (s === base) delete overrides[id]; else overrides[id] = s;
  try { localStorage.setItem(KEY, JSON.stringify(overrides)); } catch { /* ignore */ }
  listeners.forEach((f) => f());
}

export function resetProgress(): void {
  overrides = {};
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
  listeners.forEach((f) => f());
}

export function onProgressChange(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

/** Where a topic stands: known or skipped, ready (every prerequisite known), or still locked. */
export type State = 'known' | 'skip' | 'ready' | 'locked';

export function stateOf(id: string): State {
  const s = statusOf(id);
  if (s !== 'todo') return s;
  const t = byId.get(id);
  return t && t.deps.every((d) => statusOf(d) !== 'todo') ? 'ready' : 'locked';
}

export interface Tally { total: number; known: number; skip: number; ready: number; locked: number }

export function tally(ids: string[]): Tally {
  const r: Tally = { total: ids.length, known: 0, skip: 0, ready: 0, locked: 0 };
  for (const id of ids) r[stateOf(id)]++;
  return r;
}

export function areaTopics(area: string): CurriculumTopic[] {
  return CURRICULUM.filter((t) => t.area === area);
}

export function area(id: string) {
  return AREAS.find((a) => a.id === id);
}

/** Topics that list this one as a prerequisite. */
export function dependents(id: string): CurriculumTopic[] {
  return CURRICULUM.filter((t) => t.deps.includes(id));
}
