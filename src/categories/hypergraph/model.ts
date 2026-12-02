import { rng } from '../../lib/rng';

/**
 * Wolfram-model style hypergraph rewriting.
 *
 * A state is an ordered list of hyperedges; each hyperedge is an ordered list of
 * vertex ids. A rule replaces a set of edges matching its left-hand side with
 * the edges of its right-hand side; variables that appear only on the right
 * become fresh vertices.
 */
export type Edge = number[];
export interface Rule {
  lhs: string[][];
  rhs: string[][];
}

// ---------------------------------------------------------------- parsing

type Tok = { t: '{' | '}' | ',' | '->' } | { t: 'id'; v: string };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === '{' || ch === '}' || ch === ',') { out.push({ t: ch }); i++; continue; }
    if (src.startsWith('->', i) || src.startsWith('→', i)) { out.push({ t: '->' }); i += src[i] === '→' ? 1 : 2; continue; }
    const m = /^[A-Za-z0-9_]+/.exec(src.slice(i));
    if (!m) throw new Error(`Unexpected character "${ch}" at position ${i + 1}`);
    out.push({ t: 'id', v: m[0] });
    i += m[0].length;
  }
  return out;
}

/** Parses `{{a,b},{c}}` into [['a','b'],['c']]. */
function parseEdgeList(toks: Tok[], pos: { i: number }): string[][] {
  const expect = (t: string) => {
    const tok = toks[pos.i];
    if (!tok || tok.t !== t) throw new Error(`Expected "${t}"`);
    pos.i++;
  };
  expect('{');
  const edges: string[][] = [];
  if (toks[pos.i]?.t === '}') { pos.i++; return edges; }
  for (;;) {
    expect('{');
    const e: string[] = [];
    for (;;) {
      const tok = toks[pos.i];
      if (!tok || tok.t !== 'id') throw new Error('Expected a vertex name');
      e.push(tok.v);
      pos.i++;
      if (toks[pos.i]?.t === ',') { pos.i++; continue; }
      break;
    }
    expect('}');
    edges.push(e);
    if (toks[pos.i]?.t === ',') { pos.i++; continue; }
    break;
  }
  expect('}');
  return edges;
}

/** Parses one rule per line or `;`-separated: `{{x,y},{x,z}} -> {{x,z},{x,w},{y,w},{z,w}}`. */
export function parseRules(src: string): Rule[] {
  const parts = src.split(/[;\n]/).map((s) => s.trim()).filter(Boolean);
  if (!parts.length) throw new Error('Enter at least one rule');
  return parts.map((part) => {
    const toks = tokenize(part);
    const pos = { i: 0 };
    const lhs = parseEdgeList(toks, pos);
    if (toks[pos.i]?.t !== '->') throw new Error('Expected "->" between the two sides of a rule');
    pos.i++;
    const rhs = parseEdgeList(toks, pos);
    if (pos.i !== toks.length) throw new Error('Unexpected text after rule');
    if (!lhs.length) throw new Error('The left-hand side needs at least one edge');
    return { lhs, rhs };
  });
}

/** Parses an initial state; vertex names may be numbers or words. */
export function parseState(src: string): Edge[] {
  const toks = tokenize(src);
  const pos = { i: 0 };
  const edges = parseEdgeList(toks, pos);
  if (pos.i !== toks.length) throw new Error('Unexpected text after initial state');
  const ids = new Map<string, number>();
  return edges.map((e) => e.map((v) => {
    if (!ids.has(v)) ids.set(v, ids.size);
    return ids.get(v)!;
  }));
}

export function formatEdges(edges: (string | number)[][]): string {
  return `{${edges.map((e) => `{${e.join(',')}}`).join(',')}}`;
}

export function formatRule(r: Rule): string {
  return `${formatEdges(r.lhs)} -> ${formatEdges(r.rhs)}`;
}

/** The conventional "minimal" initial condition: one self-loop per left-hand edge. */
export function minimalInit(rules: Rule[]): Edge[] {
  return rules[0].lhs.map((e) => e.map(() => 0));
}

