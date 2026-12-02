import { area2, edgeKey, heightAt, sides, Terrain } from './mesh';

/**
 * Builds a Nanite-style cluster hierarchy for a terrain:
 *   1. cut the full mesh into clusters of about `clusterSize` triangles;
 *   2. group neighbouring clusters (about `groupSize` per group), preferring
 *      clusters that share long borders;
 *   3. merge each group, lock the vertices on its outer border, and simplify
 *      the inside to half the triangles by collapsing edges;
 *   4. split the simplified group back into clusters: the next level.
 * Repeat until one cluster is left. Each group records the error its
 * simplification introduced (here, the largest height difference from the
 * original terrain) and a bounding sphere, which the runtime uses to choose
 * a level per region.
 */

export interface Cluster {
  id: number;
  level: number;
  /** Vertex indices, three per triangle. */
  tris: Uint32Array;
  /** Original vertices that lie inside this cluster but are no longer corners of it. */
  hidden: Uint32Array;
  /** The group whose simplification produced this cluster (-1 for level 0). */
  group: number;
  /** The group that consumes this cluster to make the next level (-1 for the top). */
  parent: number;
  center: [number, number, number];
  radius: number;
}

export interface Group {
  id: number;
  /** Level of the clusters going in; the outputs are at level + 1. */
  level: number;
  children: number[];
  outputs: number[];
  /** Height error of this group's result, never smaller than any child's. */
  error: number;
  /** Error added by this group's own simplification step. */
  ownError: number;
  /** Bounding sphere enclosing the group and every group below it. */
  center: [number, number, number];
  radius: number;
  /** Vertices that were not allowed to move (the group's shared border). */
  locked: Uint32Array;
  /** Edges on the group's outer border (pairs of vertex indices). */
  border: Uint32Array;
  trisIn: number;
  trisOut: number;
}

/**
 * - `dag`: the Nanite way: group neighbouring clusters, lock the group's border,
 *   simplify, re-split. Groups change from level to level, so old borders get simplified.
 * - `chunks`: classic chunked LOD: every cluster is simplified on its own, borders free. Cracks.
 * - `locked-chunks`: every cluster on its own with its border locked. No cracks, but the
 *   borders can never simplify, so the triangle count stalls.
 */
export type BuildMode = 'dag' | 'chunks' | 'locked-chunks';

export interface BuildOptions {
  clusterSize: number;
  groupSize: number;
  mode: BuildMode;
}

export interface Dag {
  mesh: Terrain;
  opts: BuildOptions;
  clusters: Cluster[];
  groups: Group[];
  /** Cluster ids per level, level 0 first. */
  levels: number[][];
}

export const DEFAULT_BUILD: BuildOptions = { clusterSize: 32, groupSize: 4, mode: 'dag' };

// ------------------------------------------------------------ clustering

function triCentroids(pos: Float64Array, tris: Uint32Array): Float64Array {
  const m = tris.length / 3, c = new Float64Array(m * 2);
  for (let t = 0; t < m; t++) {
    const a = tris[t * 3], b = tris[t * 3 + 1], d = tris[t * 3 + 2];
    c[t * 2] = (pos[a * 3] + pos[b * 3] + pos[d * 3]) / 3;
    c[t * 2 + 1] = (pos[a * 3 + 1] + pos[b * 3 + 1] + pos[d * 3 + 1]) / 3;
  }
  return c;
}

function triAdjacency(tris: Uint32Array): number[][] {
  const m = tris.length / 3;
  const byEdge = new Map<number, number>();
  const adj: number[][] = Array.from({ length: m }, () => []);
  for (let t = 0; t < m; t++) for (let k = 0; k < 3; k++) {
    const key = edgeKey(tris[t * 3 + k], tris[t * 3 + ((k + 1) % 3)]);
    const o = byEdge.get(key);
    if (o === undefined) byEdge.set(key, t); else { adj[t].push(o); adj[o].push(t); }
  }
  return adj;
}

/**
 * Splits triangles into compact, connected clusters of about `size` by region
 * growing: start from a triangle on the edge of what's left, then keep adding
 * the neighbouring triangle closest to the cluster's centre.
 */
