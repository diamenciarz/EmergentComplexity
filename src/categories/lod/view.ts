import { field, h, select, toast } from '../../ui/dom';
import { replaceQuery } from '../../router';
import { guideBox } from '../../learn/guide';
import { attachFocus } from '../../ui/focus';
import { Player } from '../../ui/player';
import { cssVar, hslToRgb, pane } from '../../ui/pane';
import { BuildMode, buildDag, Camera, crackEdges, Dag, K_1080, levelCut, projectedError, selectCut } from './build';
import { edgeKey, HEIGHT, makeTerrain } from './mesh';


type Colour = 'cluster' | 'level' | 'height' | 'error';

interface State {
  n: number;
  seed: number;
  cs: number;
  mode: BuildMode;
  px: number;
  colour: Colour;
  wire: boolean;
  level: number; // -1: automatic
  freeze: boolean;
  cam: Camera & { yaw: number; pitch: number };
}

const MODES: [BuildMode, string][] = [
  ['dag', 'Cluster DAG (Nanite)'],
  ['chunks', 'Separate chunks, free borders'],
  ['locked-chunks', 'Separate chunks, locked borders'],
];

const MODE_NOTE: Record<BuildMode, string> = {
  dag: 'Neighbouring clusters are grouped, the group’s outer border is locked, and the inside is simplified and re-split. Groups change every level, so last level’s locked borders end up inside a group and get simplified too.',
  chunks: 'Each cluster is simplified on its own with nothing locked. Neighbours move their shared border differently, so gaps (red) open between them: cracks.',
  'locked-chunks': 'Each cluster is simplified on its own, but its border is locked. No cracks, but the borders can never be simplified, so the triangle count stalls.',
};

const LEVEL_RGB: [number, number, number][] = [
  [239, 68, 68], [234, 179, 8], [34, 197, 94], [59, 130, 246], [168, 85, 247], [20, 184, 166],
  [236, 72, 153], [249, 115, 22], [132, 204, 22], [99, 102, 241], [120, 113, 108], [163, 163, 163],
];

const clusterRgb = (id: number) => hslToRgb((id * 137.508) % 360, 0.55, 0.58);

function heightRgb(z: number): [number, number, number] {
  const t = z / HEIGHT;
  if (t < 0.02) return [70, 130, 180];
  const stops: [number, [number, number, number]][] = [[0, [96, 160, 90]], [0.35, [150, 170, 90]], [0.6, [150, 120, 80]], [0.85, [180, 170, 160]], [1, [245, 245, 245]]];
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const [t0, c0] = stops[i - 1], [t1, c1] = stops[i], f = (t - t0) / (t1 - t0);
      return [c0[0] + (c1[0] - c0[0]) * f, c0[1] + (c1[1] - c0[1]) * f, c0[2] + (c1[2] - c0[2]) * f];
    }
  }
  return stops[stops.length - 1][1];
}

/** Hilbert curve index of a point in [0,1]², for laying out level 0 so that neighbours sit together. */
function hilbert(x: number, y: number, order = 8): number {
  const n = 1 << order;
  let xi = Math.min(n - 1, Math.floor(x * n)), yi = Math.min(n - 1, Math.floor(y * n)), d = 0;
  for (let s = n >> 1; s > 0; s >>= 1) {
    const rx = (xi & s) > 0 ? 1 : 0, ry = (yi & s) > 0 ? 1 : 0;
    d += s * s * ((3 * rx) ^ ry);
    if (ry === 0) { if (rx === 1) { xi = n - 1 - xi; yi = n - 1 - yi; } const t = xi; xi = yi; yi = t; }
  }
  return d;
}

const fmtN = (v: number) => v.toLocaleString();
const fmtPx = (v: number) => (v === Infinity ? '∞' : v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2));

