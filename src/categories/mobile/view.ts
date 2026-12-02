import { field, h, numberInput, select } from '../../ui/dom';
import { Player } from '../../ui/player';
import { href, replaceQuery } from '../../router';
import { randomSeed } from '../../lib/rng';
import { termLink } from '../../learn/markup';
import { Guide } from '../../learn/guide';
import { reroll } from '../../lib/interesting';
import { rerollToast } from '../../ui/interesting';
import { classifyHistory, classifyWidths, MOTION_LABEL, Motion, newExtremes, paintHistory, rgb, tapePalette, TapeHistory } from '../machines/history';
import { bigNumberInput, machineFrame } from '../machines/frame';
import { chunked, mountSpaceGallery } from '../machines/gallery';
import { TapeInit } from '../turing/model';
import { EXTENDED_MOBILE_EXAMPLES } from './examples';
import { MobileCase, MobileKind, mobileNumber, mobileRuleCount, mobileTable, mobileWidths, runMobile } from './model';

interface MobileParams {
  kind: MobileKind;
  n: number;
  init: TapeInit['kind'];
  pattern: string;
  width: number;
  seed: number;
  steps: number;
  view: 'all' | 'compressed';
}

export const MOBILE_NOTABLE: Record<MobileKind, { n: number; note: string; steps?: number; view?: 'compressed' }[]> = {
  simple: [
    { n: 1587, note: 'Nested: the active cell sweeps out ever wider' },
    { n: 4142, note: 'Nested growth' },
    { n: 6174, note: 'Nested growth' },
    { n: 0, note: 'Runs off to the left' },
  ],
  extended: EXTENDED_MOBILE_EXAMPLES.map((x) => ({ n: x.n, note: x.note, steps: x.steps, view: 'compressed' as const })),
};

const GUIDE: Guide = {
  intro: 'A [[mobile-automaton]] is a row of cells like a cellular automaton, but only one cell, the [[active-cell]] (grey square), is updated at each step. It looks at itself and its two neighbours, and the rule (pictured under the title) says what to write and whether the active cell moves left or right. Each row of the picture is the row of cells at one moment.',
  tries: [
    { label: 'Rule 1587: a nested pattern from a blank row', href: '#/mobile?n=1587&t=400' },
    { label: 'The same rule, compressed to steps that reach new cells', href: '#/mobile?n=1587&t=6000&view=compressed' },
    { label: 'All 65,536 simple rules, uneven growth only', href: '#/mobile/gallery?kind=simple&filter=growing' },
    { label: 'An extended rule (rewrites all three cells) that looks random', href: '#/mobile?kind=extended&n=874557210&t=3000&view=compressed' },
    { label: 'Page through extended rules', href: '#/mobile/gallery?kind=extended' },
  ],
  learn: [{ label: 'Mobile automata', topic: 'mobile' }, { label: 'Head motion and behaviour', topic: 'machine-behaviour' }],
};

function readParams(q: URLSearchParams): MobileParams {
  const num = (key: string, d: number) => (q.has(key) && Number.isFinite(Number(q.get(key))) ? Number(q.get(key)) : d);
  const kind: MobileKind = q.get('kind') === 'extended' ? 'extended' : 'simple';
  const init = (q.get('init') as TapeInit['kind']) || 'blank';
  return {
    kind,
    n: Math.max(0, Math.min(mobileRuleCount(kind) - 1, Math.floor(num('n', kind === 'simple' ? 1587 : MOBILE_NOTABLE.extended[0]?.n ?? 0)))),
    init: ['blank', 'random', 'pattern'].includes(init) ? init : 'blank',
    pattern: q.get('pat') ?? '1',
    width: Math.max(1, Math.min(400, num('w', 21))),
    seed: num('seed', 1),
    steps: Math.max(1, Math.min(50000, num('t', 300))),
    view: q.get('view') === 'compressed' ? 'compressed' : 'all',
  };
}

function toQuery(p: MobileParams): URLSearchParams {
  const q = new URLSearchParams({ kind: p.kind, n: String(p.n), t: String(p.steps) });
  if (p.init !== 'blank') q.set('init', p.init);
  if (p.init === 'pattern') q.set('pat', p.pattern);
  if (p.init === 'random') { q.set('w', String(p.width)); q.set('seed', String(p.seed)); }
  if (p.view === 'compressed') q.set('view', 'compressed');
  return q;
}

const initOf = (p: MobileParams): TapeInit => (p.init === 'random' ? { kind: 'random', width: p.width, seed: p.seed } : p.init === 'pattern' ? { kind: 'pattern', pattern: p.pattern } : { kind: 'blank' });

const ACTIVE = 'rgb(150,150,150)';