export function clusterTriangles(pos: Float64Array, tris: Uint32Array, size: number): Uint32Array[] {
  const m = tris.length / 3;
  if (m === 0) return [];
  const k = Math.ceil(m / size), target = Math.ceil(m / k);
  const cen = triCentroids(pos, tris);
  const adj = triAdjacency(tris);
  const owner = new Int32Array(m).fill(-1);
  const out: number[][] = [];
  let left = m;
  while (left > 0) {
    // Seed: the unassigned triangle with the fewest unassigned neighbours, leftmost-lowest on ties.
    let seed = -1, best = Infinity;
    for (let t = 0; t < m; t++) {
      if (owner[t] >= 0) continue;
      const free = adj[t].reduce((s, o) => s + (owner[o] < 0 ? 1 : 0), 0);
      const score = free * 10 + cen[t * 2] + cen[t * 2 + 1] * 0.5;
      if (score < best) { best = score; seed = t; }
    }
    const id = out.length, members: number[] = [];
    let sx = 0, sy = 0;
    const frontier = new Set<number>([seed]);
    while (members.length < target && frontier.size) {
      let pick = -1, pd = Infinity;
      const mx = members.length ? sx / members.length : cen[seed * 2], my = members.length ? sy / members.length : cen[seed * 2 + 1];
      for (const t of frontier) {
        const dx = cen[t * 2] - mx, dy = cen[t * 2 + 1] - my, d = dx * dx + dy * dy;
        if (d < pd) { pd = d; pick = t; }
      }
      frontier.delete(pick);
      owner[pick] = id; members.push(pick); left--;
      sx += cen[pick * 2]; sy += cen[pick * 2 + 1];
      for (const o of adj[pick]) if (owner[o] < 0) frontier.add(o);
    }
    out.push(members);
  }
  // Fold tiny leftover fragments into the neighbour they share most edges with.
  for (let id = 0; id < out.length; id++) {
    const members = out[id];
    if (members.length === 0 || members.length >= target / 3) continue;
    const votes = new Map<number, number>();
    for (const t of members) for (const o of adj[t]) if (owner[o] !== id) votes.set(owner[o], (votes.get(owner[o]) ?? 0) + 1);
    let into = -1, v = 0;
    for (const [c, n] of votes) if (n > v) { v = n; into = c; }
    if (into < 0) continue;
    for (const t of members) { owner[t] = into; out[into].push(t); }
    out[id] = [];
  }
  return out.filter((c) => c.length).map((members) => {
    const r = new Uint32Array(members.length * 3);
    members.forEach((t, i) => r.set(tris.subarray(t * 3, t * 3 + 3), i * 3));
    return r;
  });
}

/** Groups clusters (by index into `list`) into sets of about `size` neighbours, favouring long shared borders. */
export function groupClusters(list: Uint32Array[], centers: [number, number][], size: number): number[][] {
  const n = list.length;
  const owner = new Map<number, number>();
  const weight: Map<number, number>[] = Array.from({ length: n }, () => new Map());
  list.forEach((tris, c) => {
    for (let i = 0; i < tris.length; i += 3) for (let k = 0; k < 3; k++) {
      const key = edgeKey(tris[i + k], tris[i + ((k + 1) % 3)]);
      const o = owner.get(key);
      if (o === undefined) owner.set(key, c);
      else if (o !== c) { weight[c].set(o, (weight[c].get(o) ?? 0) + 1); weight[o].set(c, (weight[o].get(c) ?? 0) + 1); }
    }
  });
  const group = new Int32Array(n).fill(-1);
  const groups: number[][] = [];
  let left = n;
  while (left > 0) {
    let seed = -1, best = Infinity;
    for (let c = 0; c < n; c++) {
      if (group[c] >= 0) continue;
      let free = 0;
      for (const o of weight[c].keys()) if (group[o] < 0) free++;
      const score = free * 10 + centers[c][0] + centers[c][1] * 0.5;
      if (score < best) { best = score; seed = c; }
    }
    const id = groups.length, members = [seed];
    group[seed] = id; left--;
    while (members.length < size) {
      let pick = -1, pw = 0, pd = Infinity;
      const mx = members.reduce((s, c) => s + centers[c][0], 0) / members.length;
      const my = members.reduce((s, c) => s + centers[c][1], 0) / members.length;
      for (const m of members) for (const [o] of weight[m]) {
        if (group[o] >= 0) continue;
        let w = 0;
        for (const mm of members) w += weight[mm].get(o) ?? 0;
        const d = (centers[o][0] - mx) ** 2 + (centers[o][1] - my) ** 2;
        if (w > pw || (w === pw && d < pd)) { pw = w; pd = d; pick = o; }
      }
      if (pick < 0) break;
      group[pick] = id; members.push(pick); left--;
    }
    groups.push(members);
  }
  // A lonely cluster joins the neighbouring group it shares the longest border with.
  for (let g = 0; g < groups.length; g++) {
    if (groups[g].length !== 1 || n <= 1) continue;
    const c = groups[g][0];
    let into = -1, w = 0;
    for (const [o, ww] of weight[c]) if (group[o] !== g && ww > w) { w = ww; into = group[o]; }
    if (into < 0) continue;
    groups[into].push(c); group[c] = into; groups[g] = [];
  }
  return groups.filter((g) => g.length);
}

