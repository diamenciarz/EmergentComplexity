import type { Topic } from './topics';
import { h } from '../ui/dom';
import { href } from '../router';
import { fillInit, formatRule, LifeRule, LifeSim, nextCell, parseRLE, parseRule, stampPattern, ALIVE } from '../categories/life/model';
import { paintCells, ruleTable } from '../categories/life/view';

/** Learn pages and widgets for Life-like automata. */

// ------------------------------------------------------------- live figures

interface MiniSpec { label: string; rule: string; rle?: string; soup?: { density: number; area: number; seed: number }; n: number; reset?: number; delay?: number; caption?: string; q?: Record<string, string | number> }

/** A small animated CPU run that stops when it leaves the page and restarts after `reset` steps. */
function liveMini(s: MiniSpec): HTMLElement {
  const rule = parseRule(s.rule);
  const c = h('canvas', {});
  let sim: LifeSim;
  const start = () => {
    sim = new LifeSim(s.n, rule);
    if (s.rle) stampPattern(sim.a, s.n, parseRLE(s.rle), s.n / 2, s.n / 2);
    else if (s.soup) fillInit(sim.a, s.n, { init: 'soup', ...s.soup, pattern: '' });
  };
  start();
  let ticks = 0;
  const tick = () => {
    if (!c.isConnected && ticks > 0) return;
    ticks++;
    if (s.reset && sim.steps >= s.reset) start(); else if (ticks > 1) sim.step();
    paintCells(c, sim.a, s.n, rule.states, 'age', false);
    setTimeout(tick, s.delay ?? 120);
  };
  setTimeout(tick, 0);
  const q = s.q ?? (s.rle ? { r: formatRule(rule), init: 'pattern' } : { r: formatRule(rule), seed: s.soup?.seed ?? 1 });
  return h('figure', {}, c, h('figcaption', {}, h('a', { href: href('life', q) }, s.label), s.caption ? h('div', {}, s.caption) : ''));
}

const figs = (list: MiniSpec[]) => () => h('div', { class: 'lf-fig' }, list.map(liveMini));

// ------------------------------------------------------- step-by-hand widget

const STEP_RULES = ['B3/S23', 'B36/S23', 'B2/S', 'B3678/S34678', 'B1/S1V'];
const STEP_PATTERNS: [string, string][] = [['Glider', 'bob$2bo$3o!'], ['Blinker', '3o!'], ['R-pentomino', 'b2o$2o$bo!'], ['Block', '2o$2o!'], ['Empty', '']];

/**
 * A small grid you can click. Each cell can show its live-neighbour count,
 * and outlines preview which cells are born (green) or die (red) next step.
 */
