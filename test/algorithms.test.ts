import { describe, expect, it } from 'vitest';
import { makeTerrain } from '../src/categories/lod/mesh';
import { buildDag, crackEdges, levelCut, selectCut, K_1080 } from '../src/categories/lod/build';
import { cellsAlong, DEFAULT_PARAMS, GRID, movingSegmentHit, reflect, segmentHit, World } from '../src/categories/ccd/model';

describe('cluster LOD', () => {
  const dag = buildDag(makeTerrain(24, 2), { clusterSize: 32, groupSize: 4, mode: 'dag' });

  it('simplifies down to a single cluster, roughly halving each level', () => {
    expect(dag.levels[dag.levels.length - 1]).toHaveLength(1);
    const tris = dag.levels.map((ids) => ids.reduce((a, c) => a + dag.clusters[c].tris.length / 3, 0));
    expect(tris[0]).toBe(24 * 24 * 2);
    for (let i = 1; i < tris.length; i++) expect(tris[i]).toBeLessThan(tris[i - 1] * 0.75);
  });

  it('keeps errors and bounding spheres monotonic up the DAG', () => {
    for (const g of dag.groups) for (const c of g.children) {
      const below = dag.clusters[c].group;
      if (below < 0) continue;
      const b = dag.groups[below];
      expect(g.error).toBeGreaterThanOrEqual(b.error);
      const d = Math.hypot(g.center[0] - b.center[0], g.center[1] - b.center[1], g.center[2] - b.center[2]);
      expect(d + b.radius).toBeLessThanOrEqual(g.radius + 1e-9);
    }
  });

  it('every cut and every level covers the terrain without cracks', () => {
    const area = (ids: number[]) => ids.reduce((a, id) => {
      const t = dag.clusters[id].tris, p = dag.mesh.pos;
      for (let i = 0; i < t.length; i += 3) a += Math.abs((p[t[i + 1] * 3] - p[t[i] * 3]) * (p[t[i + 2] * 3 + 1] - p[t[i] * 3 + 1]) - (p[t[i + 1] * 3 + 1] - p[t[i] * 3 + 1]) * (p[t[i + 2] * 3] - p[t[i] * 3])) / 2;
      return a;
    }, 0);
    for (const cam of [{ x: 0, y: 0, z: 0.1 }, { x: 0.5, y: 0.5, z: 0.05 }, { x: 2, y: -1, z: 1 }]) {
      for (const px of [0.3, 1, 4, 30]) {
        const cut = selectCut(dag, cam, K_1080, px);
        expect(crackEdges(dag, cut)).toEqual([]);
        expect(area(cut)).toBeCloseTo(1, 9);
      }
    }
    for (let lv = 0; lv < dag.levels.length; lv++) expect(crackEdges(dag, levelCut(dag, lv))).toEqual([]);
  });

  it('separate chunks with free borders crack, locked ones stall', () => {
    const free = buildDag(makeTerrain(24, 2), { clusterSize: 32, groupSize: 4, mode: 'chunks' });
    expect(crackEdges(free, levelCut(free, 2)).length).toBeGreaterThan(0);
    const locked = buildDag(makeTerrain(24, 2), { clusterSize: 32, groupSize: 4, mode: 'locked-chunks' });
    expect(crackEdges(locked, levelCut(locked, locked.levels.length - 1))).toEqual([]);
    const top = levelCut(locked, locked.levels.length - 1).reduce((a, c) => a + locked.clusters[c].tris.length / 3, 0);
    expect(top).toBeGreaterThan(24 * 24 * 2 / 4);
  });
});

describe('swept collisions', () => {
  it('finds t and s with two cross products', () => {
    expect(segmentHit(0, 0, 2, 0, 1, -1, 1, 1)).toEqual({ t: 0.5, s: 0.5 });
    expect(segmentHit(0, 0, 0.9, 0, 1, -1, 1, 1)).toBeNull();
    expect(segmentHit(0, 0, 1, 0, 0, 1, 1, 1)).toBeNull(); // parallel
  });

  it('catches a wall sweeping over a still point', () => {
    const hit = movingSegmentHit(0.5, 0, 0.5, 0, 0, -1, 0, 1, 1, -1, 1, 1);
    expect(hit!.t).toBeCloseTo(0.5);
    expect(segmentHit(0.5, 0, 0.5, 0, 1, -1, 1, 1)).toBeNull();
  });

  it('reflects with bounce', () => {
    expect(reflect(1, -1, 0, 1, 1)).toEqual([1, 1]);
    expect(reflect(1, -1, 0, 1, 0)).toEqual([1, 0]);
  });

  it('walks the grid cells along a step', () => {
    const cells = cellsAlong(0.01, 0.01, 0.99, 0.01);
    expect(cells).toHaveLength(GRID);
    expect(new Set(cells).size).toBe(GRID);
  });

  it('fast particles tunnel with the discrete test but not with the swept one', () => {
    const p = { ...DEFAULT_PARAMS, hz: 30, speed: 2.5 };
    const disc = new World('discrete', p, 3), swept = new World('swept-moving', { ...p, spin: 0 }, 3);
    for (let i = 0; i < 300; i++) { disc.step(); swept.step(); }
    expect(disc.leaks).toBeGreaterThan(20);
    expect(swept.leaks).toBe(0);
  });
});