// ---------------------------------------------------------- simplification

export interface SimplifyResult {
  tris: Uint32Array;
  /** Largest height difference between any hidden original vertex and the simplified surface. */
  error: number;
  /** Hidden vertices with the triangle (index into tris / 3) they ended up in; -1 if outside (a crack). */
  hidden: { v: number; tri: number }[];
}

/**
 * Simplifies a patch of triangles to about `target` triangles by collapsing
 * edges: a vertex v slides onto a neighbour u, the two triangles that shared
 * the edge vanish and the rest of v's fan is reattached to u. Locked vertices
 * never move. Vertices on the square's outer edge may only slide along it.
 * Each step picks the collapse that changes heights the least.
 */
export function simplifyPatch(pos: Float64Array, tris: Uint32Array, locked: Set<number>, target: number, hiddenIn: Iterable<number> = []): SimplifyResult {
  const T: number[][] = [];
  for (let i = 0; i < tris.length; i += 3) T.push([tris[i], tris[i + 1], tris[i + 2]]);
  const alive = T.map(() => true);
  const fan = new Map<number, Set<number>>();
  T.forEach((t, i) => t.forEach((v) => { let s = fan.get(v); if (!s) fan.set(v, (s = new Set())); s.add(i); }));
  // Points to keep honest: each hidden original vertex lives in one current triangle.
  const bucket: number[][] = T.map(() => []);
  const place = (v: number, cands: Iterable<number>): boolean => {
    for (const t of cands) {
      if (!alive[t]) continue;
      const [a, b, c] = T[t];
      if (!Number.isNaN(heightAt(pos, a, b, c, pos[v * 3], pos[v * 3 + 1]))) { bucket[t].push(v); return true; }
    }
    return false;
  };
  const allTris = () => T.map((_, i) => i);
  const lost: number[] = [];
  for (const v of hiddenIn) if (!place(v, allTris())) lost.push(v);

  let count = T.length;
  const deviation = (v: number, tri: number[]) => {
    const z = heightAt(pos, tri[0], tri[1], tri[2], pos[v * 3], pos[v * 3 + 1]);
    return Number.isNaN(z) ? NaN : Math.abs(z - pos[v * 3 + 2]);
  };
  const planeDeviation = (v: number, list: number[][]) => {
    let best = Infinity, e = 0;
    const x = pos[v * 3], y = pos[v * 3 + 1];
    for (const t of list) {
      const cx = (pos[t[0] * 3] + pos[t[1] * 3] + pos[t[2] * 3]) / 3, cy = (pos[t[0] * 3 + 1] + pos[t[1] * 3 + 1] + pos[t[2] * 3 + 1]) / 3;
      const d = (cx - x) ** 2 + (cy - y) ** 2;
      if (d < best) { best = d; e = Math.abs(heightAt(pos, t[0], t[1], t[2], x, y, true) - pos[v * 3 + 2]); }
    }
    return e;
  };
  const boundaryEdge = (a: number, b: number) => {
    let n = 0;
    for (const t of fan.get(a)!) if (alive[t] && T[t].includes(b)) n++;
    return n === 1;
  };
  const neighbours = (v: number) => {
    const s = new Set<number>();
    for (const t of fan.get(v)!) if (alive[t]) for (const x of T[t]) if (x !== v) s.add(x);
    return s;
  };

  /** Cost of collapsing v onto u, or Infinity if the collapse would fold or tear the mesh. */
  const cost = (v: number, u: number): number => {
    const sv = sides(pos, v);
    if (sv) {
      // Corners never move; edge vertices only slide along their own side.
      if ((sv & (sv - 1)) !== 0) return Infinity;
      if (!(sides(pos, u) & sv) || !boundaryEdge(v, u)) return Infinity;
    } else if (outlineV.has(v) && !boundaryEdge(v, u)) {
      // A free (unlocked) border vertex may only slide along the border, not fold the patch inwards.
      return Infinity;
    }
    // Link condition: v and u may only share the neighbours across their common triangles.
    const nv = neighbours(v), nu = neighbours(u);
    let shared = 0, common = 0;
    for (const t of fan.get(v)!) if (alive[t] && T[t].includes(u)) shared++;
    for (const x of nv) if (nu.has(x)) common++;
    if (common !== shared) return Infinity;
    // No triangle of v's fan may flip or collapse to a sliver.
    const moved: number[][] = [];
    for (const t of fan.get(v)!) {
      if (!alive[t] || T[t].includes(u)) continue;
      const nt = T[t].map((x) => (x === v ? u : x));
      if (area2(pos, nt[0], nt[1], nt[2]) <= 1e-9) return Infinity;
      moved.push(nt);
    }
    if (!moved.length) return Infinity;
    // Height error at v and at every hidden vertex in v's fan, measured on the new triangles.
    let err = 0;
    const pts = [v];
    for (const t of fan.get(v)!) if (alive[t]) pts.push(...bucket[t]);
    for (const p of pts) {
      let e = NaN;
      for (const nt of moved) { e = deviation(p, nt); if (!Number.isNaN(e)) break; }
      // A point the patch no longer covers (its free border moved): judge it by the nearest triangle's plane.
      if (Number.isNaN(e)) e = planeDeviation(p, moved);
      err = Math.max(err, e);
    }
    const len = Math.hypot(pos[v * 3] - pos[u * 3], pos[v * 3 + 1] - pos[u * 3 + 1]);
    // Prefer short edges when errors tie, so flat areas simplify evenly.
    return err + 1e-4 * len;
  };

  const verts = [...fan.keys()].filter((v) => !locked.has(v));
  // Vertices on the patch's outline stay on it (collapses never create new border vertices).
  const outlineV = new Set(outline(tris));
  const gone = new Set<number>();
  while (count > target) {
    let bv = -1, bu = -1, bc = Infinity;
    for (const v of verts) {
      if (gone.has(v)) continue;
      for (const u of neighbours(v)) {
        const c = cost(v, u);
        if (c < bc) { bc = c; bv = v; bu = u; }
      }
    }
    if (bv < 0) break;
    // Apply v → u.
    const affected = [...fan.get(bv)!].filter((t) => alive[t]);
    const homeless: number[] = [bv];
    for (const t of affected) { homeless.push(...bucket[t]); bucket[t] = []; }
    for (const t of affected) {
      if (T[t].includes(bu)) { alive[t] = false; count--; continue; }
      T[t] = T[t].map((x) => (x === bv ? bu : x));
      fan.get(bu)!.add(t);
    }
    fan.get(bv)!.clear();
    gone.add(bv);
    const survivors = affected.filter((t) => alive[t]);
    for (const p of homeless) if (!place(p, survivors) && !place(p, allTris())) lost.push(p);
  }

  const out: number[] = [];
  const index = new Int32Array(T.length).fill(-1);
  T.forEach((t, i) => { if (alive[i]) { index[i] = out.length / 3; out.push(...t); } });
  const hidden: { v: number; tri: number }[] = [];
  let error = 0;
  T.forEach((t, i) => {
    if (!alive[i]) return;
    for (const v of bucket[i]) {
      hidden.push({ v, tri: index[i] });
      const e = deviation(v, t);
      if (!Number.isNaN(e)) error = Math.max(error, e);
    }
  });
  const finalTris = T.filter((_, i) => alive[i]);
  for (const v of lost) { hidden.push({ v, tri: -1 }); if (finalTris.length) error = Math.max(error, planeDeviation(v, finalTris)); }
  return { tris: new Uint32Array(out), error, hidden };
}

