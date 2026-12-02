import { h } from '../ui/dom';
import { href } from '../router';
import { COLOUR_NAMES, css, DEFAULTS, encodeMatrix, forceCurve, motionStats, ParticleSim, PRESETS, radiusFor } from '../categories/particles/model';
import { drawParticlesCpu, MOTION_LABEL } from '../categories/particles/view';
import { classifyMotion } from '../categories/particles/model';

/** Learn-page widgets for Particle Life. */

const SVG = 'http://www.w3.org/2000/svg';
function s<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, text?: string): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text) el.textContent = text;
  return el;
}

/** The force law, with sliders for the matrix entry and the size of the repulsive core. */
export function forceCurveWidget(): HTMLElement {
  let a = 0.6, beta = DEFAULTS.beta;
  const W = 560, H = 240, L = 44, R = 16, T = 14, B = 34;
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'pl-curve', role: 'img' });
  const X = (rn: number) => L + (rn / 1.2) * (W - L - R);
  const Y = (f: number) => T + ((1 - f) / 2) * (H - T - B);
  const aIn = h('input', { type: 'range', min: '-1', max: '1', step: '0.05', value: String(a), class: 'wide' });
  const bIn = h('input', { type: 'range', min: '0.05', max: '0.8', step: '0.01', value: String(beta), class: 'wide' });
  const aOut = h('strong', {}), bOut = h('strong', {});
  const caption = h('p', { class: 'small muted' });
  const render = () => {
    svg.replaceChildren();
    for (const f of [-1, -0.5, 0, 0.5, 1]) {
      svg.append(s('line', { x1: L, x2: W - R, y1: Y(f), y2: Y(f), class: 'grid', 'stroke-dasharray': f === 0 ? '' : '3 3' }));
      svg.append(s('text', { x: L - 6, y: Y(f) + 4, 'text-anchor': 'end', class: 'tick' }, f > 0 ? `+${f}` : String(f)));
    }
    for (const rn of [0, beta, 1]) {
      svg.append(s('line', { x1: X(rn), x2: X(rn), y1: T, y2: H - B, class: 'grid', 'stroke-dasharray': '3 3' }));
      svg.append(s('text', { x: X(rn), y: H - B + 16, 'text-anchor': 'middle', class: 'tick' }, rn === 0 ? '0' : rn === 1 ? 'radius' : 'β·radius'));
    }
    svg.append(s('text', { x: (L + W - R) / 2, y: H - 4, 'text-anchor': 'middle', class: 'axis' }, 'distance between the two particles'));
    svg.append(s('rect', { x: X(0), y: T, width: X(beta) - X(0), height: H - T - B, fill: 'rgba(239,68,68,0.08)' }));
    svg.append(s('rect', { x: X(beta), y: T, width: X(1) - X(beta), height: H - T - B, fill: a >= 0 ? 'rgba(34,197,94,0.08)' : 'rgba(239,68,68,0.08)' }));
    let d = '';
    for (let i = 0; i <= 240; i++) { const rn = (i / 240) * 1.2; d += `${i ? 'L' : 'M'}${X(rn).toFixed(1)},${Y(forceCurve(rn, a, beta)).toFixed(1)}`; }
    svg.append(s('path', { d, fill: 'none', stroke: 'var(--accent)', 'stroke-width': 2.5 }));
    svg.append(s('text', { x: X(beta / 2), y: T + 14, 'text-anchor': 'middle', class: 'tick' }, 'always push'));
    svg.append(s('text', { x: X((1 + beta) / 2), y: T + 14, 'text-anchor': 'middle', class: 'tick' }, a > 0 ? 'pull (a > 0)' : a < 0 ? 'push (a < 0)' : 'nothing (a = 0)'));
    svg.append(s('text', { x: X(1.1), y: T + 14, 'text-anchor': 'middle', class: 'tick' }, 'out of reach'));
    aOut.textContent = a.toFixed(2);
    bOut.textContent = beta.toFixed(2);
    caption.textContent = `Positive values pull, negative push. The strongest effect of the matrix entry is halfway between β·radius and the radius, where the curve reaches a = ${a.toFixed(2)}.`;
  };
  aIn.addEventListener('input', () => { a = Number(aIn.value); render(); });
  bIn.addEventListener('input', () => { beta = Number(bIn.value); render(); });
  render();
  return h('div', { class: 'widget' },
    h('div', { class: 'widget-title' }, 'The force one particle feels from another'),
    svg,
    h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Matrix entry a = ', aOut), aIn),
    h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Repulsion core β = ', bOut), bIn),
    caption);
}

interface DemoOptions { n?: number; neighbours?: number; caption?: string; title?: string; stepsPerFrame?: number }