export function signature(r: Rule): string {
  const sig = (side: string[][]) => {
    const counts = new Map<number, number>();
    for (const e of side) counts.set(e.length, (counts.get(e.length) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[0] - a[0]).map(([a, n]) => `${n}${subscript(a)}`).join(' ');
  };
  return `${sig(r.lhs)} → ${sig(r.rhs)}`;
}

function subscript(n: number): string {
  return String(n).replace(/\d/g, (d) => '₀₁₂₃₄₅₆₇₈₉'[Number(d)]);
}

// --------------------------------------------------------------- evolution

export interface Generation {
  edges: Edge[];
  /** Number of rule applications (events) that produced this generation. */
  events: number;
  vertexCount: number;
}

export interface StepResult {
  edges: Edge[];
  events: number;
  nextId: number;
}

/**
 * One generation: scans edges oldest-first and greedily applies every rule
 * match that doesn't overlap an earlier one. Unused edges keep their order and
 * new edges are appended, so older structure stays first.
 */
export function step(edges: Edge[], rules: Rule[], nextId: number): StepResult {
  const used = new Uint8Array(edges.length);
  const incidence = new Map<number, number[]>();
  edges.forEach((e, i) => {
    for (const v of new Set(e)) {
      let list = incidence.get(v);
      if (!list) incidence.set(v, (list = []));
      list.push(i);
    }
  });
  const allIdx = edges.map((_, i) => i);
  const produced: Edge[] = [];
  let events = 0;

  for (const rule of rules) {
    const { lhs } = rule;
    const n = lhs.length;
    const chosen = new Array<number>(n);
    const binding = new Map<string, number>();

    const tryBind = (pat: string[], edge: Edge, added: string[]): boolean => {
      if (pat.length !== edge.length) return false;
      for (let j = 0; j < pat.length; j++) {
        const b = binding.get(pat[j]);
        if (b === undefined) {
          binding.set(pat[j], edge[j]);
          added.push(pat[j]);
        } else if (b !== edge[j]) {
          return false;
        }
      }
      return true;
    };

    const search = (i: number): boolean => {
      if (i === n) return true;
      const pat = lhs[i];
      let candidates = allIdx;
      for (const v of pat) {
        const b = binding.get(v);
        if (b !== undefined) { candidates = incidence.get(b) ?? []; break; }
      }
      for (const ei of candidates) {
        if (used[ei]) continue;
        let dup = false;
        for (let j = 0; j < i; j++) if (chosen[j] === ei) { dup = true; break; }
        if (dup) continue;
        const added: string[] = [];
        if (tryBind(pat, edges[ei], added)) {
          chosen[i] = ei;
          if (search(i + 1)) return true;
        }
        for (const a of added) binding.delete(a);
      }
      return false;
    };

    for (let anchor = 0; anchor < edges.length; anchor++) {
      if (used[anchor]) continue;
      binding.clear();
      const added: string[] = [];
      if (!tryBind(lhs[0], edges[anchor], added)) continue;
      chosen[0] = anchor;
      if (!search(1)) continue;
      for (const ei of chosen) used[ei] = 1;
      const fresh = new Map<string, number>();
      for (const e of rule.rhs) {
        produced.push(e.map((v) => {
          const b = binding.get(v);
          if (b !== undefined) return b;
          let f = fresh.get(v);
          if (f === undefined) fresh.set(v, (f = nextId++));
          return f;
        }));
      }
      events++;
    }
  }

  const out: Edge[] = [];
  edges.forEach((e, i) => { if (!used[i]) out.push(e); });
  out.push(...produced);
  return { edges: out, events, nextId };
}

export function countVertices(edges: Edge[]): number {
  const s = new Set<number>();
  for (const e of edges) for (const v of e) s.add(v);
  return s.size;
}

export interface EvolveOptions {
  steps: number;
  maxEdges: number;
  /** Cap on edges summed over all stored generations. */
  maxTotal?: number;
}

export function evolveHypergraph(init: Edge[], rules: Rule[], opts: EvolveOptions): { generations: Generation[]; truncated: boolean } {
  let nextId = 0;
  for (const e of init) for (const v of e) nextId = Math.max(nextId, v + 1);
  const generations: Generation[] = [{ edges: init, events: 0, vertexCount: countVertices(init) }];
  let edges = init;
  let truncated = false;
  let total = init.length;
  for (let t = 0; t < opts.steps; t++) {
    const r = step(edges, rules, nextId);
    if (r.events === 0) break; // fixed point: nothing matches any more
    edges = r.edges;
    nextId = r.nextId;
    generations.push({ edges, events: r.events, vertexCount: countVertices(edges) });
    total += edges.length;
    // Every generation is kept for replay, so also bound the total stored.
    if (edges.length > opts.maxEdges || total > (opts.maxTotal ?? 3_000_000)) { truncated = true; break; }
  }
  return { generations, truncated };
}

// ----------------------------------------------------------- random rules

export interface RuleSignature {
  /** Arity of each left-hand edge. */
  lhs: number[];
  /** Arity of each right-hand edge. */
  rhs: number[];
}

const NAMES = 'xyzuvwabcdefghijklmnopqrst'.split('');

/**
 * A random rule with the given signature. The left-hand side is connected (each
 * edge after the first shares a vertex with an earlier one) and the right-hand
 * side reuses left-hand vertices or introduces new ones.
 */
export function randomRule(sig: RuleSignature, seed: number): Rule {
  const rand = rng(seed);
  const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
  let next = 0;
  const lhsVars: string[] = [];
  const lhs = sig.lhs.map((arity, ei) => {
    const e: string[] = [];
    for (let j = 0; j < arity; j++) {
      const mustShare = ei > 0 && j === arity - 1 && !e.some((v) => lhsVars.includes(v));
      if (lhsVars.length && (mustShare || rand() < 0.55)) e.push(pick(lhsVars));
      else { const v = NAMES[next++]; lhsVars.push(v); e.push(v); }
    }
    return e;
  });
  const rhsVars = [...new Set(lhsVars)];
  let newCount = 0;
  const rhs = sig.rhs.map((arity) => {
    const e: string[] = [];
    for (let j = 0; j < arity; j++) {
      if (rand() < 0.3 || (newCount === 0 && rand() < 0.5)) {
        const v = rand() < 0.5 && newCount > 0 ? NAMES[lhsVars.length + Math.floor(rand() * newCount)] : NAMES[lhsVars.length + newCount++];
        e.push(v);
      } else e.push(pick(rhsVars));
    }
    return e;
  });
  return { lhs, rhs };
}