export function lifeStepper(): HTMLElement {
  const N = 12;
  let rule: LifeRule = parseRule('B3/S23');
  let a = new Uint32Array(N * N);
  let start = a.slice();
  let showCounts = true;
  let steps = 0;
  const grid = h('div', { class: 'lf-step-grid', style: { gridTemplateColumns: `repeat(${N}, 1fr)` } });
  const info = h('div', { class: 'small muted' });
  const count = (x: number, y: number) => {
    let c = 0;
    const vn = rule.nbhd === 'vn';
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if ((!dx && !dy) || (vn && dx && dy)) continue;
      if ((a[((y + dy + N) % N) * N + ((x + dx + N) % N)] & 255) === 1) c++;
    }
    return c;
  };
  const render = () => {
    grid.replaceChildren(...Array.from({ length: N * N }, (_, i) => {
      const x = i % N, y = Math.floor(i / N);
      const alive = (a[i] & 255) === 1;
      const c = count(x, y);
      const next = (nextCell(a[i], c, rule) & 255) === 1;
      const cls = `lf-cell${alive ? ' alive' : ''}${alive && !next ? ' dies' : ''}${!alive && next ? ' born' : ''}`;
      const b = h('button', { class: cls, title: `${c} live neighbour${c === 1 ? '' : 's'}: ${alive ? (next ? 'survives' : 'dies') : next ? 'is born' : 'stays dead'}` }, showCounts && (c || alive) ? String(c) : '');
      b.addEventListener('click', () => { a[i] = alive ? 0 : ALIVE; start = a.slice(); steps = 0; render(); });
      return b;
    }));
    let born = 0, dies = 0;
    for (let i = 0; i < N * N; i++) {
      const alive = (a[i] & 255) === 1, next = (nextCell(a[i], count(i % N, Math.floor(i / N)), rule) & 255) === 1;
      if (alive && !next) dies++;
      if (!alive && next) born++;
    }
    info.textContent = `Step ${steps}. Next step: ${born} cell${born === 1 ? '' : 's'} born (green outline), ${dies} die${dies === 1 ? 's' : ''} (red outline). Click cells to change them.`;
    table.render();
  };
  const table = ruleTable(() => rule, () => {}, true);
  const step = () => {
    const b = new Uint32Array(N * N);
    for (let i = 0; i < N * N; i++) b[i] = nextCell(a[i], count(i % N, Math.floor(i / N)), rule);
    a = b;
    steps++;
    render();
  };
  const load = (rle: string) => {
    a = new Uint32Array(N * N);
    if (rle) stampPattern(a, N, parseRLE(rle), N / 2, N / 2);
    start = a.slice();
    steps = 0;
    render();
  };
  const ruleSel = h('select', {}, STEP_RULES.map((r) => h('option', { value: r }, r)));
  ruleSel.addEventListener('change', () => { rule = parseRule(ruleSel.value); render(); });
  const patSel = h('select', {}, STEP_PATTERNS.map(([name, rle]) => h('option', { value: rle }, name)));
  patSel.addEventListener('change', () => load(patSel.value));
  const countsBox = h('input', { type: 'checkbox', checked: true });
  countsBox.addEventListener('change', () => { showCounts = countsBox.checked; render(); });
  load(STEP_PATTERNS[0][1]);
  return h('figure', { class: 'cv-widget lf-stepper' },
    h('div', { class: 'row' },
      h('button', { class: 'btn primary', onclick: step }, 'Step'),
      h('button', { class: 'btn', onclick: () => { a = start.slice(); steps = 0; render(); } }, 'Back to start'),
      h('label', { class: 'small' }, 'Rule ', ruleSel), h('label', { class: 'small' }, 'Start ', patSel),
      h('label', { class: 'check small' }, countsBox, 'Show counts')),
    h('div', { class: 'lf-step-body' }, grid, h('div', {}, table.el, info)),
    h('figcaption', {}, 'Each number is how many of the cell’s neighbours are alive right now. The rule table says what each count does: the B row for dead cells, the S row for live ones. All cells look at the same moment, then all change together. The grid wraps around at the edges.'));
}

/** The Moore and von Neumann neighbourhoods as two little diagrams. */
export function neighbourhoods(): HTMLElement {
  const pic = (vn: boolean, label: string, note: string) => h('figure', { class: 'lf-nb' },
    h('div', { class: 'lf-nb-grid' }, Array.from({ length: 25 }, (_, i) => {
      const x = (i % 5) - 2, y = Math.floor(i / 5) - 2;
      const centre = !x && !y, nb = Math.abs(x) <= 1 && Math.abs(y) <= 1 && !centre && (!vn || !(x && y));
      return h('span', { class: centre ? 'c' : nb ? 'n' : '' });
    })),
    h('figcaption', {}, h('strong', {}, label), h('div', {}, note)));
  return h('div', { class: 'lf-nbs' },
    pic(false, 'Moore', '8 neighbours: the ring of cells touching the centre, corners included. Counts 0 to 8.'),
    pic(true, 'von Neumann', '4 neighbours: up, down, left, right. Counts 0 to 4.'));
}

// ------------------------------------------------------------------- topics

const LIFE = 'B3/S23';

