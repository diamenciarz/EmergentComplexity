import { h } from '../ui/dom';
import { cross, reflect, segmentHit } from '../categories/ccd/model';
import { buildDag, Dag, K_1080 } from '../categories/lod/build';
import { makeTerrain } from '../categories/lod/mesh';

/**
 * Learn widget: drag P0, P1 (a particle's step) and A, B (a wall) and watch the
 * two cross products give t and s, and the bounce that follows.
 */
export function sweptLab(): HTMLElement {
  const W = 560, H = 340;
  const canvas = h('canvas', { width: W * 2, height: H * 2, class: 'alg-lab', style: { width: '100%', maxWidth: `${W}px`, aspectRatio: `${W} / ${H}` } });
  const out = h('div', { class: 'alg-lab-out small' });
  const bounceIn = h('input', { type: 'range', min: '0', max: '1', step: '0.05', value: '0.6' });
  const pts: Record<'P0' | 'P1' | 'A' | 'B', [number, number]> = { P0: [90, 250], P1: [430, 90], A: [200, 60], B: [360, 300] };
  let drag: keyof typeof pts | null = null;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(2, 2);

  const draw = () => {
    const [p0, p1, a, b] = [pts.P0, pts.P1, pts.A, pts.B];
    const dark = matchMedia('(prefers-color-scheme: dark)').matches && document.documentElement.dataset.theme !== 'light' || document.documentElement.dataset.theme === 'dark';
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = dark ? '#0d1016' : '#f7f4ec';
    ctx.fillRect(0, 0, W, H);
    const ink = dark ? '#e6e8ee' : '#1d2333';
    // Wall.
    ctx.strokeStyle = '#f97316'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke();
    // Step.
    ctx.strokeStyle = '#2563eb'; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
    ctx.beginPath(); ctx.moveTo(...p0); ctx.lineTo(...p1); ctx.stroke();
    ctx.setLineDash([]);
    const hit = segmentHit(p0[0], p0[1], p1[0], p1[1], a[0], a[1], b[0], b[1]);
    // Unbounded solution, to show t and s even when they are out of range.
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1], ex = b[0] - a[0], ey = b[1] - a[1], wx = a[0] - p0[0], wy = a[1] - p0[1];
    const den = cross(dx, dy, ex, ey), ct = cross(wx, wy, ex, ey), cs = cross(wx, wy, dx, dy);
    const t = den ? ct / den : NaN, s = den ? cs / den : NaN;
    if (Number.isFinite(t)) {
      const ix = p0[0] + dx * t, iy = p0[1] + dy * t;
      ctx.strokeStyle = 'rgba(128,128,128,0.5)'; ctx.lineWidth = 1; ctx.setLineDash([2, 3]);
      ctx.beginPath(); ctx.moveTo(...p0); ctx.lineTo(ix, iy); ctx.moveTo(...a); ctx.lineTo(ix, iy); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = hit ? '#16a34a' : 'rgba(128,128,128,0.7)';
      ctx.beginPath(); ctx.arc(ix, iy, hit ? 6 : 4, 0, Math.PI * 2); ctx.fill();
      if (hit) {
        // Bounce: normal facing P0, reflected velocity for the rest of the step.
        let nx = -ey, ny = ex;
        const nl = Math.hypot(nx, ny); nx /= nl; ny /= nl;
        if (nx * (p0[0] - ix) + ny * (p0[1] - iy) < 0) { nx = -nx; ny = -ny; }
        const [rx, ry] = reflect(dx, dy, nx, ny, Number(bounceIn.value));
        const rest = 1 - t;
        ctx.strokeStyle = '#9333ea'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(ix, iy); ctx.lineTo(ix + rx * rest, iy + ry * rest); ctx.stroke();
        ctx.strokeStyle = '#16a34a';
        ctx.beginPath(); ctx.moveTo(ix, iy); ctx.lineTo(ix + nx * 40, iy + ny * 40); ctx.stroke();
        ctx.fillStyle = '#16a34a'; ctx.font = '12px system-ui, sans-serif'; ctx.fillText('n', ix + nx * 46, iy + ny * 46);
        ctx.fillStyle = '#9333ea'; ctx.beginPath(); ctx.arc(ix + rx * rest, iy + ry * rest, 4, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.font = '600 12px system-ui, sans-serif';
    for (const [k, [x, y]] of Object.entries(pts)) {
      ctx.fillStyle = k.startsWith('P') ? '#2563eb' : '#f97316';
      ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = ink; ctx.fillText(k, x + 10, y - 8);
    }
    const f = (v: number) => (Number.isFinite(v) ? v.toFixed(2) : '—');
    const inT = t >= 0 && t <= 1, inS = s >= 0 && s <= 1;
    out.replaceChildren(
      h('div', {}, `d = P1 − P0, e = B − A. cross(d, e) = ${Math.round(den).toLocaleString()}${den === 0 ? ' (parallel: no hit possible)' : ''}`),
      h('div', {}, 't = cross(A − P0, e) / cross(d, e) = ', h('strong', { class: inT ? 'ok' : 'bad' }, f(t)), inT ? '  (inside this step)' : '  (outside 0…1: the lines meet before or after this step)'),
      h('div', {}, 's = cross(A − P0, d) / cross(d, e) = ', h('strong', { class: inS ? 'ok' : 'bad' }, f(s)), inS ? '  (between A and B)' : '  (outside 0…1: the lines meet beyond the wall’s ends)'),
      h('div', { class: hit ? 'ok' : 'muted' }, hit ? `Hit, ${Math.round(t * 100)}% of the way through the step. The purple line is the rest of the step after the bounce.` : 'No hit: the particle may take its whole step.'));
  };

  const pick = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H] as [number, number];
  };
  canvas.addEventListener('pointerdown', (e) => {
    const [x, y] = pick(e);
    let best: keyof typeof pts | null = null, bd = 20;
    for (const [k, [px, py]] of Object.entries(pts) as [keyof typeof pts, [number, number]][]) { const d = Math.hypot(px - x, py - y); if (d < bd) { bd = d; best = k; } }
    drag = best;
    if (drag) canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const [x, y] = pick(e);
    pts[drag] = [Math.max(5, Math.min(W - 5, x)), Math.max(5, Math.min(H - 5, y))];
    draw();
  });
  canvas.addEventListener('pointerup', () => { drag = null; });
  bounceIn.addEventListener('input', draw);
  draw();
  return h('div', { class: 'widget' }, canvas, h('label', { class: 'row small' }, 'Bounce ', bounceIn), out,
    h('p', { class: 'small muted' }, 'Drag the four points. Blue is one step of a particle, orange is a wall.'));
}

