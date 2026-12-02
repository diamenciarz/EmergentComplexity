import { field, h, numberInput, select } from '../../ui/dom';
import { Player } from '../../ui/player';
import { href, replaceQuery } from '../../router';
import { randomSeed } from '../../lib/rng';
import { termLink } from '../../learn/markup';
import { Guide } from '../../learn/guide';
import { classifyHistory, MOTION_LABEL, Motion, newExtremes, paintHistory, rgb, STATE_COLOURS, tapePalette, TapeHistory, classifyWidths } from '../machines/history';
import { bigNumberInput, machineFrame } from '../machines/frame';
import { chunked, mountSpaceGallery } from '../machines/gallery';
import { runTM, TapeInit, TM_SIZES, TMCase, tmNumber, tmRuleCount, tmTable, tmWidths } from './model';
import { scanTMOnGpu } from './gpu';

interface TMParams {
  s: number;
  k: number;
  n: number;
  init: TapeInit['kind'];
  pattern: string;
  width: number;
  seed: number;
  steps: number;
  view: 'all' | 'compressed';
}

/** Machines worth a look, per size. */
export const TM_NOTABLE: Record<string, { n: number; note: string; steps?: number; view?: 'compressed' }[]> = {
  '2,2': [
    { n: 2506, note: 'Nested: each excursion of the head is longer than the last, so the visited region grows like √t' },
    { n: 2947, note: 'Another nested pattern' },
    { n: 1953, note: 'Grows very slowly' },
    { n: 1447, note: 'Moves steadily to one side' },
    { n: 3546, note: 'Stays within four cells forever' },
  ],
  '3,2': [
    { n: 2139050, note: 'Nested pattern with irregular-looking bursts', steps: 1500, view: 'compressed' },
    { n: 1229585, note: 'Sweeps back and forth, growing evenly', steps: 600 },
  ],
  '2,3': [
    { n: 596440, note: 'Proved universal by Alex Smith (2007): the smallest universal Turing machine', steps: 1500, view: 'compressed' },
    { n: 599870, note: 'A close relative of 596440', steps: 1500, view: 'compressed' },
    { n: 597760, note: 'Random-looking pattern', steps: 1500, view: 'compressed' },
    { n: 1140182, note: 'Random-looking pattern', steps: 1500, view: 'compressed' },
  ],
};

const TM_GUIDE: Guide = {
  intro: 'A [[turing-machine]] is a head (the coloured square) sitting on a row of cells, the [[tape]]. The head has a [[head-state|state]], shown by its colour. At each step it reads the cell under it and, depending on that colour and its state, writes a new colour, moves one cell left or right and changes state. Each row of the picture is the whole tape at one moment; time runs down the page. The small pictures under the title are the rule: one case for each state and colour.',
  tries: [
    { label: 'Machine 2506: a nested pattern from a blank tape', href: '#/turing?s=2&k=2&n=2506&t=400' },
    { label: 'Compressed view: only the steps where the head reaches new ground', href: '#/turing?s=2&k=2&n=2506&t=4000&view=compressed' },
    { label: 'Wolfram’s 2,3 machine 596440, proved universal', href: '#/turing?s=2&k=3&n=596440&t=1500&view=compressed' },
    { label: 'All 4,096 two-state machines, uneven growth only', href: '#/turing/gallery?s=2&k=2&filter=growing' },
    { label: 'Click a case in the rule to change it', href: '#/turing?s=2&k=2&n=2506' },
  ],
  learn: [{ label: 'Turing machines', topic: 'turing' }, { label: 'Head motion and behaviour', topic: 'machine-behaviour' }],
};

const sizeKey = (s: number, k: number) => `${s},${k}`;
const validSize = (s: number, k: number) => TM_SIZES.some(([a, b]) => a === s && b === k);

