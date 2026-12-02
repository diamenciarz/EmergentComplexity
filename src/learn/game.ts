import { h } from '../ui/dom';
import { css } from '../categories/particles/model';
import { danger, makeWorld, ROLE_NAMES, startTick, TICKS_PER_SECOND, WorldSpec } from '../categories/game/world';

/** Learn widget: the weather of a Swarm Pilot map, worked out from its seed alone. */
export function seasonWidget(initial = 1234): HTMLElement {
  const seedIn = h('input', { type: 'number', value: String(initial), min: '0', class: 'sp-w-seed' });
  const chart = h('canvas', { class: 'sp-w-chart', width: 640, height: 120 });
  const mats = h('div', { class: 'sp-w-mats' });
  const caption = h('p', { class: 'small muted' });

  const grid = (w: WorldSpec, m: number[], ship: number[], title: string) => {
    const k = w.k;
    const g = h('div', { class: 'sp-w-grid', style: { gridTemplateColumns: `14px repeat(${k + 1}, 30px)` } });
    g.append(h('span', {}));
    for (let j = 0; j < k; j++) g.append(h('span', { class: 'sp-w-sw', style: { background: css(j) }, title: `caused by ${ROLE_NAMES[j].toLowerCase()}` }));
    g.append(h('span', { class: 'sp-w-ship', title: 'caused by the ship' }, '▲'));
    for (let i = 0; i < k; i++) {
      g.append(h('span', { class: 'sp-w-sw', style: { background: css(i) }, title: `felt by ${ROLE_NAMES[i].toLowerCase()}` }));
      for (let j = 0; j <= k; j++) {
        const v = Math.round((j < k ? m[i * k + j] : ship[i]) * 10) / 10;
        const a = Math.min(1, Math.abs(v));
        g.append(h('span', { class: 'sp-w-cell', style: { background: v >= 0 ? `rgba(34,197,94,${0.12 + 0.75 * a})` : `rgba(239,68,68,${0.12 + 0.75 * a})` }, title: v.toFixed(2) }, (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1).replace(/^0/, '')));
      }
    }
    return h('div', {}, h('strong', {}, title), g);
  };

  const render = () => {
    const seed = Math.abs(Math.round(Number(seedIn.value))) || 0;
    const w = makeWorld(seed);
    const ctx = chart.getContext('2d')!;
    const W = chart.width, H = chart.height, minutes = 10, B = 18;
    ctx.clearRect(0, 0, W, H);
    let calm = 0;
    const t0 = startTick(w);
    for (let x = 0; x < W; x++) {
      const d = danger(w, t0 + (x / W) * minutes * 60 * TICKS_PER_SECOND);
      if (d < 0.3) calm++;
      ctx.fillStyle = `hsl(${Math.round(130 - 130 * d)}, 75%, 50%)`;
      const bh = Math.max(1, d * (H - B - 4));
      ctx.fillRect(x, H - B - bh, 1, bh);
    }
    ctx.fillStyle = '#888';
    ctx.font = '11px sans-serif';
    for (let m = 0; m <= minutes; m += 2) { ctx.fillText(`${m} min`, Math.min(W - 34, (m / minutes) * W), H - 4); }
    caption.textContent = `Map ${seed}: calm for about ${Math.round((calm / W) * 100)}% of the first ten minutes of play (every map starts at its first calm moment). The season cycle is ${Math.round(w.season.p1 / TICKS_PER_SECOND)} s long, with a second, shorter wave of ${Math.round(w.season.p2 / TICKS_PER_SECOND)} s on top, so no two storms are the same.`;
    mats.replaceChildren(grid(w, w.calm, w.shipCalm, 'Calm matrix'), grid(w, w.storm, w.shipStorm, 'Storm matrix'));
  };
  seedIn.addEventListener('input', render);
  render();
  return h('div', { class: 'widget' },
    h('label', { class: 'row' }, 'Map seed ', seedIn, h('a', { class: 'btn small', href: '#/swarm-pilot', onclick: (e: Event) => { (e.currentTarget as HTMLAnchorElement).href = `#/swarm-pilot?seed=${seedIn.value}`; } }, 'Play this map')),
    chart, caption, mats,
    h('p', { class: 'small muted' }, 'Rows feel the force, columns cause it; the last column (▲) is how each colour reacts to the ship. Green pulls, red pushes. The game blends between the two matrices as the danger level rises and falls.'));
}