function stateFromQuery(q: URLSearchParams): State {
  const num = (k: string, d: number, lo: number, hi: number) => { const v = Number(q.get(k)); return q.has(k) && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
  const mode = (q.get('mode') as BuildMode) ?? 'dag';
  return {
    n: [24, 32, 40, 48, 64].includes(num('n', 40, 8, 64)) ? num('n', 40, 8, 64) : 40,
    seed: Math.round(num('seed', 1, 0, 1e9)),
    cs: [16, 32, 64].includes(num('cs', 32, 16, 64)) ? num('cs', 32, 16, 64) : 32,
    mode: MODES.some(([m]) => m === mode) ? mode : 'dag',
    px: num('px', 3, 0.1, 200),
    colour: 'level', wire: true, level: -1, freeze: false,
    cam: { x: -0.06, y: -0.06, z: 0.3, yaw: Math.PI / 4, pitch: -0.4 },
  };
}

export function mountLodExplorer(root: HTMLElement, q: URLSearchParams): () => void {
  const s = stateFromQuery(q);
  let dag: Dag | null = null;
  let cut: number[] = [];
  let cutSet = new Set<number>();
  let cracks: [number, number][] = [];
  let frozenCam: Camera | null = null;
  let hover = -1, selected = -1;
  let buildMs = 0;
  let tab: 'cut' | 'build' = q.get('tab') === 'build' ? 'build' : 'cut';
  let layout: { x: Float64Array; groupX: Float64Array } | null = null;

  // ------------------------------------------------------------ panes
  let raf = 0;
  const redraw = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; drawAll(); }); };
  const mapPane = pane('Top view', 'lod-map', redraw);
  const camPane = pane('Camera view', 'lod-cam', redraw, h('span', { class: 'pane-hint' }, 'drag to look · arrows to fly · Q/E up/down'));
  const dagPane = pane('Hierarchy (DAG): level 0 at the bottom', 'lod-dag', redraw);
  const grid = h('div', { class: 'canvas-wrap lod-grid' }, mapPane.el, camPane.el, dagPane.el);

  const stats = h('div', { class: 'stats' });
  const busy = h('div', { class: 'busy', hidden: true }, 'Building hierarchy…');
  grid.append(busy);
  const info = h('div', { class: 'lod-info small' });
  const stageNote = h('div', { class: 'lod-stage-note' });

  // ------------------------------------------------------------ controls
  const pxOut = h('output', {});
  const pxIn = h('input', { type: 'range', min: '-1', max: '2', step: '0.01', value: String(Math.log10(s.px)), class: 'wide' });
  pxIn.addEventListener('input', () => { s.px = Math.round(10 ** Number(pxIn.value) * 100) / 100; update(); syncUrl(); });
  const hIn = h('input', { type: 'range', min: '0.02', max: '2', step: '0.005', value: String(s.cam.z), class: 'wide' });
  hIn.addEventListener('input', () => { s.cam.z = Number(hIn.value); update(); });
  const levelSel = h('select', {});
  levelSel.addEventListener('change', () => { s.level = Number(levelSel.value); update(); });
  const freezeIn = h('input', { type: 'checkbox' });
  freezeIn.addEventListener('change', () => { s.freeze = freezeIn.checked; frozenCam = s.freeze ? { ...s.cam } : null; update(); });
  const wireIn = h('input', { type: 'checkbox', checked: s.wire });
  wireIn.addEventListener('change', () => { s.wire = wireIn.checked; redraw(); });
  const modeNote = h('small', { class: 'hint' });

  const rebuild = () => {
    busy.hidden = false;
    modeNote.textContent = MODE_NOTE[s.mode];
    setTimeout(() => {
      const t0 = performance.now();
      dag = buildDag(makeTerrain(s.n, s.seed), { clusterSize: s.cs, groupSize: 4, mode: s.mode });
      buildMs = performance.now() - t0;
      layout = layoutDag(dag);
      hover = selected = -1;
      levelSel.replaceChildren(h('option', { value: '-1' }, 'Automatic (by screen error)'), ...dag.levels.map((l, i) => h('option', { value: String(i) }, `Level ${i} everywhere (${fmtN(l.length)} clusters)`)));
      if (s.level >= dag.levels.length) s.level = -1;
      levelSel.value = String(s.level);
      player.setTotal(Math.max(0, (dag.levels.length - 1) * 3), 0);
      busy.hidden = true;
      update();
    }, 20);
  };

  const player = new Player(() => { if (tab === 'build') { update(); } }, 'stage');
  const tabBtns = {
    cut: h('button', { class: 'btn', onclick: () => setTab('cut') }, 'Pick detail by distance'),
    build: h('button', { class: 'btn', onclick: () => setTab('build') }, 'Watch it being built'),
  };
  const setTab = (t: 'cut' | 'build') => {
    tab = t;
    tabBtns.cut.classList.toggle('primary', t === 'cut');
    tabBtns.build.classList.toggle('primary', t === 'build');
    player.el.hidden = t !== 'build';
    cutControls.hidden = t !== 'cut';
    stageNote.hidden = t !== 'build';
    if (t === 'cut') player.pause();
    update();
    syncUrl();
  };

  const cutControls = h('section', {},
    h('h3', {}, 'Detail'),
    field(h('span', {}, 'Allowed error on screen: ', pxOut), pxIn, 'A cluster is good enough when its simplification error would cover fewer pixels than this, on a 1080p screen. Nanite aims for about 1 pixel; this terrain has only a few thousand triangles, so a few pixels shows the levels better.'),
    field('Camera height', hIn, 'Drag the camera (▲) on the top view; drag in the camera view to look around.'),
    field('Level', levelSel),
    h('label', { class: 'check' }, freezeIn, 'Freeze the choice (then fly close to see the coarse clusters)'),
  );

  const panel = h('aside', { class: 'panel' },
    guideBox({
      intro: 'A terrain is cut into small [[lod-cluster|clusters]] of triangles, then simplified again and again into a [[cluster-dag|hierarchy]]. Each frame, every region picks the coarsest clusters whose error would be smaller than a pixel from where the camera is. Near the camera you get fine triangles, far away coarse ones, inside one mesh, with no [[lod-crack|cracks]].',
      tries: [
        { label: 'Fly the camera low over the terrain and watch the levels shift (arrow keys)', href: '#/cluster-lod?px=3' },
        { label: 'Allow 20 pixels of error: big savings, visible pops', href: '#/cluster-lod?px=20' },
        { label: 'Simplify chunks separately and see the cracks', href: '#/cluster-lod?mode=chunks&px=2' },
        { label: 'Step through the build, level by level', href: '#/cluster-lod?tab=build' },
      ],
      learn: [{ label: 'Cluster LOD, the Nanite way', topic: 'cluster-lod' }],
    }),
    h('section', {}, h('div', { class: 'row' }, tabBtns.cut, tabBtns.build)),
    cutControls,
    h('section', {},
      h('h3', {}, 'Mesh and hierarchy'),
      field('Method', select(s.mode, MODES, (v) => { s.mode = v; rebuild(); syncUrl(); })),
      modeNote,
      field('Terrain grid', select(String(s.n), ['24', '32', '40', '48', '64'].map((v) => [v, `${v} × ${v} (${fmtN(Number(v) ** 2 * 2)} triangles)`] as [string, string]), (v) => { s.n = Number(v); rebuild(); syncUrl(); })),
      field('Cluster size', select(String(s.cs), [['16', '16 triangles'], ['32', '32 triangles'], ['64', '64 triangles']], (v) => { s.cs = Number(v); rebuild(); syncUrl(); }), 'Nanite uses 128; smaller clusters make the idea easier to see.'),
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => { s.seed = Math.floor(Math.random() * 100000); rebuild(); syncUrl(); } }, '🎲 New terrain'))),
    h('section', {},
      h('h3', {}, 'Display'),
      field('Colour by', select(s.colour, [['cluster', 'Cluster'], ['level', 'Level (Nanite debug view)'], ['error', 'Screen error vs allowed'], ['height', 'Height (plain terrain)']], (v) => { s.colour = v; redraw(); })),
      h('label', { class: 'check' }, wireIn, 'Show triangle edges')),
    h('section', {}, h('h3', {}, 'Hovered or clicked cluster'), info));

  const stage = h('div', { class: 'stage' },
    h('div', { class: 'stage-head' },
      h('div', {}, h('div', { class: 'crumbs' }, 'Algorithms › Graphics'), h('h2', {}, 'Cluster level of detail'), stats),
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => { syncUrl(); navigator.clipboard?.writeText(location.href); toast('Link copied'); } }, 'Copy link'))),
    player.el, stageNote, grid);
  const explorer = h('div', { class: 'explorer lod' }, panel, stage);
  root.append(explorer);
  const unfocus = attachFocus(explorer);

  let urlTimer = 0;
  const syncUrl = () => {
    window.clearTimeout(urlTimer);
    urlTimer = window.setTimeout(() => {
      const qq = new URLSearchParams();
      if (s.mode !== 'dag') qq.set('mode', s.mode);
      if (s.n !== 40) qq.set('n', String(s.n));
      if (s.cs !== 32) qq.set('cs', String(s.cs));
      if (s.seed !== 1) qq.set('seed', String(s.seed));
      qq.set('px', String(s.px));
      if (tab === 'build') qq.set('tab', 'build');
      replaceQuery('cluster-lod', qq);
    }, 200);
  };

  // ------------------------------------------------------------ state → cut

  /** Build walkthrough position: level, and phase 0 (clusters), 1 (grouped and locked), 2 (simplified and re-split). */
  const buildStage = () => {
    const t = player.current;
    return { level: Math.floor(t / 3), phase: t % 3 };
  };

  const update = () => {
    if (!dag) return;
    pxOut.textContent = `${fmtPx(s.px)} px`;
    if (tab === 'build') {
      const { level, phase } = buildStage();
      const lv = Math.min(dag.levels.length - 1, phase === 2 ? level + 1 : level);
      cut = dag.levels[lv] ?? [];
      // Chains that stopped early (separate-chunk modes) still cover their part of the terrain.
      if (s.mode !== 'dag') cut = levelCut(dag, lv);
    } else if (s.level >= 0) {
      cut = levelCut(dag, s.level);
    } else {
      cut = selectCut(dag, frozenCam ?? s.cam, K_1080, s.px);
    }
    cutSet = new Set(cut);
    cracks = crackEdges(dag, cut);
    const tris = cut.reduce((a, c) => a + dag!.clusters[c].tris.length / 3, 0);
    const total = dag.mesh.tris.length / 3;
    const lv = [...new Set(cut.map((c) => dag!.clusters[c].level))].sort((a, b) => a - b);
    stats.replaceChildren(
      h('span', {}, `Drawing ${fmtN(tris)} of ${fmtN(total)} triangles (${Math.round((100 * tris) / total)}%)`),
      h('span', {}, `${cut.length} clusters`),
      h('span', {}, lv.length ? `levels ${lv[0]}${lv.length > 1 ? `–${lv[lv.length - 1]}` : ''}` : ''),
      h('span', { class: cracks.length ? 'bad' : 'ok' }, cracks.length ? `${fmtN(cracks.length)} crack edges` : 'no cracks'),
      h('span', { class: 'muted' }, `hierarchy: ${dag.levels.length} levels, ${fmtN(dag.clusters.length)} clusters, ${fmtN(dag.groups.length)} groups, built in ${(buildMs / 1000).toFixed(2)} s`));
    if (tab === 'build') stageNote.replaceChildren(...buildText());
    showInfo();
    redraw();
  };

  const buildText = (): (Node | string)[] => {
    const d = dag!;
    const { level, phase } = buildStage();
    const top = d.levels.length - 1;
    const ids = d.levels[Math.min(level, top)];
    const tris = (list: number[]) => list.reduce((a, c) => a + d.clusters[c].tris.length / 3, 0);
    if (level >= top) return [h('strong', {}, `Level ${top}: the top. `), `${ids.length === 1 ? 'One cluster' : `${ids.length} clusters`}, ${fmtN(tris(ids))} triangles, stand in for all ${fmtN(d.mesh.tris.length / 3)}. Its error is the largest in the hierarchy, so it is only drawn when the terrain is far away.`];
    const gs = d.groups.filter((g) => g.level === level);
    const next = d.levels[level + 1] ?? [];
    const locked = gs.reduce((a, g) => a + g.locked.length, 0);
    const maxErr = Math.max(0, ...gs.map((g) => g.ownError));
    if (phase === 0) return [h('strong', {}, `Level ${level}: ${ids.length} clusters, ${fmtN(tris(ids))} triangles. `), level === 0 ? 'The full-detail terrain, cut into clusters of about ' + s.cs + ' neighbouring triangles each. Clusters are the unit everything else works with: they are grouped, simplified, chosen and drawn whole.' : 'These clusters came out of the last step. Notice their borders don’t line up with the groups of the step before: that is what lets old borders get simplified now.'];
    if (phase === 1) return s.mode === 'dag'
      ? [h('strong', {}, `Group: ${gs.length} groups of about 4 clusters. `), `Each group is a set of neighbouring clusters, picked so that they share as many edges as possible. The outline of every group (dark lines) is locked: its ${fmtN(locked)} vertices may not move, so whatever happens inside, the group still fits its neighbours exactly.`]
      : [h('strong', {}, 'No grouping. '), s.mode === 'chunks' ? 'Every cluster is simplified on its own, and nothing is locked.' : `Every cluster is simplified on its own with its outline locked (${fmtN(locked)} vertices).`];
    return [h('strong', {}, `Simplify and split: ${fmtN(tris(ids))} → ${fmtN(tris(next))} triangles, ${next.length} clusters at level ${level + 1}. `),
      s.mode === 'dag'
        ? `Inside each group, edges are collapsed one at a time (always the one that changes heights least) until half the triangles are left, then the group is split into new clusters. The worst height change at this step was ${(maxErr * 1000).toFixed(1)} thousandths of the terrain width; each group stores its error and a bounding sphere so the runtime can judge it from any distance.`
        : s.mode === 'chunks' ? 'Each cluster halved on its own. Look for red edges: neighbours no longer agree on where their shared border is.' : 'Each cluster halved where it could, but the locked outlines keep every border vertex, so progress slows and stops.'];
  };

  const showInfo = () => {
    const d = dag;
    const id = hover >= 0 ? hover : selected;
    if (!d || id < 0) { info.replaceChildren(h('span', { class: 'muted' }, 'Hover or click a cluster in any view.')); return; }
    const c = d.clusters[id];
    const cam = frozenCam ?? s.cam;
    const own = c.group >= 0 ? d.groups[c.group] : null;
    const par = c.parent >= 0 ? d.groups[c.parent] : null;
    const ownPx = own ? projectedError(own.error, own.center, own.radius, cam, K_1080) : 0;
    const parPx = par ? projectedError(par.error, par.center, par.radius, cam, K_1080) : Infinity;
    const drawn = cutSet.has(id);
    info.replaceChildren(
      h('div', {}, h('strong', {}, `Cluster ${id}`), ` · level ${c.level} · ${c.tris.length / 3} triangles`),
      h('div', {}, `Its own error: ${own ? `${(own.error * 1000).toFixed(2)}‰ → ${fmtPx(ownPx)} px on screen` : '0 (original triangles)'}`),
      h('div', {}, `Its parent’s error: ${par ? `${(par.error * 1000).toFixed(2)}‰ → ${fmtPx(parPx)} px` : 'none (top of the hierarchy)'}`),
      tab === 'cut' && s.level < 0 ? h('div', { class: drawn ? 'ok' : 'muted' }, drawn
        ? `Drawn: its own error ≤ ${fmtPx(s.px)} px and its parent’s is more.`
        : ownPx > s.px ? `Not drawn: too coarse here (${fmtPx(ownPx)} px > ${fmtPx(s.px)} px); its children are drawn instead.` : `Not drawn: its parent is already good enough (${fmtPx(parPx)} px ≤ ${fmtPx(s.px)} px).`) : '',
      h('div', { class: 'muted' }, own ? `Made by group ${own.id} from ${own.children.length} clusters (${own.trisIn} → ${own.trisOut} triangles).` : 'An original cluster.'));
  };

  // ------------------------------------------------------------ drawing

  const triColour = (cid: number, a: number, b: number, c: number, out: number[]): void => {
    const d = dag!, pos = d.mesh.pos;
    const cl = d.clusters[cid];
    let rgb: [number, number, number];
    if (tab === 'build' && buildStage().phase === 1 && s.mode === 'dag' && cl.parent >= 0) rgb = clusterRgb(cl.parent * 7 + 3);
    else if (tab === 'build' && s.colour !== 'height') rgb = clusterRgb(cid);
    else if (s.colour === 'level') rgb = LEVEL_RGB[cl.level % LEVEL_RGB.length];
    else if (s.colour === 'height') rgb = heightRgb((pos[a * 3 + 2] + pos[b * 3 + 2] + pos[c * 3 + 2]) / 3);
    else if (s.colour === 'error') {
      const g = cl.group >= 0 ? d.groups[cl.group] : null;
      const e = g ? projectedError(g.error, g.center, g.radius, frozenCam ?? s.cam, K_1080) / s.px : 0;
      const t = Math.min(1, e);
      rgb = e > 1 ? [220, 38, 38] : [40 + 200 * t, 170 - 20 * t, 90 - 60 * t];
    } else rgb = clusterRgb(cid);
    // Hillshade: light from the north-west, heights exaggerated so slopes read clearly.
    const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = (pos[b * 3 + 2] - pos[a * 3 + 2]) * 2;
    const vx = pos[c * 3] - pos[a * 3], vy = pos[c * 3 + 1] - pos[a * 3 + 1], vz = (pos[c * 3 + 2] - pos[a * 3 + 2]) * 2;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    const shade = 0.45 + 0.55 * Math.max(0, nx * -0.5 + ny * 0.5 + nz * 0.7071);
    out[0] = rgb[0] * shade; out[1] = rgb[1] * shade; out[2] = rgb[2] * shade;
  };

  const mapXf = () => {
    const S = Math.min(mapPane.w, mapPane.h) - 24;
    const ox = (mapPane.w - S) / 2, oy = (mapPane.h - S) / 2;
    return { S, ox, oy, X: (x: number) => ox + x * S, Y: (y: number) => oy + (1 - y) * S };
  };

  const drawMap = () => {
    const { ctx, w, h: hh } = mapPane;
    ctx.fillStyle = cssVar('--canvas-bg');
    ctx.fillRect(0, 0, w, hh);
    if (!dag) return;
    const d = dag, pos = d.mesh.pos;
    const { S, X, Y } = mapXf();
    const col = [0, 0, 0];
    const dense = S / (d.mesh.n) > 7;
    for (const id of cut) {
      const t = d.clusters[id].tris;
      for (let i = 0; i < t.length; i += 3) {
        const a = t[i], b = t[i + 1], c = t[i + 2];
        triColour(id, a, b, c, col);
        ctx.fillStyle = `rgb(${col[0] | 0},${col[1] | 0},${col[2] | 0})`;
        ctx.beginPath();
        ctx.moveTo(X(pos[a * 3]), Y(pos[a * 3 + 1])); ctx.lineTo(X(pos[b * 3]), Y(pos[b * 3 + 1])); ctx.lineTo(X(pos[c * 3]), Y(pos[c * 3 + 1])); ctx.closePath();
        ctx.fill();
        if (!s.wire) { ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 0.6; ctx.stroke(); }
      }
    }
    // Triangle edges, then cluster outlines on top.
    const owner = new Map<number, number>();
    const edges: [number, number, number][] = [];
    for (const id of cut) {
      const t = d.clusters[id].tris;
      for (let i = 0; i < t.length; i += 3) for (let k = 0; k < 3; k++) {
        const a = t[i + k], b = t[i + ((k + 1) % 3)], key = edgeKey(a, b);
        const o = owner.get(key);
        if (o === undefined) { owner.set(key, id); edges.push([a, b, id]); } else if (o !== id) owner.set(key, -1);
      }
    }
    if (s.wire) {
      ctx.strokeStyle = 'rgba(0,0,0,0.28)';
      ctx.lineWidth = dense ? 0.7 : 0.5;
      ctx.beginPath();
      for (const [a, b] of edges) { ctx.moveTo(X(pos[a * 3]), Y(pos[a * 3 + 1])); ctx.lineTo(X(pos[b * 3]), Y(pos[b * 3 + 1])); }
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.75)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    for (const [a, b] of edges) {
      if (owner.get(edgeKey(a, b)) !== -1) continue;
      ctx.moveTo(X(pos[a * 3]), Y(pos[a * 3 + 1])); ctx.lineTo(X(pos[b * 3]), Y(pos[b * 3 + 1]));
    }
    ctx.stroke();
    // Build walkthrough: group outlines and locked vertices.
    if (tab === 'build' && dag) {
      const { level, phase } = buildStage();
      if (phase >= 1 && level < d.levels.length - 1) {
        const gs = d.groups.filter((g) => g.level === level);
        ctx.strokeStyle = '#111';
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (const g of gs) for (let i = 0; i < g.border.length; i += 2) { const a = g.border[i], b = g.border[i + 1]; ctx.moveTo(X(pos[a * 3]), Y(pos[a * 3 + 1])); ctx.lineTo(X(pos[b * 3]), Y(pos[b * 3 + 1])); }
        ctx.stroke();
        ctx.fillStyle = '#fbbf24';
        for (const g of gs) for (const v of g.locked) { ctx.beginPath(); ctx.arc(X(pos[v * 3]), Y(pos[v * 3 + 1]), 2.2, 0, Math.PI * 2); ctx.fill(); }
      }
    }
    // Cracks.
    if (cracks.length) {
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (const [a, b] of cracks) { ctx.moveTo(X(pos[a * 3]), Y(pos[a * 3 + 1])); ctx.lineTo(X(pos[b * 3]), Y(pos[b * 3 + 1])); }
      ctx.stroke();
    }
    // Highlighted cluster.
    const hl = hover >= 0 ? hover : selected;
    if (hl >= 0) {
      const t = d.clusters[hl].tris;
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.beginPath();
      for (let i = 0; i < t.length; i += 3) {
        ctx.moveTo(X(pos[t[i] * 3]), Y(pos[t[i] * 3 + 1])); ctx.lineTo(X(pos[t[i + 1] * 3]), Y(pos[t[i + 1] * 3 + 1])); ctx.lineTo(X(pos[t[i + 2] * 3]), Y(pos[t[i + 2] * 3 + 1])); ctx.closePath();
      }
      ctx.fill();
    }
    if (tab === 'cut') drawCameraMarker(X, Y);
  };

  const drawCameraMarker = (X: (x: number) => number, Y: (y: number) => number) => {
    const ctx = mapPane.ctx;
    const c = s.cam;
    const cx = X(c.x), cy = Y(c.y);
    // View wedge (60° field of view, drawn 0.35 units long).
    const len = 0.35, half = Math.atan(Math.tan(Math.PI / 6) * (camPane.w / Math.max(1, camPane.h)));
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(X(c.x + Math.cos(c.yaw - half) * len), Y(c.y + Math.sin(c.yaw - half) * len));
    ctx.lineTo(X(c.x + Math.cos(c.yaw + half) * len), Y(c.y + Math.sin(c.yaw + half) * len));
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    if (frozenCam) {
      ctx.strokeStyle = '#38bdf8';
      ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.arc(X(frozenCam.x), Y(frozenCam.y), 8, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-c.yaw + Math.PI / 2);
    ctx.fillStyle = '#111';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(7, 7); ctx.lineTo(-7, 7); ctx.closePath();
    ctx.stroke(); ctx.fill();
    ctx.restore();
  };

  /** Camera basis for the perspective view. */
  const basis = () => {
    const c = s.cam;
    const f = [Math.cos(c.pitch) * Math.cos(c.yaw), Math.cos(c.pitch) * Math.sin(c.yaw), Math.sin(c.pitch)];
    const r = [Math.sin(c.yaw), -Math.cos(c.yaw), 0];
    const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    return { f, r, u };
  };

  const drawCamera = () => {
    const { ctx, w, h: hh } = camPane;
    const sky = ctx.createLinearGradient(0, 0, 0, hh);
    sky.addColorStop(0, '#7fb2e5'); sky.addColorStop(1, '#dbe9f6');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, hh);
    if (!dag) return;
    const d = dag, pos = d.mesh.pos;
    const nv = pos.length / 3;
    const { f, r, u } = basis();
    const c = s.cam;
    const fpx = (hh / 2) / Math.tan(Math.PI / 6);
    const sx = new Float64Array(nv), sy = new Float64Array(nv), sz = new Float64Array(nv);
    for (let v = 0; v < nv; v++) {
      const dx = pos[v * 3] - c.x, dy = pos[v * 3 + 1] - c.y, dz = pos[v * 3 + 2] - c.z;
      const z = dx * f[0] + dy * f[1] + dz * f[2];
      sz[v] = z;
      sx[v] = w / 2 + (fpx * (dx * r[0] + dy * r[1] + dz * r[2])) / z;
      sy[v] = hh / 2 - (fpx * (dx * u[0] + dy * u[1] + dz * u[2])) / z;
    }
    const near = 0.004;
    const list: { id: number; i: number; z: number }[] = [];
    for (const id of cut) {
      const t = d.clusters[id].tris;
      for (let i = 0; i < t.length; i += 3) {
        const a = t[i], b = t[i + 1], cc = t[i + 2];
        if (sz[a] < near || sz[b] < near || sz[cc] < near) continue;
        const minx = Math.min(sx[a], sx[b], sx[cc]), maxx = Math.max(sx[a], sx[b], sx[cc]);
        const miny = Math.min(sy[a], sy[b], sy[cc]), maxy = Math.max(sy[a], sy[b], sy[cc]);
        if (maxx < 0 || minx > w || maxy < 0 || miny > hh) continue;
        list.push({ id, i, z: Math.max(sz[a], sz[b], sz[cc]) });
      }
    }
    list.sort((p, q) => q.z - p.z);
    const col = [0, 0, 0];
    const hl = hover >= 0 ? hover : selected;
    for (const { id, i } of list) {
      const t = d.clusters[id].tris;
      const a = t[i], b = t[i + 1], cc = t[i + 2];
      triColour(id, a, b, cc, col);
      if (id === hl) { col[0] = col[0] * 0.6 + 100; col[1] = col[1] * 0.6 + 100; col[2] = col[2] * 0.6 + 100; }
      const fill = `rgb(${col[0] | 0},${col[1] | 0},${col[2] | 0})`;
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(sx[a], sy[a]); ctx.lineTo(sx[b], sy[b]); ctx.lineTo(sx[cc], sy[cc]); ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = s.wire ? 'rgba(0,0,0,0.3)' : fill;
      ctx.lineWidth = s.wire ? 0.6 : 0.8;
      ctx.stroke();
    }
    if (cracks.length) {
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (const [a, b] of cracks) { if (sz[a] < near || sz[b] < near) continue; ctx.moveTo(sx[a], sy[a]); ctx.lineTo(sx[b], sy[b]); }
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText(`${fmtN(list.length)} triangles in view`, 10, hh - 10);
  };

  const drawDag = () => {
    const { ctx, w, h: hh } = dagPane;
    ctx.fillStyle = cssVar('--canvas-bg');
    ctx.fillRect(0, 0, w, hh);
    if (!dag || !layout) return;
    const d = dag, L = d.levels.length;
    const left = 96, right = 12, top = 14, bottom = 14;
    const rowH = (hh - top - bottom) / Math.max(1, L - 1);
    const X = (x: number) => left + x * (w - left - right);
    const Yl = (lv: number) => hh - bottom - lv * rowH;
    const hl = hover >= 0 ? hover : selected;
    const related = new Set<number>();
    const relatedGroups = new Set<number>();
    if (hl >= 0) {
      // Everything the highlighted cluster was made from, and everything made from it.
      const down = [hl], up = [hl];
      while (down.length) { const c = d.clusters[down.pop()!]; related.add(c.id); if (c.group >= 0) { relatedGroups.add(c.group); down.push(...d.groups[c.group].children); } }
      while (up.length) { const c = d.clusters[up.pop()!]; related.add(c.id); if (c.parent >= 0) { relatedGroups.add(c.parent); up.push(...d.groups[c.parent].outputs); } }
    }
    const build = tab === 'build' ? buildStage() : null;
    const ink = cssVar('--ink'), muted = cssVar('--muted');
    // Edges.
    for (const g of d.groups) {
      const gx = X(layout.groupX[g.id]), gy = Yl(g.level) - rowH / 2;
      const on = relatedGroups.has(g.id);
      const cur = build && g.level === build.level && build.phase >= 1;
      ctx.strokeStyle = on ? ink : cur ? 'rgba(251,191,36,0.9)' : 'rgba(128,128,128,0.25)';
      ctx.lineWidth = on ? 1.4 : 0.8;
      ctx.beginPath();
      for (const c of g.children) { ctx.moveTo(X(layout.x[c]), Yl(g.level)); ctx.lineTo(gx, gy); }
      for (const c of g.outputs) { ctx.moveTo(gx, gy); ctx.lineTo(X(layout.x[c]), Yl(g.level + 1)); }
      ctx.stroke();
    }
    // Group nodes.
    for (const g of d.groups) {
      const cur = build && g.level === build.level && build.phase >= 1;
      ctx.fillStyle = relatedGroups.has(g.id) ? ink : cur ? '#f59e0b' : 'rgba(128,128,128,0.55)';
      ctx.beginPath(); ctx.arc(X(layout.groupX[g.id]), Yl(g.level) - rowH / 2, cur ? 3 : 2, 0, Math.PI * 2); ctx.fill();
    }
    // Cluster nodes.
    for (let lv = 0; lv < L; lv++) {
      const ids = d.levels[lv];
      const spacing = (w - left - right) / Math.max(1, ids.length);
      const bw = Math.max(2, Math.min(16, spacing * 0.8)), bh = Math.min(12, rowH * 0.45);
      for (const id of ids) {
        const inCut = cutSet.has(id);
        const rgb = s.colour === 'level' && tab === 'cut' ? LEVEL_RGB[lv % LEVEL_RGB.length] : clusterRgb(id);
        ctx.fillStyle = inCut ? `rgb(${rgb[0] | 0},${rgb[1] | 0},${rgb[2] | 0})` : 'rgba(128,128,128,0.35)';
        const x = X(layout.x[id]) - bw / 2, y = Yl(lv) - bh / 2;
        ctx.fillRect(x, y, bw, bh);
        if (id === hl || (related.has(id) && hl >= 0)) {
          ctx.strokeStyle = id === hl ? '#f43f5e' : ink;
          ctx.lineWidth = id === hl ? 2 : 1;
          ctx.strokeRect(x - 1, y - 1, bw + 2, bh + 2);
        }
      }
      ctx.fillStyle = build && (build.level === lv || (build.phase === 2 && build.level + 1 === lv)) ? '#f59e0b' : muted;
      ctx.font = '11px system-ui, sans-serif';
      const tris = ids.reduce((a, c) => a + d.clusters[c].tris.length / 3, 0);
      ctx.fillText(`L${lv} · ${ids.length} cl.`, 6, Yl(lv) - 1);
      ctx.fillText(`${fmtN(tris)} △`, 6, Yl(lv) + 11);
    }
  };

  const drawAll = () => { drawMap(); drawCamera(); drawDag(); };

  // ------------------------------------------------------------ picking & input

  const pickMap = (mx: number, my: number): number => {
    if (!dag) return -1;
    const { S, ox, oy } = mapXf();
    const x = (mx - ox) / S, y = 1 - (my - oy) / S;
    const pos = dag.mesh.pos;
    for (const id of cut) {
      const t = dag.clusters[id].tris;
      for (let i = 0; i < t.length; i += 3) {
        const a = t[i], b = t[i + 1], c = t[i + 2];
        const d1 = (pos[b * 3] - pos[a * 3]) * (y - pos[a * 3 + 1]) - (pos[b * 3 + 1] - pos[a * 3 + 1]) * (x - pos[a * 3]);
        const d2 = (pos[c * 3] - pos[b * 3]) * (y - pos[b * 3 + 1]) - (pos[c * 3 + 1] - pos[b * 3 + 1]) * (x - pos[b * 3]);
        const d3 = (pos[a * 3] - pos[c * 3]) * (y - pos[c * 3 + 1]) - (pos[a * 3 + 1] - pos[c * 3 + 1]) * (x - pos[c * 3]);
        if (d1 >= 0 && d2 >= 0 && d3 >= 0) return id;
      }
    }
    return -1;
  };

  const pickDag = (mx: number, my: number): number => {
    if (!dag || !layout) return -1;
    const { w, h: hh } = dagPane;
    const L = dag.levels.length, left = 96, right = 12, top = 14, bottom = 14;
    const rowH = (hh - top - bottom) / Math.max(1, L - 1);
    const lv = Math.round((hh - bottom - my) / rowH);
    if (lv < 0 || lv >= L || Math.abs(hh - bottom - lv * rowH - my) > Math.max(8, rowH * 0.3)) return -1;
    let best = -1, bd = Infinity;
    for (const id of dag.levels[lv]) { const dx = Math.abs(left + layout.x[id] * (w - left - right) - mx); if (dx < bd) { bd = dx; best = id; } }
    return bd < 14 ? best : -1;
  };

  const setHover = (id: number) => { if (id !== hover) { hover = id; showInfo(); redraw(); } };

  // Map: drag the camera or its view direction; click to select a cluster.
  let mapDrag: 'cam' | 'yaw' | null = null;
  mapPane.canvas.addEventListener('pointerdown', (e) => {
    const { X, Y } = mapXf();
    const cx = X(s.cam.x), cy = Y(s.cam.y);
    const dist = Math.hypot(e.offsetX - cx, e.offsetY - cy);
    if (tab === 'cut' && dist < 14) mapDrag = 'cam';
    else if (tab === 'cut' && dist < 80 && e.shiftKey) mapDrag = 'yaw';
    else if (tab === 'cut' && pickMap(e.offsetX, e.offsetY) < 0) mapDrag = 'cam';
    else { selected = pickMap(e.offsetX, e.offsetY); showInfo(); redraw(); return; }
    mapPane.canvas.setPointerCapture(e.pointerId);
    moveCam(e);
  });
  const moveCam = (e: PointerEvent) => {
    const { S, ox, oy } = mapXf();
    const x = (e.offsetX - ox) / S, y = 1 - (e.offsetY - oy) / S;
    if (mapDrag === 'cam') { s.cam.x = Math.max(-0.5, Math.min(1.5, x)); s.cam.y = Math.max(-0.5, Math.min(1.5, y)); }
    else if (mapDrag === 'yaw') s.cam.yaw = Math.atan2(y - s.cam.y, x - s.cam.x);
    update();
  };
  mapPane.canvas.addEventListener('pointermove', (e) => {
    if (mapDrag) { moveCam(e); return; }
    setHover(pickMap(e.offsetX, e.offsetY));
    const { X, Y } = mapXf();
    mapPane.canvas.style.cursor = tab === 'cut' && Math.hypot(e.offsetX - X(s.cam.x), e.offsetY - Y(s.cam.y)) < 14 ? 'grab' : 'default';
  });
  mapPane.canvas.addEventListener('pointerup', () => { mapDrag = null; });
  mapPane.canvas.addEventListener('pointerleave', () => setHover(-1));
  mapPane.canvas.addEventListener('wheel', (e) => { e.preventDefault(); s.cam.yaw += e.deltaY * 0.004; update(); }, { passive: false });

  // Camera view: drag to look around, wheel to move forwards.
  let look: { x: number; y: number } | null = null;
  camPane.canvas.addEventListener('pointerdown', (e) => { look = { x: e.clientX, y: e.clientY }; camPane.canvas.setPointerCapture(e.pointerId); });
  camPane.canvas.addEventListener('pointermove', (e) => {
    if (!look) return;
    s.cam.yaw -= (e.clientX - look.x) * 0.005;
    s.cam.pitch = Math.max(-1.5, Math.min(1.2, s.cam.pitch - (e.clientY - look.y) * 0.005));
    look = { x: e.clientX, y: e.clientY };
    update();
  });
  camPane.canvas.addEventListener('pointerup', () => { look = null; });
  camPane.canvas.addEventListener('wheel', (e) => { e.preventDefault(); fly(-e.deltaY * 0.0006, 0, 0); }, { passive: false });

  dagPane.canvas.addEventListener('pointermove', (e) => setHover(pickDag(e.offsetX, e.offsetY)));
  dagPane.canvas.addEventListener('pointerleave', () => setHover(-1));
  dagPane.canvas.addEventListener('click', (e) => { selected = pickDag(e.offsetX, e.offsetY); showInfo(); redraw(); });

  const fly = (fwd: number, side: number, upDown: number) => {
    const { f, r } = basis();
    const fl = Math.hypot(f[0], f[1]) || 1;
    s.cam.x += (f[0] / fl) * fwd + r[0] * side;
    s.cam.y += (f[1] / fl) * fwd + r[1] * side;
    s.cam.z = Math.max(0.02, Math.min(2, s.cam.z + upDown));
    hIn.value = String(s.cam.z);
    update();
  };
  const keys = new Set<string>();
  let flyRaf = 0;
  const flyLoop = () => {
    flyRaf = 0;
    if (!keys.size) return;
    const sp = 0.006 + s.cam.z * 0.01;
    fly((keys.has('ArrowUp') ? sp : 0) - (keys.has('ArrowDown') ? sp : 0), (keys.has('ArrowRight') ? sp : 0) - (keys.has('ArrowLeft') ? sp : 0), (keys.has('e') ? sp : 0) - (keys.has('q') ? sp : 0));
    flyRaf = requestAnimationFrame(flyLoop);
  };
  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input,select,textarea')) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'q', 'e'].includes(k) || tab !== 'cut') return;
    e.preventDefault();
    keys.add(k);
    if (!flyRaf) flyRaf = requestAnimationFrame(flyLoop);
  };
  const onKeyUp = (e: KeyboardEvent) => { keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key); };
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKeyUp);

  setTab(tab);
  rebuild();

  return () => {
    unfocus();
    cancelAnimationFrame(raf);
    cancelAnimationFrame(flyRaf);
    window.clearTimeout(urlTimer);
    player.destroy();
    mapPane.destroy(); camPane.destroy(); dagPane.destroy();
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('keyup', onKeyUp);
  };
}