let ladderDag: Dag | null = null;

/** Learn widget: one slider for distance; each level's error in pixels, and the level a region at that distance would use. */
export function errorLadder(): HTMLElement {
  ladderDag ??= buildDag(makeTerrain(32, 3));
  const d = ladderDag;
  const levelErr = d.levels.map((_, lv) => (lv === 0 ? 0 : Math.max(...d.groups.filter((g) => g.level === lv - 1).map((g) => g.error))));
  const levelTris = d.levels.map((ids) => ids.reduce((a, c) => a + d.clusters[c].tris.length / 3, 0));
  const distIn = h('input', { type: 'range', min: '-1.3', max: '1.7', step: '0.01', value: '1', class: 'wide' });
  const rows = h('div', { class: 'alg-ladder' });
  const caption = h('p', { class: 'small' });
  const render = () => {
    const dist = 10 ** Number(distIn.value);
    let pick = 0;
    levelErr.forEach((e, lv) => { if ((e * K_1080) / dist <= 1) pick = lv; });
    rows.replaceChildren(...levelErr.map((e, lv) => {
      const px = (e * K_1080) / dist;
      return h('div', { class: `alg-ladder-row ${lv === pick ? 'on' : ''}` },
        h('span', {}, `Level ${lv}`),
        h('span', { class: 'muted' }, `${levelTris[lv].toLocaleString()} △`),
        h('span', { class: 'alg-bar' }, h('i', { style: { width: `${Math.min(100, px * 25)}%`, background: px <= 1 ? '#16a34a' : '#ef4444' } })),
        h('span', {}, lv === 0 ? 'exact' : `${px < 10 ? px.toFixed(2) : px.toFixed(0)} px`));
    }));
    caption.textContent = `At ${dist < 1 ? dist.toFixed(2) : dist.toFixed(1)} terrain-widths away, the coarsest level whose error stays under 1 pixel is level ${pick}: ${levelTris[pick].toLocaleString()} triangles instead of ${levelTris[0].toLocaleString()}.`;
  };
  distIn.addEventListener('input', render);
  render();
  return h('div', { class: 'widget' }, h('label', { class: 'row small' }, 'Distance from the camera ', distIn), rows, caption,
    h('p', { class: 'small muted' }, 'Each bar is the worst height error of that level, projected onto a 1080p screen. Twice as far away, every error covers half as many pixels.'));
}