function readParams(q: URLSearchParams): TMParams {
  const num = (key: string, d: number) => (q.has(key) && Number.isFinite(Number(q.get(key))) ? Number(q.get(key)) : d);
  let s = num('s', 2), k = num('k', 2);
  if (!validSize(s, k)) { s = 2; k = 2; }
  const init = (q.get('init') as TapeInit['kind']) || 'blank';
  return {
    s, k,
    n: Math.max(0, Math.min(tmRuleCount(s, k) - 1, Math.floor(num('n', s === 2 && k === 3 ? 596440 : 2506)))),
    init: ['blank', 'random', 'pattern'].includes(init) ? init : 'blank',
    pattern: q.get('pat') ?? '1101',
    width: Math.max(1, Math.min(400, num('w', 21))),
    seed: num('seed', 1),
    steps: Math.max(1, Math.min(20000, num('t', 300))),
    view: q.get('view') === 'compressed' ? 'compressed' : 'all',
  };
}

function toQuery(p: TMParams): URLSearchParams {
  const q = new URLSearchParams({ s: String(p.s), k: String(p.k), n: String(p.n), t: String(p.steps) });
  if (p.init !== 'blank') q.set('init', p.init);
  if (p.init === 'pattern') q.set('pat', p.pattern);
  if (p.init === 'random') { q.set('w', String(p.width)); q.set('seed', String(p.seed)); }
  if (p.view === 'compressed') q.set('view', 'compressed');
  return q;
}

function initOf(p: TMParams): TapeInit {
  return p.init === 'random' ? { kind: 'random', width: p.width, seed: p.seed } : p.init === 'pattern' ? { kind: 'pattern', pattern: p.pattern } : { kind: 'blank' };
}

/**
 * The rule drawn as one small picture per case, NKS style: top, the head (in its
 * state's colour) over the colour it reads; bottom, the colour it writes and
 * where the head goes next, in its new state's colour. Clicking edits the case.
 */
export function tmRuleIcon(s: number, k: number, n: number, onChange?: (n: number) => void): HTMLElement {
  const cases = tmTable({ s, k, n });
  const pal = tapePalette(k);
  const edit = (i: number, patch: Partial<TMCase>) => {
    if (!onChange) return;
    const next = cases.map((c, j) => (j === i ? { ...c, ...patch } : c));
    onChange(tmNumber(s, k, next));
  };
  const dot = (state: number, extra: Record<string, unknown> = {}) => h('b', { class: 'tm-dot', style: { background: rgb(STATE_COLOURS[state]) }, ...extra });
  return h('div', { class: `tm-icon ${onChange ? 'editable' : ''}` }, cases.map((c, i) => {
    const outCell = h('i', { class: 'tm-cell', style: { background: rgb(pal[c.write]) }, title: onChange ? 'Written colour (click to change)' : undefined, onclick: () => edit(i, { write: (c.write + 1) % k }) });
    const slot = (side: -1 | 1) => h('i', { class: 'tm-slot', title: onChange ? (side === c.move ? 'New state (click to change)' : 'Click to move this way instead') : undefined,
      onclick: () => (side === c.move ? edit(i, { next: (c.next % s) + 1 }) : edit(i, { move: side })) },
      side === c.move ? dot(c.next) : null);
    return h('div', { class: 'tm-case', title: `State ${c.state}, reading colour ${c.read}: write ${c.write}, move ${c.move < 0 ? 'left' : 'right'}, go to state ${c.next}` },
      h('div', { class: 'tm-row' }, h('i', { class: 'tm-slot' }), h('i', { class: 'tm-cell', style: { background: rgb(pal[c.read]) } }, dot(c.state)), h('i', { class: 'tm-slot' })),
      h('div', { class: 'tm-row' }, slot(-1), outCell, slot(1)));
  }));
}