/** A small live CPU simulation that stops itself when it leaves the page. */
export function liveDemo(k: number, matrix: number[], o: DemoOptions = {}): HTMLElement {
  const n = o.n ?? 400;
  const nb = o.neighbours ?? DEFAULTS.neighbours;
  const sim = new ParticleSim({ k, n, r: radiusFor(n, nb), friction: DEFAULTS.friction, force: DEFAULTS.force, beta: DEFAULTS.beta, seed: 7, matrix });
  const c = h('canvas', {});
  const readout = h('span', { class: 'small' });
  const view = { cx: 0.5, cy: 0.5, zoom: 1, dot: 1.8 };
  let frames = 0, started = false, visible = false, drawn = false;
  // Only simulate while on screen, so a page of demos stays light.
  const io = new IntersectionObserver((es) => { visible = es.some((e) => e.isIntersecting); });
  io.observe(c);
  const tick = () => {
    if (!c.isConnected) { if (started) { io.disconnect(); return; } requestAnimationFrame(tick); return; }
    started = true;
    if (!visible) {
      if (!drawn && c.clientWidth) { drawn = true; drawParticlesCpu(c, sim, view, c.clientWidth, c.clientWidth); }
      requestAnimationFrame(tick);
      return;
    }
    for (let i = 0; i < (o.stepsPerFrame ?? 2); i++) sim.step();
    const w = c.clientWidth || 260;
    drawParticlesCpu(c, sim, view, w, w);
    if (frames++ % 20 === 0) {
      const m = motionStats(sim.p.vx, sim.p.vy);
      readout.textContent = `${MOTION_LABEL[classifyMotion(m.speed, sim.params.r)]} · speed ${(m.speed / sim.params.r).toFixed(2)}`;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  const restart = h('button', { class: 'btn small', onclick: () => { sim.reset(); frames = 0; } }, 'Restart');
  return h('figure', { class: 'pl-demo' },
    o.title ? h('div', { class: 'widget-title' }, o.title) : '',
    c,
    h('div', { class: 'row' }, matrixChips(k, matrix), restart, readout),
    o.caption ? h('figcaption', {}, o.caption, ' ', h('a', { href: href('particle-life', { k, m: encodeMatrix(matrix) }) }, 'Open in the explorer')) : '');
}

/** A tiny read-only matrix with coloured row and column markers. */
export function matrixChips(k: number, m: number[]): HTMLElement {
  const cells: HTMLElement[] = [h('i', {})];
  for (let j = 0; j < k; j++) cells.push(h('i', { class: 'pl-mm-head', style: { background: css(j) } }));
  for (let i = 0; i < k; i++) {
    cells.push(h('i', { class: 'pl-mm-head', style: { background: css(i) } }));
    for (let j = 0; j < k; j++) {
      const v = m[i * k + j];
      cells.push(h('i', { title: `${COLOUR_NAMES[i]} → ${COLOUR_NAMES[j]}: ${v}`, style: { background: v >= 0 ? `rgba(34,197,94,${0.15 + 0.8 * Math.abs(v)})` : `rgba(239,68,68,${0.15 + 0.8 * Math.abs(v)})` } }));
    }
  }
  return h('span', { class: 'pl-mm', style: { gridTemplateColumns: `repeat(${k + 1}, 9px)` } }, cells);
}

/** The same two colours with an asymmetric matrix and with its symmetric average, side by side. */
export function symmetryDemo(): HTMLElement {
  const asym = [0, 1, -1, 0];
  const sym = [0, 0, 0, 0];
  return h('div', { class: 'widget' },
    h('div', { class: 'widget-title' }, 'Same colours, two matrices'),
    h('div', { class: 'pl-demo-row' },
      liveDemo(2, asym, { caption: 'Asymmetric: red is pulled towards yellow (+1) while yellow is pushed away from red (−1). Red keeps chasing, yellow keeps fleeing, and the groups never stop.' }),
      liveDemo(2, sym, { caption: 'The symmetric average of the same matrix: the +1 and −1 cancel to 0, leaving only the short-range push. Particles spread out and stop.' })));
}

/** Live examples of the motifs that make organisms. */
export function motifDemos(): HTMLElement {
  const pick = (name: string) => PRESETS.find((p) => p.name === name)!;
  const cells = pick('Cells with membranes'), snakes = pick('Snakes'), rps = pick('Rock, paper, scissors');
  return h('div', { class: 'widget' },
    h('div', { class: 'widget-title' }, 'Three motifs'),
    h('div', { class: 'pl-demo-row' },
      liveDemo(cells.k, cells.matrix, { n: 500, caption: 'Membranes: a colour that is drawn to another but repelled by itself spreads into a thin shell around it.' }),
      liveDemo(snakes.k, snakes.matrix, { n: 500, neighbours: 10, caption: 'Chains: each colour holds itself and is pulled towards the next, so blobs line up head to tail.' }),
      liveDemo(rps.k, rps.matrix, { n: 500, caption: 'Cycles: red hunts yellow, yellow hunts green, green hunts red. Nobody can ever settle.' })));
}

/** One colour with a positive and with a negative diagonal. */
export function oneColourDemo(): HTMLElement {
  return h('div', { class: 'widget' },
    h('div', { class: 'widget-title' }, 'One colour, two signs'),
    h('div', { class: 'pl-demo-row' },
      liveDemo(1, [0.8], { caption: 'A positive diagonal: the particles condense into droplets of similar size and stop.' }),
      liveDemo(1, [-0.5], { caption: 'Negative: they spread apart into an even, crystal-like layer.' })));
}
