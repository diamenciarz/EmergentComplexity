/**
 * Multiway systems (A New Kind of Science §5.6; the Wolfram Physics Project):
 * string rewriting where, instead of choosing one place to apply a rule, every
 * possible application of every rule is followed. The result is a graph of
 * states: generation g holds every string reachable in g steps (that had not
 * appeared earlier, when identical states are merged).
 */

export interface MWRule { lhs: string; rhs: string }

export const LETTERS = 'ABC';

export function parseMWRules(text: string): MWRule[] {
  const rules = text.split(/[,;\n]+/).map((r) => r.replace(/\s+/g, '')).filter(Boolean).map((r) => {
    const m = /^([ABC]*)(?:->|→)([ABC]*)$/i.exec(r);
    if (!m) throw new Error(`Can’t read “${r}”: write rules like A -> AB (letters A, B, C)`);
    return { lhs: m[1].toUpperCase(), rhs: m[2].toUpperCase() };
  });
  if (!rules.length) throw new Error('No rules');
  if (rules.some((r) => !r.lhs)) throw new Error('A rule’s left side can’t be empty');
  return rules;
}

export function formatMWRules(rules: MWRule[]): string {
  return rules.map((r) => `${r.lhs} -> ${r.rhs}`).join(', ');
}

/** All single-step successors of s: one per rule per position where its left side matches. */
export function successors(s: string, rules: MWRule[]): string[] {
  const out: string[] = [];
  for (const r of rules) {
    for (let i = s.indexOf(r.lhs); i >= 0; i = s.indexOf(r.lhs, i + 1)) out.push(s.slice(0, i) + r.rhs + s.slice(i + r.lhs.length));
  }
  return out;
}

export interface MWNode { id: number; s: string; gen: number }
export interface MWEdge { from: number; to: number; count: number }

export interface MWGraph {
  nodes: MWNode[];
  edges: MWEdge[];
  /** Node ids per generation. */
  gens: number[][];
  /** Generations fully computed (fewer than asked when the state cap was hit). */
  complete: number;
  truncated: boolean;
  /** Number of states with no successors (no rule applies). */
  terminal: number;
}

export type MergeMode = 'all' | 'generation';

/**
 * Builds the multiway graph for `gens` generations. With merge = 'all',
 * a string is one node wherever it appears (edges may point back to earlier
 * generations); with 'generation', identical strings are merged only within a
 * generation, so the picture is a layered "evolution" graph.
 */
export function runMultiway(rules: MWRule[], init: string, gens: number, merge: MergeMode = 'all', maxStates = 1500, maxLen = 200): MWGraph {
  const nodes: MWNode[] = [{ id: 0, s: init, gen: 0 }];
  const edges = new Map<string, MWEdge>();
  const global = new Map<string, number>([[init, 0]]);
  const layers: number[][] = [[0]];
  let truncated = false, terminal = 0, complete = 0;
  for (let g = 0; g < gens; g++) {
    const local = new Map<string, number>();
    const next: number[] = [];
    for (const id of layers[g]) {
      const succ = successors(nodes[id].s, rules);
      if (!succ.length) terminal++;
      for (const t of succ) {
        if (t.length > maxLen) continue;
        let to = merge === 'all' ? global.get(t) : local.get(t);
        if (to === undefined) {
          if (nodes.length >= maxStates) { truncated = true; continue; }
          to = nodes.length;
          nodes.push({ id: to, s: t, gen: g + 1 });
          next.push(to);
          if (merge === 'all') global.set(t, to); else local.set(t, to);
        }
        const key = `${id}>${to}`;
        const e = edges.get(key);
        if (e) e.count++; else edges.set(key, { from: id, to, count: 1 });
      }
    }
    if (truncated) break;
    layers.push(next);
    complete = g + 1;
    if (!next.length) break;
  }
  return { nodes, edges: [...edges.values()], gens: layers, complete, truncated, terminal };
}

export type MWBehaviour = 'finite' | 'slow' | 'exponential';

export const MW_LABEL: Record<MWBehaviour, string> = {
  finite: 'finitely many states',
  slow: 'grows steadily',
  exponential: 'branches exponentially',
};

/** From the number of new states per generation: none at the end → finite; growth factor ≥ 1.3 → exponential. */
export function classifyMultiway(g: MWGraph): MWBehaviour {
  const counts = g.gens.map((x) => x.length);
  const last = counts[counts.length - 1];
  if (!g.truncated && last === 0) return 'finite';
  if (g.truncated) return 'exponential';
  const n = counts.length;
  if (n < 4) return 'slow';
  const a = counts[n - 3] || 1, b = counts[n - 1];
  return b / a >= 1.69 && b >= 8 ? 'exponential' : 'slow';
}

// ----------------------------------------------------- enumerated rule space

/** Left sides A, B, AA, AB, BA, BB and right sides of length 0–3 over {A, B}. */
export const LHS = ['A', 'B', 'AA', 'AB', 'BA', 'BB'];
export const RHS = (() => {
  const out = [''];
  for (let len = 1; len <= 3; len++) for (let x = 0; x < 2 ** len; x++) out.push(x.toString(2).padStart(len, '0').replace(/0/g, 'A').replace(/1/g, 'B'));
  return out;
})();
export const SINGLE = LHS.length * RHS.length;

export function ruleByIndex(i: number): MWRule {
  return { lhs: LHS[Math.floor(i / RHS.length)], rhs: RHS[i % RHS.length] };
}

/** Rule set n of a space with `count` rules (1 or 2). */
export function rulesFromNumber(n: number, count: number): MWRule[] {
  return count === 1 ? [ruleByIndex(n)] : [ruleByIndex(Math.floor(n / SINGLE)), ruleByIndex(n % SINGLE)];
}