export function mountTuringExplorer(root: HTMLElement, q: URLSearchParams): () => void {
  const p = readParams(q);
  const canvas = h('canvas', {});
  let hst: TapeHistory;
  let times: number[] = [];
  const player = new Player((y) => { if (hst) paintHistory(canvas, hst, { palette: tapePalette(p.k), times, upTo: times[y] ?? 0 }); }, 'row');
  const ruleBox = h('div', { class: 'tm-rulebox' });
  const max = () => tmRuleCount(p.s, p.k) - 1;
  const codeInput = bigNumberInput(p.n, max(), (v) => { p.n = v; run(); });
  const chips = h('div', { class: 'chips' });
  const spaceNote = h('small', { class: 'hint' });

  const run = (animate = false) => {
    const t0 = performance.now();
    hst = runTM({ s: p.s, k: p.k, n: p.n }, p.steps, initOf(p));
    times = p.view === 'compressed' ? newExtremes(hst) : Array.from({ length: hst.steps + 1 }, (_, t) => t);
    const ms = performance.now() - t0;
    frame.title.textContent = `${p.s},${p.k} machine ${p.n}`;
    const m = classifyHistory(hst);
    frame.badge.textContent = MOTION_LABEL[m];
    frame.badge.className = `tag behaviour mc-${m}`;
    frame.badge.href = '#/learn/machine-behaviour';
    frame.badge.title = 'Automatic guess from how fast the visited region widens (click to learn more)';
    frame.perf.textContent = `${(hst.max - hst.min + 1).toLocaleString()} cells × ${hst.steps.toLocaleString()} steps${p.view === 'compressed' ? ` · ${times.length} rows shown` : ''} · CPU ${ms.toFixed(1)} ms`;
    ruleBox.replaceChildren(tmRuleIcon(p.s, p.k, p.n, (n) => { p.n = n; run(); }));
    codeInput.value = String(p.n);
    codeInput.max = String(max());
    spaceNote.textContent = `0 – ${max().toLocaleString()} (${p.s} state${p.s > 1 ? 's' : ''}, ${p.k} colours)`;
    chips.replaceChildren(...(TM_NOTABLE[sizeKey(p.s, p.k)] ?? []).map((x) =>
      h('button', { class: 'chip', title: x.note, onclick: () => { p.n = x.n; if (x.steps) p.steps = x.steps; if (x.view) p.view = x.view; stepsInput.value = String(p.steps); viewSel.value = p.view; run(); } }, String(x.n))));
    replaceQuery('turing', toQuery(p));
    player.setTotal(times.length - 1, animate ? 0 : times.length - 1);
    frame.fit();
    if (animate) player.play(true);
    refresh();
  };

  const sizeSel = select(sizeKey(p.s, p.k), TM_SIZES.map(([s, k]) => [sizeKey(s, k), `${s} state${s > 1 ? 's' : ''}, ${k} colours (${tmRuleCount(s, k).toLocaleString()})`] as [string, string]), (v) => {
    const [s, k] = v.split(',').map(Number);
    p.s = s; p.k = k;
    p.n = TM_NOTABLE[v]?.[0]?.n ?? 0;
    run();
  });
  const stepsInput = numberInput(p.steps, 1, 20000, (v) => { p.steps = v; run(); });
  const viewSel = select<TMParams['view']>(p.view, [['all', 'Every step'], ['compressed', 'Only steps reaching new cells (compressed)']], (v) => { p.view = v; run(); });
  const patternInput = h('input', { type: 'text', value: p.pattern, spellcheck: false });
  patternInput.addEventListener('change', () => { p.pattern = patternInput.value.replace(/[^0-2]/g, '') || '1'; patternInput.value = p.pattern; run(); });
  const seedInput = numberInput(p.seed, 0, 999999999, (v) => { p.seed = v; run(); });
  const patternField = field('Pattern', patternInput, 'Colours 0, 1 (and 2), centred under the head');
  const randomFields = h('div', {},
    field('Random cells', numberInput(p.width, 1, 400, (v) => { p.width = v; run(); })),
    field('Seed', h('div', { class: 'row' }, seedInput, h('button', { class: 'btn', title: 'New random seed', onclick: () => { p.seed = randomSeed(); seedInput.value = String(p.seed); run(); } }, '🎲'))));
  const refresh = () => {
    patternField.hidden = p.init !== 'pattern';
    randomFields.hidden = p.init !== 'random';
    sizeSel.value = sizeKey(p.s, p.k);
  };
  const go = (d: number) => { const m = max() + 1; p.n = (p.n + d + m) % m; run(); };

  const sections = [
    h('section', {},
      h('h3', {}, termLink('turing-machine', 'Machine')),
      field('Size', sizeSel),
      h('div', { class: 'row' },
        h('button', { class: 'btn icon', title: 'Previous rule ([)', onclick: () => go(-1) }, '◀'),
        codeInput,
        h('button', { class: 'btn icon', title: 'Next rule (])', onclick: () => go(1) }, '▶'),
        h('button', { class: 'btn', title: 'Random rule', onclick: () => { p.n = Math.floor(Math.random() * (max() + 1)); run(); } }, '🎲')),
      spaceNote, h('small', { class: 'hint' }, 'Notable:'), chips),
    h('section', {},
      h('h3', {}, termLink('tape', 'Tape')),
      field('Start from', select<TapeInit['kind']>(p.init, [['blank', 'Blank tape'], ['random', 'Random cells'], ['pattern', 'Custom pattern']], (v) => { p.init = v; run(); })),
      patternField, randomFields),
    h('section', {},
      h('h3', {}, 'Evolution'),
      field('Steps', stepsInput),
      field(termLink('compressed-view', 'Show'), viewSel)),
  ];

  const frame = machineFrame({
    category: 'turing', crumbs: ['Machines', 'Turing machines'], guide: TM_GUIDE, sections,
    galleryHref: href('turing/gallery', { s: p.s, k: p.k }), player, canvas, ruleBox,
    bookmark: () => ({ title: `Turing machine ${p.s},${p.k} #${p.n}`, query: toQuery(p).toString() }),
    step: go,
  });
  root.append(frame.el);
  run(q.get('play') === '1');
  return () => frame.destroy();
}