/** One picture per neighbourhood: above, the three cells with the active one marked; below, the result and where the active cell goes. */
export function mobileRuleIcon(kind: MobileKind, n: number, onChange?: (n: number) => void): HTMLElement {
  const cases = mobileTable({ kind, n });
  const pal = tapePalette(2);
  const edit = (i: number, patch: Partial<MobileCase>) => {
    if (!onChange) return;
    onChange(mobileNumber(kind, cases.map((c, j) => (j === i ? { ...c, ...patch } : c))));
  };
  return h('div', { class: `tm-icon ${onChange ? 'editable' : ''}` }, cases.map((c, i) => {
    const top = [(c.nbhd >> 2) & 1, (c.nbhd >> 1) & 1, c.nbhd & 1];
    const dot = () => h('b', { class: 'tm-dot', style: { background: ACTIVE } });
    const outCell = (j: number) => {
      const editable = kind === 'extended' || j === 1;
      return h('i', {
        class: `tm-cell ${editable ? '' : 'fixed'}`,
        style: { background: rgb(pal[c.out[j]]) },
        title: onChange ? (editable ? 'New colour (click to flip)' : (j - 1 === c.move ? 'The active cell moves here' : 'Click to move this way instead')) : undefined,
        onclick: () => {
          if (editable && !(j !== 1 && kind === 'simple')) { const out = [...c.out] as MobileCase['out']; out[j] ^= 1; edit(i, { out }); }
        },
      }, j - 1 === c.move ? dot() : null);
    };
    return h('div', { class: 'tm-case', title: `Neighbourhood ${top.join('')}: becomes ${kind === 'simple' ? c.out[1] : c.out.join('')}, active cell moves ${c.move < 0 ? 'left' : 'right'}` },
      h('div', { class: 'tm-row' }, top.map((v, j) => h('i', { class: 'tm-cell', style: { background: rgb(pal[v]) } }, j === 1 ? dot() : null))),
      h('div', { class: 'tm-row' }, [0, 1, 2].map(outCell)),
      h('button', { class: 'tm-move', title: onChange ? 'Flip the direction' : '', onclick: () => edit(i, { move: c.move === 1 ? -1 : 1 }) }, c.move < 0 ? '◀' : '▶'));
  }));
}

export function mountMobileExplorer(root: HTMLElement, q: URLSearchParams): () => void {
  const p = readParams(q);
  const canvas = h('canvas', {});
  let hst: TapeHistory;
  let times: number[] = [];
  const player = new Player((y) => { if (hst) paintHistory(canvas, hst, { palette: tapePalette(2), times, upTo: times[y] ?? 0 }); }, 'row');
  const ruleBox = h('div', { class: 'tm-rulebox' });
  const max = () => mobileRuleCount(p.kind) - 1;
  const codeInput = bigNumberInput(p.n, max(), (v) => { p.n = v; run(); });
  const chips = h('div', { class: 'chips' });
  const spaceNote = h('small', { class: 'hint' });

  const run = (animate = false) => {
    const t0 = performance.now();
    hst = runMobile({ kind: p.kind, n: p.n }, p.steps, initOf(p));
    times = p.view === 'compressed' ? newExtremes(hst) : Array.from({ length: hst.steps + 1 }, (_, t) => t);
    const ms = performance.now() - t0;
    frame.title.textContent = `${p.kind === 'simple' ? 'Mobile automaton' : 'Extended mobile automaton'} ${p.n}`;
    const m = classifyHistory(hst);
    frame.badge.textContent = MOTION_LABEL[m];
    frame.badge.className = `tag behaviour mc-${m}`;
    frame.badge.href = '#/learn/machine-behaviour';
    frame.perf.textContent = `${(hst.max - hst.min + 1).toLocaleString()} cells × ${hst.steps.toLocaleString()} steps${p.view === 'compressed' ? ` · ${times.length} rows shown` : ''} · CPU ${ms.toFixed(1)} ms`;
    ruleBox.replaceChildren(mobileRuleIcon(p.kind, p.n, (n) => { p.n = n; run(); }));
    codeInput.value = String(p.n);
    codeInput.max = String(max());
    spaceNote.textContent = `0 – ${max().toLocaleString()}`;
    chips.replaceChildren(...MOBILE_NOTABLE[p.kind].map((x) =>
      h('button', { class: 'chip', title: x.note, onclick: () => { p.n = x.n; if (x.steps) p.steps = x.steps; if (x.view) p.view = x.view; stepsInput.value = String(p.steps); viewSel.value = p.view; run(); } }, String(x.n))));
    replaceQuery('mobile', toQuery(p));
    player.setTotal(times.length - 1, animate ? 0 : times.length - 1);
    frame.fit();
    if (animate) player.play(true);
    patternField.hidden = p.init !== 'pattern';
    randomFields.hidden = p.init !== 'random';
  };

  const stepsInput = numberInput(p.steps, 1, 50000, (v) => { p.steps = v; run(); });
  const viewSel = select<MobileParams['view']>(p.view, [['all', 'Every step'], ['compressed', 'Only steps reaching new cells (compressed)']], (v) => { p.view = v; run(); });
  const patternInput = h('input', { type: 'text', value: p.pattern, spellcheck: false });
  patternInput.addEventListener('change', () => { p.pattern = patternInput.value.replace(/[^01]/g, '') || '1'; patternInput.value = p.pattern; run(); });
  const seedInput = numberInput(p.seed, 0, 999999999, (v) => { p.seed = v; run(); });
  const patternField = field('Pattern', patternInput, '0s and 1s, centred on the active cell');
  const randomFields = h('div', {},
    field('Random cells', numberInput(p.width, 1, 400, (v) => { p.width = v; run(); })),
    field('Seed', h('div', { class: 'row' }, seedInput, h('button', { class: 'btn', title: 'New random seed', onclick: () => { p.seed = randomSeed(); seedInput.value = String(p.seed); run(); } }, '🎲'))));
  const go = (d: number) => { const m = max() + 1; p.n = (p.n + d + m) % m; run(); };

  const sections = [
    h('section', {},
      h('h3', {}, termLink('mobile-automaton', 'Rule')),
      field('Kind', select<MobileKind>(p.kind, [['simple', 'Simple: rewrites the active cell (65,536)'], ['extended', 'Extended: rewrites all three cells (4.3 billion)']], (v) => { p.kind = v; p.n = MOBILE_NOTABLE[v][0]?.n ?? 0; run(); })),
      h('div', { class: 'row' },
        h('button', { class: 'btn icon', title: 'Previous rule ([)', onclick: () => go(-1) }, '◀'),
        codeInput,
        h('button', { class: 'btn icon', title: 'Next rule (])', onclick: () => go(1) }, '▶'),
        h('button', { class: 'btn', title: 'Random rule', onclick: () => {
          const scratch = new Uint8Array(2 * SCAN_STEPS + 5);
          const r = reroll(() => Math.floor(Math.random() * (max() + 1)), (n) => { const [a, b] = mobileWidths({ kind: p.kind, n }, SCAN_STEPS, scratch); return classifyWidths(a, b) === 'growing'; });
          rerollToast(r);
          p.n = r.value; run();
        } }, '🎲')),
      spaceNote, h('small', { class: 'hint' }, 'Notable:'), chips),
    h('section', {},
      h('h3', {}, termLink('initial-condition', 'Initial condition')),
      field('Start from', select<TapeInit['kind']>(p.init, [['blank', 'All white'], ['random', 'Random cells'], ['pattern', 'Custom pattern']], (v) => { p.init = v; run(); })),
      patternField, randomFields),
    h('section', {},
      h('h3', {}, 'Evolution'),
      field('Steps', stepsInput),
      field(termLink('compressed-view', 'Show'), viewSel)),
  ];

  const frame = machineFrame({
    category: 'mobile', crumbs: ['Cellular automata', 'Variants', 'Mobile automata'], guide: GUIDE, sections,
    galleryHref: href('mobile/gallery', { kind: p.kind }), player, canvas, ruleBox,
    bookmark: () => ({ title: `Mobile automaton ${p.n}${p.kind === 'extended' ? ' (extended)' : ''}`, query: toQuery(p).toString() }),
    step: go,
  });
  root.append(frame.el);
  run(q.get('play') === '1');
  return () => frame.destroy();
}

