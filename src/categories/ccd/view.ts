import { field, h, select } from '../../ui/dom';
import { replaceQuery } from '../../router';
import { guideBox } from '../../learn/guide';
import { attachFocus } from '../../ui/focus';
import { cssVar, Pane, pane } from '../../ui/pane';
import { cellsAlong, DEFAULT_PARAMS, GRID, Method, METHOD_NAMES, Params, RADIUS, THIN_X, Wall, World } from './model';

const METHODS = Object.entries(METHOD_NAMES) as [Method, string][];

function paramsFromQuery(q: URLSearchParams): Params {
  const num = (k: string, d: number, lo: number, hi: number) => { const v = Number(q.get(k)); return q.has(k) && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
  return {
    hz: num('hz', DEFAULT_PARAMS.hz, 5, 240),
    speed: num('speed', DEFAULT_PARAMS.speed, 0.1, 5),
    bounce: num('bounce', DEFAULT_PARAMS.bounce, 0, 1),
    spin: num('spin', DEFAULT_PARAMS.spin, 0, 2),
    rate: num('rate', DEFAULT_PARAMS.rate, 1, 120),
    gravity: q.get('g') === '1',
  };
}

const fmt = (v: number, d = 3) => (Math.abs(v) < 1e-12 ? '0' : v.toFixed(d));

export function mountCcdExplorer(root: HTMLElement, q: URLSearchParams): () => void {
  const p = paramsFromQuery(q);
  const isMethod = (m: string | null): m is Method => !!m && m in METHOD_NAMES;
  const qa = q.get('a'), qb = q.get('b');
  let methods: [Method, Method] = [isMethod(qa) ? qa : 'discrete', isMethod(qb) ? qb : 'swept-moving'];
  let seed = 1;
  let worlds: [World, World] = [new World(methods[0], p, seed), new World(methods[1], p, seed)];
  let running = true;
  let slow = Number(q.get('slow')) || 1;
  let showGrid = false, showTrails = true;
  let selected = -1;

  let raf = 0;
  const redraw = () => { if (!running && !raf) raf = requestAnimationFrame(() => { raf = 0; drawAll(); }); };
  const methodSel = (i: 0 | 1) => select(methods[i], METHODS, (m) => { methods[i] = m; worlds[i] = new World(m, p, seed); restart(); syncUrl(); });
  const panes: [Pane, Pane] = [
    pane('Left:', 'ccd-pane', redraw, methodSel(0)),
    pane('Right:', 'ccd-pane', redraw, methodSel(1)),
  ];
  const grid = h('div', { class: 'canvas-wrap ccd-grid' }, panes[0].el, panes[1].el);
  const readout = h('div', { class: 'ccd-readout small' });
  const stats = h('div', { class: 'stats' });

  const restart = () => {
    worlds = [new World(methods[0], p, seed), new World(methods[1], p, seed)];
    selected = -1;
    drawAll();
  };

  // ------------------------------------------------------------ controls
  const slider = (label: string, key: keyof Params, min: number, max: number, stepv: number, hint: string, show: (v: number) => string) => {
    const out = h('output', {}, show(p[key] as number));
    const el = h('input', { type: 'range', min: String(min), max: String(max), step: String(stepv), value: String(p[key]), class: 'wide' });
    el.addEventListener('input', () => { (p as unknown as Record<string, number>)[key] = Number(el.value); out.textContent = show(Number(el.value)); for (const w of worlds) w.params = p; updateStepInfo(); syncUrl(); });
    return field(h('span', {}, label, ' ', out), el, hint);
  };
  const stepInfo = h('div', { class: 'ccd-stepinfo' });
  const updateStepInfo = () => {
    const step = p.speed / p.hz;
    const tunnel = step > 2 * RADIUS;
    stepInfo.replaceChildren(
      h('div', {}, 'Each step moves a particle about ', h('strong', {}, `${(step * 100).toFixed(1)}%`), ' of the box’s width.'),
      h('div', { class: tunnel ? 'bad' : 'ok' }, tunnel
        ? `That is ${(step / (2 * RADIUS)).toFixed(1)}× the particle’s diameter, so a discrete test can hop clean over a thin wall.`
        : 'That is less than the particle’s diameter, so even a discrete test sees most hits (try a faster speed).'));
  };
  const slowIn = h('input', { type: 'range', min: '-2', max: '0', step: '0.01', value: String(Math.log10(slow)), class: 'wide' });
  const slowOut = h('output', {}, `${slow.toFixed(2)}×`);
  slowIn.addEventListener('input', () => { slow = 10 ** Number(slowIn.value); slowOut.textContent = `${slow < 0.1 ? slow.toFixed(3) : slow.toFixed(2)}×`; });
  const playBtn = h('button', { class: 'btn icon', title: 'Play / pause (space)', onclick: () => togglePlay() }, '⏸');
  const togglePlay = () => { running = !running; playBtn.textContent = running ? '⏸' : '▶'; if (running) last = performance.now(); };
  const stepOnce = () => { if (running) togglePlay(); for (const w of worlds) w.step(); drawAll(); };
  const gravIn = h('input', { type: 'checkbox', checked: p.gravity });
  gravIn.addEventListener('change', () => { p.gravity = gravIn.checked; syncUrl(); });
  const gridIn = h('input', { type: 'checkbox' });
  gridIn.addEventListener('change', () => { showGrid = gridIn.checked; redraw(); });
  const trailIn = h('input', { type: 'checkbox', checked: true });
  trailIn.addEventListener('change', () => { showTrails = trailIn.checked; redraw(); });

  const panel = h('aside', { class: 'panel' },
    guideBox({
      intro: 'Particles fly from the left at a thin wall (orange), some rocks and a spinning blade. Each step a particle jumps from where it is to where its velocity takes it. The left and right halves run the same particles with two collision methods: watch for red flashes, which mark a particle that ended up on the wrong side of a wall ([[tunneling]]).',
      tries: [
        { label: 'Slow motion: see the hops', href: '#/ccd?slow=0.05&speed=1.6&hz=20' },
        { label: 'Bullets: very fast particles, 30 steps a second', href: '#/ccd?speed=4&hz=30' },
        { label: 'Swept test that ignores the blade’s motion', href: '#/ccd?a=swept&b=swept-moving&spin=1.5' },
        { label: 'Slow particles, many steps: discrete is fine', href: '#/ccd?speed=0.4&hz=120' },
      ],
      learn: [{ label: 'Swept collisions, step by step', topic: 'ccd' }],
    }),
    h('section', {},
      h('h3', {}, 'Time'),
      h('div', { class: 'row' }, playBtn, h('button', { class: 'btn', title: 'One physics step (.)', onclick: stepOnce }, 'Step'), h('button', { class: 'btn', onclick: () => { seed++; restart(); } }, 'Restart')),
      field(h('span', {}, 'Slow motion ', slowOut), slowIn),
      slider('Physics steps per second', 'hz', 5, 240, 1, 'Fewer steps means longer jumps per step.', (v) => `${v}`),
      slider('Particle speed', 'speed', 0.1, 5, 0.05, 'In box widths per second.', (v) => v.toFixed(2)),
      stepInfo),
    h('section', {},
      h('h3', {}, 'World'),
      slider('Bounce', 'bounce', 0, 1, 0.05, '0 slides along the wall, 1 bounces off at full speed.', (v) => v.toFixed(2)),
      slider('Blade speed', 'spin', 0, 2, 0.05, 'Turns per second.', (v) => v.toFixed(2)),
      slider('Particles per second', 'rate', 1, 120, 1, '', (v) => `${v}`),
      h('label', { class: 'check' }, gravIn, 'Gravity')),
    h('section', {},
      h('h3', {}, 'Show'),
      h('label', { class: 'check' }, trailIn, 'Trails (a dot per step)'),
      h('label', { class: 'check' }, gridIn, 'Broad-phase grid'),
      h('small', { class: 'hint' }, 'Click a particle to inspect its last step.')),
    h('section', {}, h('h3', {}, 'Inspector'), readout));

  const stage = h('div', { class: 'stage' },
    h('div', { class: 'stage-head' },
      h('div', {}, h('div', { class: 'crumbs' }, 'Algorithms › Physics and collision'), h('h2', {}, 'Swept collisions'), stats),
      h('div', { class: 'actions' })),
    grid);
  const explorer = h('div', { class: 'explorer ccd' }, panel, stage);
  root.append(explorer);
  const unfocus = attachFocus(explorer);
  updateStepInfo();

  let urlTimer = 0;
  const syncUrl = () => {
    window.clearTimeout(urlTimer);
    urlTimer = window.setTimeout(() => {
      const qq = new URLSearchParams();
      if (methods[0] !== 'discrete') qq.set('a', methods[0]);
      if (methods[1] !== 'swept-moving') qq.set('b', methods[1]);
      for (const k of ['hz', 'speed', 'bounce', 'spin', 'rate'] as const) if (p[k] !== DEFAULT_PARAMS[k]) qq.set(k, String(p[k]));
      if (p.gravity) qq.set('g', '1');
      replaceQuery('ccd', qq);
    }, 200);
  };

  // ------------------------------------------------------------ drawing
  const xf = (pn: Pane) => {
    const S = Math.max(10, Math.min(pn.w - 16, pn.h - 56)), ox = (pn.w - S) / 2, oy = (pn.h - S) / 2;
    return { S, ox, oy, X: (x: number) => ox + x * S, Y: (y: number) => oy + (1 - y) * S };
  };

  const wallColour: Record<Wall['kind'], string> = { box: '#64748b', thin: '#f97316', rock: '#a16207', blade: '#e11d48' };

  const drawWorld = (pn: Pane, w: World) => {
    const { ctx, w: W, h: H } = pn;
    ctx.fillStyle = cssVar('--canvas-bg');
    ctx.fillRect(0, 0, W, H);
    const { S, X, Y } = xf(pn);
    // Right chamber tint: nothing should ever get here.
    ctx.fillStyle = 'rgba(249,115,22,0.07)';
    ctx.fillRect(X(THIN_X), Y(1), (1 - THIN_X) * S, S);
    if (showGrid) {
      ctx.strokeStyle = 'rgba(128,128,128,0.25)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i <= GRID; i++) { ctx.moveTo(X(i / GRID), Y(0)); ctx.lineTo(X(i / GRID), Y(1)); ctx.moveTo(X(0), Y(i / GRID)); ctx.lineTo(X(1), Y(i / GRID)); }
      ctx.stroke();
      ctx.fillStyle = 'rgba(59,130,246,0.08)';
      w.cells.forEach((list, c) => { if (list.length > 1) ctx.fillRect(X((c % GRID) / GRID), Y(Math.floor(c / GRID) / GRID + 1 / GRID), S / GRID, S / GRID); });
    }
    // Walls.
    for (const wl of w.allWalls()) {
      ctx.strokeStyle = wallColour[wl.kind];
      ctx.lineWidth = wl.kind === 'thin' ? 1.5 : wl.kind === 'blade' ? 3 : 2.5;
      ctx.beginPath(); ctx.moveTo(X(wl.ax), Y(wl.ay)); ctx.lineTo(X(wl.bx), Y(wl.by)); ctx.stroke();
    }
    ctx.fillStyle = wallColour.blade;
    ctx.beginPath(); ctx.arc(X((w.blade.ax + w.blade.bx) / 2), Y((w.blade.ay + w.blade.by) / 2), 4, 0, Math.PI * 2); ctx.fill();
    // Emitter.
    ctx.fillStyle = '#16a34a';
    ctx.fillRect(X(0.035), Y(0.56), 6, Y(0.44) - Y(0.56));
    // Particles and their per-step trails.
    const r = w.method === 'discrete' ? Math.max(1.8, RADIUS * S) : 2.2;
    for (const pt of w.particles) {
      const leaked = pt.x > THIN_X;
      const col = leaked ? '#ef4444' : pt.id === selected ? '#2563eb' : cssVar('--ink');
      if (showTrails && pt.trail.length > 2) {
        ctx.strokeStyle = leaked ? 'rgba(239,68,68,0.4)' : 'rgba(128,128,128,0.45)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let i = 0; i < pt.trail.length; i += 2) { const fn = i ? 'lineTo' : 'moveTo'; ctx[fn](X(pt.trail[i]), Y(pt.trail[i + 1])); }
        ctx.stroke();
        ctx.fillStyle = 'rgba(128,128,128,0.6)';
        for (let i = 0; i < pt.trail.length - 2; i += 2) ctx.fillRect(X(pt.trail[i]) - 1, Y(pt.trail[i + 1]) - 1, 2, 2);
      }
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(X(pt.x), Y(pt.y), pt.id === selected ? r + 2 : r, 0, Math.PI * 2); ctx.fill();
    }
    for (const f of w.flashes) {
      ctx.strokeStyle = `rgba(239,68,68,${Math.max(0, 1 - f.age / 0.8)})`;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(X(f.x), Y(f.y), 3 + f.age * 14, 0, Math.PI * 2); ctx.stroke();
    }
    drawInspect(pn, w);
    // Score.
    const right = w.particles.filter((pt) => pt.x > THIN_X).length;
    ctx.font = '600 13px system-ui, sans-serif';
    ctx.fillStyle = w.leaks ? '#dc2626' : '#16a34a';
    ctx.fillText(`${w.leaks.toLocaleString()} leak${w.leaks === 1 ? '' : 's'}`, X(0), Y(1) - 8);
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillStyle = cssVar('--muted');
    const per = w.particles.length ? w.tests / Math.max(1, w.testsBrute) * w.allWalls().length : 0;
    ctx.fillText(`${right} past the thin wall now · ${w.launched.toLocaleString()} launched · ${per.toFixed(1)} wall tests per particle step (of ${w.allWalls().length})`, X(0), Y(0) + 18);
  };

  const drawInspect = (pn: Pane, w: World) => {
    if (selected < 0) return;
    const log = w.logs.get(selected);
    if (!log) return;
    const { ctx } = pn;
    const { S, X, Y } = xf(pn);
    if (showGrid) {
      ctx.fillStyle = 'rgba(37,99,235,0.18)';
      for (const c of cellsAlong(log.p0[0], log.p0[1], log.p1[0], log.p1[1])) ctx.fillRect(X((c % GRID) / GRID), Y(Math.floor(c / GRID) / GRID + 1 / GRID), S / GRID, S / GRID);
    }
    // The planned step P0 → P1.
    ctx.strokeStyle = '#2563eb';
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(X(log.p0[0]), Y(log.p0[1])); ctx.lineTo(X(log.p1[0]), Y(log.p1[1])); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#2563eb';
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillText('P0', X(log.p0[0]) + 5, Y(log.p0[1]) - 5);
    ctx.fillText('P1', X(log.p1[0]) + 5, Y(log.p1[1]) - 5);
    if (log.hit) {
      const { at, n, vIn, vOut } = log.hit;
      const arrow = (x: number, y: number, dx: number, dy: number, col: string, scale: number) => {
        const x1 = X(x + dx * scale), y1 = Y(y + dy * scale);
        ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(X(x), Y(y)); ctx.lineTo(x1, y1); ctx.stroke();
        const a = Math.atan2(y1 - Y(y), x1 - X(x));
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x1 - 7 * Math.cos(a - 0.4), y1 - 7 * Math.sin(a - 0.4)); ctx.lineTo(x1 - 7 * Math.cos(a + 0.4), y1 - 7 * Math.sin(a + 0.4)); ctx.closePath(); ctx.fill();
      };
      arrow(at[0], at[1], n[0], n[1], '#16a34a', 0.06);
      arrow(at[0], at[1], vOut[0], vOut[1], '#9333ea', 0.05);
      arrow(at[0] - vIn[0] * 0.05, at[1] - vIn[1] * 0.05, vIn[0], vIn[1], 'rgba(147,51,234,0.5)', 0.05);
      ctx.fillStyle = '#16a34a';
      ctx.beginPath(); ctx.arc(X(at[0]), Y(at[1]), 4, 0, Math.PI * 2); ctx.fill();
      ctx.fillText('n', X(at[0] + n[0] * 0.065), Y(at[1] + n[1] * 0.065));
    }
  };

  const drawAll = () => {
    drawWorld(panes[0], worlds[0]);
    drawWorld(panes[1], worlds[1]);
    stats.replaceChildren(
      h('span', {}, `step ${worlds[0].steps.toLocaleString()}`),
      h('span', {}, `${(1000 / p.hz).toFixed(1)} ms per step`),
      h('span', {}, running ? (slow < 1 ? `slow motion ${slow < 0.1 ? slow.toFixed(3) : slow.toFixed(2)}×` : 'real time') : 'paused'));
    showReadout();
  };

  const showReadout = () => {
    if (selected < 0) { readout.replaceChildren(h('span', { class: 'muted' }, 'Click a particle (either side) to see the numbers behind its last step.')); return; }
    readout.replaceChildren(...worlds.map((w, i) => {
      const log = w.logs.get(selected);
      const title = h('strong', {}, `${i ? 'Right' : 'Left'}: ${METHOD_NAMES[w.method]}`);
      if (!log) return h('div', { class: 'ccd-log' }, title, h('div', { class: 'muted' }, 'Particle gone.'));
      const hit = log.hit;
      return h('div', { class: 'ccd-log' }, title,
        h('div', {}, `P0 = (${fmt(log.p0[0])}, ${fmt(log.p0[1])}) → P1 = (${fmt(log.p1[0])}, ${fmt(log.p1[1])})`),
        h('div', {}, `walls tested: ${log.tested} of ${w.allWalls().length}`),
        hit ? h('div', {}, w.method === 'discrete'
          ? `overlapped the ${hit.wall.kind} after landing; pushed out along n = (${fmt(hit.n[0], 2)}, ${fmt(hit.n[1], 2)})`
          : `hit the ${hit.wall.kind} at t = ${fmt(hit.t)} of the step, s = ${fmt(hit.s)} along the wall; n = (${fmt(hit.n[0], 2)}, ${fmt(hit.n[1], 2)})`) : h('div', { class: 'muted' }, 'no wall in the way'),
        hit ? h('div', {}, `v = (${fmt(hit.vIn[0], 2)}, ${fmt(hit.vIn[1], 2)}) → v′ = (${fmt(hit.vOut[0], 2)}, ${fmt(hit.vOut[1], 2)})`) : null,
        log.leaked ? h('div', { class: 'bad' }, 'Tunneled: ended on the wrong side of a wall.') : null);
    }));
  };

  // ------------------------------------------------------------ loop & input
  let last = performance.now(), acc = 0;
  const frame = (now: number) => {
    loop = requestAnimationFrame(frame);
    if (running) {
      acc += Math.min(0.1, (now - last) / 1000) * slow;
      let n = 0;
      while (acc >= 1 / p.hz && n < 30) { acc -= 1 / p.hz; for (const w of worlds) w.step(); n++; }
      drawAll();
    }
    last = now;
  };
  let loop = requestAnimationFrame(frame);

  for (const [i, pn] of panes.entries()) {
    pn.canvas.addEventListener('click', (e) => {
      const { S, ox, oy } = xf(pn);
      const x = (e.offsetX - ox) / S, y = 1 - (e.offsetY - oy) / S;
      let best = -1, bd = 0.03;
      for (const pt of worlds[i].particles) { const d = Math.hypot(pt.x - x, pt.y - y); if (d < bd) { bd = d; best = pt.id; } }
      selected = best;
      drawAll();
    });
  }
  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input,select,textarea')) return;
    if (e.key === ' ') { e.preventDefault(); togglePlay(); }
    else if (e.key === '.') { e.preventDefault(); stepOnce(); }
  };
  window.addEventListener('keydown', onKey);
  drawAll();

  return () => {
    unfocus();
    cancelAnimationFrame(loop);
    cancelAnimationFrame(raf);
    window.clearTimeout(urlTimer);
    for (const pn of panes) pn.destroy();
    window.removeEventListener('keydown', onKey);
  };
}