// ------------------------------------------------------------------- DAG

function sphereOf(pos: Float64Array, tris: Uint32Array): { center: [number, number, number]; radius: number } {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const v of tris) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], pos[v * 3 + k]); hi[k] = Math.max(hi[k], pos[v * 3 + k]); }
  const center: [number, number, number] = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  let r = 0;
  for (const v of tris) r = Math.max(r, Math.hypot(pos[v * 3] - center[0], pos[v * 3 + 1] - center[1], pos[v * 3 + 2] - center[2]));
  return { center, radius: r };
}

/** Edges used by exactly one triangle of the patch: its outline. */
export function outline(tris: Uint32Array): Uint32Array {
  const seen = new Map<number, [number, number] | null>();
  for (let i = 0; i < tris.length; i += 3) for (let k = 0; k < 3; k++) {
    const a = tris[i + k], b = tris[i + ((k + 1) % 3)], key = edgeKey(a, b);
    seen.set(key, seen.has(key) ? null : [a, b]);
  }
  const out: number[] = [];
  for (const e of seen.values()) if (e) out.push(e[0], e[1]);
  return new Uint32Array(out);
}

export function buildDag(mesh: Terrain, opts: BuildOptions = DEFAULT_BUILD): Dag {
  const { pos } = mesh;
  const clusters: Cluster[] = [];
  const groups: Group[] = [];
  const levels: number[][] = [];
  const addCluster = (tris: Uint32Array, hidden: number[], level: number, group: number): number => {
    const s = sphereOf(pos, tris);
    clusters.push({ id: clusters.length, level, tris, hidden: new Uint32Array(hidden), group, parent: -1, ...s });
    return clusters.length - 1;
  };

  levels.push(clusterTriangles(pos, mesh.tris, opts.clusterSize).map((t) => addCluster(t, [], 0, -1)));

  for (let level = 0; level < 24; level++) {
    const ids = levels[level];
    if (ids.length <= 1) break;
    const list = ids.map((id) => clusters[id].tris);
    const centers = ids.map((id) => [clusters[id].center[0], clusters[id].center[1]] as [number, number]);
    const chunks = opts.mode !== 'dag';
    const parts = chunks ? ids.map((_, i) => [i]) : groupClusters(list, centers, opts.groupSize);
    const next: number[] = [];
    let before = 0, after = 0;
    for (const part of parts) {
      const children = part.map((i) => ids[i]);
      const merged = new Uint32Array(children.reduce((s, c) => s + clusters[c].tris.length, 0));
      let o = 0;
      for (const c of children) { merged.set(clusters[c].tris, o); o += clusters[c].tris.length; }
      const border = outline(merged);
      const locked = new Set<number>();
      if (opts.mode !== 'chunks') {
        for (let i = 0; i < border.length; i += 2) {
          const a = border[i], b = border[i + 1];
          // Edges on the square's outside have no neighbour to crack against; the rest are shared.
          if (sides(pos, a) & sides(pos, b)) continue;
          locked.add(a); locked.add(b);
        }
      }
      const hiddenIn = children.flatMap((c) => [...clusters[c].hidden]);
      const target = Math.max(1, Math.floor(merged.length / 3 / 2));
      const res = simplifyPatch(pos, merged, locked, target, hiddenIn);
      // A lone chunk that can't shrink any more is the top of its chain.
      if (chunks && res.tris.length >= merged.length) continue;
      const childErr = Math.max(0, ...children.map((c) => (clusters[c].group >= 0 ? groups[clusters[c].group].error : 0)));
      const sph = sphereOf(pos, merged);
      for (const c of children) {
        const g = clusters[c].group;
        if (g < 0) continue;
        const cg = groups[g];
        sph.radius = Math.max(sph.radius, Math.hypot(cg.center[0] - sph.center[0], cg.center[1] - sph.center[1], cg.center[2] - sph.center[2]) + cg.radius);
      }
      const gid = groups.length;
      groups.push({
        id: gid, level, children, outputs: [], error: Math.max(res.error, childErr), ownError: res.error,
        center: sph.center, radius: sph.radius, locked: new Uint32Array(locked), border,
        trisIn: merged.length / 3, trisOut: res.tris.length / 3,
      });
      for (const c of children) clusters[c].parent = gid;
      // Re-split the simplified patch, and hand each new cluster the hidden vertices that fell inside it.
      const pieces = chunks ? [res.tris] : clusterTriangles(pos, res.tris, opts.clusterSize);
      const triOwner = new Map<string, number>();
      pieces.forEach((p, pi) => { for (let i = 0; i < p.length; i += 3) triOwner.set(`${p[i]},${p[i + 1]},${p[i + 2]}`, pi); });
      const hiddenFor: number[][] = pieces.map(() => []);
      for (const hv of res.hidden) {
        if (hv.tri < 0) continue;
        const t = res.tris.subarray(hv.tri * 3, hv.tri * 3 + 3);
        const pi = triOwner.get(`${t[0]},${t[1]},${t[2]}`);
        if (pi !== undefined) hiddenFor[pi].push(hv.v);
      }
      pieces.forEach((p, pi) => {
        const id = addCluster(p, hiddenFor[pi], level + 1, gid);
        groups[gid].outputs.push(id);
        next.push(id);
      });
      before += merged.length / 3; after += res.tris.length / 3;
    }
    if (!next.length) break;
    levels.push(next);
    // Stop if a whole level failed to simplify: nothing more can be removed.
    if (after >= before) break;
  }
  return { mesh, opts, clusters, groups, levels };
}