const CLASSES: { key: Motion; label: string }[] = (['confined', 'steady', 'growing'] as Motion[]).map((key) => ({ key, label: MOTION_LABEL[key] }));
const SCAN_STEPS = 400;

export function mountMobileGallery(root: HTMLElement, q: URLSearchParams): () => void {
  const kind: MobileKind = q.get('kind') === 'extended' ? 'extended' : 'simple';
  const total = mobileRuleCount(kind);
  const scratch = new Uint8Array(2 * SCAN_STEPS + 5);
  const steps = 80;
  const kindSel = select<MobileKind>(kind, [['simple', 'Simple (65,536)'], ['extended', 'Extended (4.3 billion)']], (v) => { location.hash = href('mobile/gallery', { kind: v }); });
  return mountSpaceGallery(root, {
    path: 'mobile/gallery',
    base: { kind },
    title: kind === 'simple' ? 'Mobile automata: all 65,536 simple rules' : 'Extended mobile automata',
    total,
    toolbar: [h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Kind'), kindSel)],
    intro: h('p', { class: 'muted' }, `Each picture is ${steps} steps from an all-white row. `,
      kind === 'extended' ? 'This space is too big to sort by behaviour here; page through it or jump to random pages. Most rules run straight off to one side. ' : '',
      h('a', { href: '#/learn/mobile' }, 'How the numbering works')),
    paint: (c, n) => paintHistory(c, runMobile({ kind, n }, steps), { palette: tapePalette(2), maxScale: 1 }),
    aspect: 1,
    classes: CLASSES,
    boring: ['confined', 'steady'],
    classify: (n) => { const [a, b] = mobileWidths({ kind, n }, SCAN_STEPS, scratch); return classifyWidths(a, b); },
    scan: kind === 'simple' ? async (out, progress, cancelled) => {
      await chunked(total, (n) => {
        const [a, b] = mobileWidths({ kind, n }, SCAN_STEPS, scratch);
        out[n] = CLASSES.findIndex((c) => c.key === classifyWidths(a, b));
      }, progress, cancelled);
    } : undefined,
    scanKey: `mobile-${kind}`,
    open: (n) => href('mobile', { kind, n }),
  }, q);
}