export const LIFE_TOPICS: Topic[] = [
  {
    id: 'life',
    section: 'Cellular automata',
    title: 'Life-like automata',
    summary: 'Game of Life and its relatives: cells on a grid that are born or survive depending on how many neighbours are alive.',
    blocks: [
      'In 1970 the mathematician John Conway designed a cellular automaton on a square grid and Martin Gardner described it in *Scientific American*. It became the most famous one of all: the **Game of Life**. Each cell is alive or dead. At every step each cell counts how many of its eight neighbours are alive, and then:',
      { list: [
        'a **dead** cell with exactly 3 live neighbours is **born**;',
        'a **live** cell with 2 or 3 live neighbours **survives**;',
        'every other live cell **dies** (of loneliness with 0 or 1, of overcrowding with 4 or more).',
      ] },
      'Every cell does this at the same moment, so the whole grid moves forward one step at a time, just like the one-dimensional automata, except that time is now animation instead of the downward direction of a picture.',
      { h: 'Step through it by hand' },
      { widget: lifeStepper },
      { h: 'B/S notation' },
      'Life only cares about *how many* neighbours are alive, not which ones, and it treats live and dead cells differently. Rules like this are called [[outer-totalistic]]: totalistic in the neighbours ("outer" cells), with the centre cell’s own state looked at separately. Each such rule is fully described by two lists of counts, written in [[b-s-notation]]: **B** for the counts at which dead cells are born, **S** for the counts at which live cells survive. Life is ' + '`' + LIFE + '`' + '. HighLife, `B36/S23`, adds births at 6. Seeds, `B2/S`, has no survival at all.',
      'Every count from 0 to 8 is either in a list or not, so there are 2⁹ choices for B and 2⁹ for S: 2¹⁸ = **262,144** Life-like rules. This app numbers them as (birth bits) + 512 × (survival bits), with bit c set when count c is in the list, so Life is 8 + 512 × 12 = 6,152. Unlike the elementary rule numbers this is not a standard numbering, just a way to page through the space.',
      { h: 'Neighbourhoods' },
      { widget: neighbourhoods },
      'With the [[moore-neighbourhood]] a cell sees 8 others; with the [[von-neumann-neighbourhood]] only the 4 that share an edge, which leaves 2¹⁰ = 1,024 rules. Von Neumann rules tend to make diamond shapes, because information spreads one step along the axes per tick.',
      { h: 'Generations: more than two states' },
      'A [[generations-rule]] keeps B and S but adds dying states. A live cell that fails to survive does not vanish at once: it ages through the extra states, one per step, and only then is dead. Dying cells don’t count as live neighbours and can’t be reborn until they are fully dead. The rule is written with a third part: Brian’s Brain is `B2/S/C3` (3 states: dead, alive, dying). The refractory period is what lets Brian’s Brain fill up with fast-moving “spaceships” that never settle.',
      { h: 'What random soups do' },
      'Start from a random [[soup]] and rules fall into the same broad [[class|behaviour classes]] as one-dimensional automata. Some die out or freeze, some repeat, some boil forever, and a few, like Life, build small persistent objects in a sea of empty space:',
      { widget: figs([
        { label: 'Life B3/S23', rule: 'B3/S23', soup: { density: 0.35, area: 1, seed: 4 }, n: 96, reset: 600, delay: 60, caption: 'settles into still lifes, blinkers and gliders' },
        { label: 'Seeds B2/S', rule: 'B2/S', soup: { density: 0.05, area: 0.3, seed: 2 }, n: 96, reset: 120, delay: 80, caption: 'explodes and boils forever' },
        { label: 'Day & Night', rule: 'B3678/S34678', soup: { density: 0.5, area: 1, seed: 2 }, n: 96, reset: 600, delay: 60, caption: 'islands of both colours' },
        { label: 'Maze B3/S12345', rule: 'B3/S12345', soup: { density: 0.4, area: 0.2, seed: 3 }, n: 96, reset: 300, delay: 60, caption: 'grows into corridors' },
        { label: 'Life without death', rule: 'B3/S012345678', soup: { density: 0.4, area: 0.15, seed: 6 }, n: 96, reset: 300, delay: 60, caption: 'only grows' },
        { label: 'Brian’s Brain', rule: 'B2/S/C3', soup: { density: 0.15, area: 1, seed: 3 }, n: 96, reset: 600, delay: 60, caption: 'three states; never settles' },
      ]) },
      'Day & Night, `B3678/S34678`, has a special symmetry: if you swap live and dead everywhere, the rule stays the same. A cell born with 3, 6, 7 or 8 live neighbours corresponds, after the swap, to a cell that survives with 5, 2, 1 or 0 dead neighbours… which works out exactly. So dark islands in a light sea behave like light islands in a dark sea.',
      { note: 'Rules with B0 are odd: a dead cell with no live neighbours is born, so empty space switches on all at once. On an infinite grid such rules are usually simulated by flipping the meaning of the colours every other step; here they are shown as they are, so they flash.' },
      { h: 'Experiments' },
      { tryit: [
        { label: 'Game of Life from a random soup', href: '#/life?r=B3/S23&seed=1', note: 'how long until it settles? Try a bigger grid' },
        { label: 'Life with a small soup in empty space', href: '#/life?r=B3/S23&a=0.15&seed=5', note: 'watch gliders escape from the debris' },
        { label: 'Turn on birth at 6 (HighLife)', href: '#/life?r=B36/S23&seed=1', note: 'does anything look different?' },
        { label: 'Brian’s Brain', href: '#/life?r=B2/S/C3&d=0.2&seed=3' },
        { label: 'Von Neumann B1/S1 from one dot', href: '#/life?r=B1/S1V&a=0.01&d=1', note: 'a nested pattern, like rule 90 in 2D' },
        { label: 'All 1,024 von Neumann rules', href: '#/life/gallery?space=vn' },
        { label: 'All 262,144 rules, sparse activity only', href: '#/life/gallery?space=moore&filter=sparse', note: 'the scan runs on the GPU; look for gliders among the results' },
      ] },
    ],
  },
  {
    id: 'life-objects',
    section: 'Cellular automata',
    title: 'Gliders, guns and other creatures',
    summary: 'Still lifes, oscillators, spaceships, guns and methuselahs: the zoo of objects that emerge in the Game of Life.',
    blocks: [
      'Run Life from a random soup and the chaos does not last. It burns out into a scattering of small objects that either sit still, blink, or travel. People have catalogued tens of thousands of them. They fall into a few families:',
      { h: 'Still lifes and oscillators' },
      'A [[still-life]] is a pattern that never changes: every live cell has 2 or 3 live neighbours and no dead cell has exactly 3. An [[oscillator]] returns to its starting shape after a fixed number of steps, its period.',
      { widget: figs([
        { label: 'Block', rule: LIFE, rle: '2o$2o!', n: 8, caption: 'still life' },
        { label: 'Beehive', rule: LIFE, rle: 'b2o$o2bo$b2o!', n: 10, caption: 'still life' },
        { label: 'Blinker', rule: LIFE, rle: '3o!', n: 9, delay: 400, caption: 'period 2' },
        { label: 'Toad', rule: LIFE, rle: 'b3o$3o!', n: 10, delay: 400, caption: 'period 2' },
        { label: 'Pulsar', rule: LIFE, rle: '2b3o3b3o2b2$o4bobo4bo$o4bobo4bo$o4bobo4bo$2b3o3b3o2b2$2b3o3b3o2b$o4bobo4bo$o4bobo4bo$o4bobo4bo2$2b3o3b3o!', n: 19, delay: 400, caption: 'period 3', q: { r: LIFE, init: 'pattern', p: 'pulsar', n: 64 } },
      ]) },
      { h: 'Spaceships' },
      'A [[spaceship]] returns to its own shape *shifted* across the grid. The [[glider]] is the smallest: five cells that move one cell diagonally every 4 steps. Speeds in Life are measured against the fastest anything can go, one cell per step, called c (the “speed of light”, since no influence can spread faster). The glider moves at c/4 and the lightweight spaceship at c/2.',
      { widget: figs([
        { label: 'Glider', rule: LIFE, rle: 'bob$2bo$3o!', n: 16, delay: 150, caption: 'c/4 diagonally', q: { r: LIFE, init: 'pattern', p: 'glider', n: 64 } },
        { label: 'Lightweight spaceship', rule: LIFE, rle: 'bo2bo$o4b$o3bo$4o!', n: 24, delay: 150, caption: 'c/2 sideways', q: { r: LIFE, init: 'pattern', p: 'lwss', n: 64 } },
      ]) },
      'Gliders are the 2D version of the [[localized-structure|localized structures]] of rule 110: lumps of order that move through empty space and interact when they meet.',
      { h: 'Guns and unlimited growth' },
      'Conway originally guessed that no pattern could grow forever. In 1970 Bill Gosper proved him wrong with the [[glider-gun]]: a machine of two shuttling parts that fires a new glider every 30 steps, so the population grows without limit.',
      { widget: figs([
        { label: 'Gosper glider gun', rule: LIFE, rle: '24bo11b$22bobo11b$12b2o6b2o12b2o$11bo3bo4b2o12b2o$2o8bo5bo3b2o14b$2o8bo3bob2o4bobo11b$10bo5bo7bo11b$11bo3bo20b$12b2o!', n: 64, reset: 150, delay: 60, caption: 'one glider every 30 steps', q: { r: LIFE, init: 'pattern', p: 'gun', n: 256 } },
      ]) },
      { h: 'Methuselahs' },
      'A [[methuselah]] is a tiny pattern that takes a very long time to settle. The R-pentomino has just five cells but keeps changing for 1,103 steps, ending as 116 live cells plus six gliders that fly off forever. Acorn, with seven cells, lasts 5,206 steps. Diehard does the opposite: after 130 steps it disappears completely. There is no shortcut for predicting any of this: you have to run it, which is [[irreducibility|computational irreducibility]] at work.',
      { widget: figs([
        { label: 'R-pentomino', rule: LIFE, rle: 'b2o$2o$bo!', n: 128, reset: 1200, delay: 30, caption: '1,103 steps to settle', q: { r: LIFE, init: 'pattern', p: 'rpent', n: 512 } },
        { label: 'Diehard', rule: LIFE, rle: '6bob$2o6b$bo3b3o!', n: 48, reset: 140, delay: 80, caption: 'gone after 130 steps', q: { r: LIFE, init: 'pattern', p: 'diehard', n: 128 } },
      ]) },
      { h: 'Life is a computer' },
      'Gliders can carry signals, guns can make streams of them, and colliding streams can act as logic gates: two streams crossing can destroy each other (one or the other but not both survives: an AND-NOT), and a “glider eater” still life can absorb gliders. Conway and his colleagues used such parts in 1982 to argue that Life is [[universality|universal]], able to run any program, and Paul Rendell built an actual Turing machine in Life in 2000. That puts Life alongside rule 110 as an example of Wolfram’s [[computational-equivalence|principle of computational equivalence]]: a very simple rule that, once it supports moving structures, can be as powerful as any computer.',
      { h: 'Other rules, other creatures' },
      { list: [
        '**HighLife** (`B36/S23`) has a replicator: a small pattern that makes copies of itself every 12 steps, filling a widening triangle with descendants.',
        '**Day & Night** (`B3678/S34678`) has its own spaceships and oscillators, which work the same way in dark-on-light and light-on-dark.',
        '**Brian’s Brain** (`B2/S/C3`) is so full of spaceships that soups never settle at all.',
        '**Morley** (`B368/S245`) is known for its many spaceships and puffers.',
      ] },
      { h: 'Experiments' },
      { tryit: [
        { label: 'The Gosper glider gun', href: '#/life?r=B3/S23&init=pattern&p=gun&n=256', note: 'the gliders wrap around the edges and come back: what happens when they hit the gun?' },
        { label: 'R-pentomino on a big grid', href: '#/life?r=B3/S23&init=pattern&p=rpent&n=512', note: 'use 8 steps/frame and watch the population readout' },
        { label: 'HighLife’s replicator', href: '#/life?r=B36/S23&init=pattern&p=replicator&n=256' },
        { label: 'The replicator under plain Life', href: '#/life?r=B3/S23&init=pattern&p=replicator&n=256', note: 'remove birth on 6: does it still copy itself?' },
        { label: 'Draw your own', href: '#/life?r=B3/S23&init=empty&n=64', note: 'click to draw cells, then press play; use “Stamp the pattern” to drop gliders' },
      ] },
    ],
  },
];