/**
 * Horizontal positions for the DAG drawing: level 0 along a Hilbert curve
 * through the terrain, and each higher level ordered by where its groups'
 * children sit, so lines cross as little as possible.
 */
export function layoutDag(d: Dag): { x: Float64Array; groupX: Float64Array } {
  const x = new Float64Array(d.clusters.length);
  const groupX = new Float64Array(d.groups.length);
  const place = (ids: number[]) => ids.forEach((id, i) => { x[id] = (i + 0.5) / ids.length; });
  const l0 = [...d.levels[0]].sort((a, b) => hilbert(d.clusters[a].center[0], d.clusters[a].center[1]) - hilbert(d.clusters[b].center[0], d.clusters[b].center[1]));
  place(l0);
  for (let lv = 0; lv < d.levels.length - 1; lv++) {
    const gs = d.groups.filter((g) => g.level === lv);
    for (const g of gs) groupX[g.id] = g.children.reduce((a, c) => a + x[c], 0) / g.children.length;
    const next = d.levels[lv + 1];
    const key = new Map<number, number>();
    for (const g of gs) g.outputs.forEach((c, i) => key.set(c, groupX[g.id] + i * 1e-6));
    // Chains that ended earlier keep their old position.
    place([...next].sort((a, b) => (key.get(a) ?? x[a]) - (key.get(b) ?? x[b])));
    for (const g of gs) groupX[g.id] = (g.children.reduce((a, c) => a + x[c], 0) / g.children.length + g.outputs.reduce((a, c) => a + x[c], 0) / Math.max(1, g.outputs.length)) / 2;
  }
  return { x, groupX };
}