// ------------------------------------------------------------------- gallery

const TM_CLASSES: { key: Motion; label: string }[] = (['confined', 'steady', 'growing'] as Motion[]).map((key) => ({ key, label: MOTION_LABEL[key] }));
const SCAN_STEPS = 300;

export function mountTuringGallery(root: HTMLElement, q: URLSearchParams): () => void {
  let s = Number(q.get('s')) || 2, k = Number(q.get('k')) || 2;
  if (!validSize(s, k)) { s = 2; k = 2; }
  const total = tmRuleCount(s, k);
  const scanScratch = new Uint8Array(2 * SCAN_STEPS + 3);
  const sizeSel = select(sizeKey(s, k), TM_SIZES.map(([a, b]) => [sizeKey(a, b), `${a},${b} (${tmRuleCount(a, b).toLocaleString()})`] as [string, string]), (v) => {
    const [a, b] = v.split(',').map(Number);
    location.hash = href('turing/gallery', { s: a, k: b });
  });
  const steps = 80;
  return mountSpaceGallery(root, {
    path: 'turing/gallery',
    base: { s: String(s), k: String(k) },
    title: `Turing machines with ${s} state${s > 1 ? 's' : ''} and ${k} colours`,
    total,
    toolbar: [h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Size'), sizeSel)],
    intro: h('p', { class: 'muted' }, `Each picture is ${steps} steps from a blank tape, numbered as in Wolfram’s TuringMachine. `, h('a', { href: '#/learn/turing' }, 'How the numbering works')),
    paint: (c, n) => paintHistory(c, runTM({ s, k, n }, steps), { palette: tapePalette(k), maxScale: 1 }),
    aspect: 1,
    classes: TM_CLASSES,
    boring: ['confined', 'steady'],
    classify: (n) => { const [a, b] = tmWidths({ s, k, n }, SCAN_STEPS, scanScratch); return classifyWidths(a, b); },
    scan: total <= 3_000_000 ? async (out, progress, cancelled) => {
      if (await scanTMOnGpu(s, k, SCAN_STEPS, out, TM_CLASSES.map((c) => c.key))) { progress(total); return; }
      await chunked(total, (n) => {
        const [a, b] = tmWidths({ s, k, n }, SCAN_STEPS, scanScratch);
        out[n] = TM_CLASSES.findIndex((c) => c.key === classifyWidths(a, b));
      }, progress, cancelled);
    } : undefined,
    scanKey: `tm${s},${k}`,
    open: (n) => href('turing', { s, k, n }),
  }, q);
}