// ------------------------------------------------------------ runtime cut

export interface Camera { x: number; y: number; z: number }

/** Pixels per world unit at distance 1 for a 1080-pixel-tall screen with a 60° field of view. */
export const K_1080 = 540 / Math.tan(Math.PI / 6);

/**
 * How many pixels an error of `err` world units spans when seen from `cam`,
 * if it sits anywhere inside the sphere. `k` is pixels per unit at distance 1.
 */
export function projectedError(err: number, center: [number, number, number], radius: number, cam: Camera, k: number): number {
  if (err <= 0) return 0;
  const d = Math.hypot(center[0] - cam.x, center[1] - cam.y, center[2] - cam.z) - radius;
  return d <= 1e-6 ? Infinity : (err * k) / d;
}

/**
 * The cut through the DAG: a cluster is drawn when its own group's error is
 * small enough on screen but the error of the group that would replace it is
 * not. Both tests use group-wide values, so all siblings decide together and
 * the cut never leaves a crack.
 */
export function selectCut(dag: Dag, cam: Camera, k: number, threshold: number): number[] {
  const groupProj = dag.groups.map((g) => projectedError(g.error, g.center, g.radius, cam, k));
  const out: number[] = [];
  for (const c of dag.clusters) {
    const self = c.group < 0 ? 0 : groupProj[c.group];
    const parent = c.parent < 0 ? Infinity : groupProj[c.parent];
    if (self <= threshold && parent > threshold) out.push(c.id);
  }
  return out;
}

/** Every cluster of one level, plus the tops of chains that end below it, so the whole terrain is covered. */
export function levelCut(dag: Dag, level: number): number[] {
  return dag.clusters.filter((c) => c.level === level || (c.level < level && c.parent < 0)).map((c) => c.id);
}

/** Edges used once in a set of clusters that aren't on the outside of the square: cracks (or T-junctions). */
export function crackEdges(dag: Dag, ids: number[]): [number, number][] {
  const count = new Map<number, [number, number, number]>();
  for (const id of ids) {
    const t = dag.clusters[id].tris;
    for (let i = 0; i < t.length; i += 3) for (let k = 0; k < 3; k++) {
      const a = t[i + k], b = t[i + ((k + 1) % 3)], key = edgeKey(a, b);
      const e = count.get(key);
      if (e) e[2]++; else count.set(key, [a, b, 1]);
    }
  }
  const out: [number, number][] = [];
  for (const [a, b, n] of count.values()) if (n === 1 && !(sides(dag.mesh.pos, a) & sides(dag.mesh.pos, b))) out.push([a, b]);
  return out;
}
