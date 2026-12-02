import { field, h, numberInput, select } from '../../ui/dom';
import { Player } from '../../ui/player';
import { href, replaceQuery } from '../../router';
import { randomSeed, rng } from '../../lib/rng';
import { termLink } from '../../learn/markup';
import { Guide } from '../../learn/guide';
import { plot } from '../conv/plot';
import { paintRows, rgb, RGB, tapePalette } from '../machines/history';
import { machineFrame } from '../machines/frame';
import { chunked, mountSpaceGallery } from '../machines/gallery';
import { blockCount, blockList, blocksFromNumber, classifyTag, lengthAt, randomWord, runTag, TAG_LABEL, TagBehaviour, TagKind, TagRun, TagSpec } from './model';

interface TagParams {
  kind: TagKind;
  v: number;
  blocks: string[];
  init: string;
  steps: number;
  align: 'left' | 'fixed';
}

export const TAG_PRESETS: { label: string; note: string; p: Partial<TagParams> }[] = [
  { label: 'Post 00 / 1101', note: 'Emil Post’s 1921 example: remove 3, append 00 after a 0 and 1101 after a 1. From (100)⁸ it wanders for 853 steps before falling into a cycle. Whether it halts or cycles from every start is still unknown.', p: { kind: 'post', v: 3, blocks: ['00', '1101'], init: '100'.repeat(8), steps: 1000 } },
  { label: 'Post, dies after 37,910', note: 'The same system from (100)¹⁴ runs for 37,910 steps before the sequence runs out', p: { kind: 'post', v: 3, blocks: ['00', '1101'], init: '100'.repeat(14), steps: 20000 } },
  { label: 'Post 01 / 011', note: 'Remove 2: the length wanders irregularly', p: { kind: 'post', v: 2, blocks: ['01', '011'], init: '10010', steps: 1000 } },
  { label: 'NKS 2-tag', note: 'Remove 2; the block depends on both removed elements (00 → nothing, 01 → 10, 10 → 101, 11 → 101)', p: { kind: 'nks', v: 2, blocks: ['', '10', '101', '101'], init: '10010', steps: 1000 } },
  { label: 'Cyclic tag (Cook)', note: 'The example cyclic tag system from Matthew Cook’s proof that rule 110 is universal; it grows steadily', p: { kind: 'cyclic', v: 1, blocks: ['011', '10', '101'], init: '1', steps: 500 } },
  { label: 'Cyclic 11 / 0 / 110', note: 'Three blocks; the length goes up and down irregularly', p: { kind: 'cyclic', v: 1, blocks: ['11', '0', '110'], init: '1', steps: 1500 } },
];

const GUIDE: Guide = {
  intro: 'A [[tag-system]] works on a sequence of 0s and 1s, drawn as one row of white and dark cells per step, newest at the bottom. At each step it removes a fixed number of elements from the front (left) and appends a block at the end (right); which block depends on what was removed. The plot below the picture shows the length of the sequence over time.',
  tries: [
    { label: 'Post’s famous 00 / 1101 system: 853 steps of wandering, then a cycle', href: '#/tag?kind=post&v=3&b=00,1101&w=100100100100100100100100&t=1000' },
    { label: 'The same system from a longer start dies out after 37,910 steps', href: '#/tag?kind=post&v=3&b=00,1101&w=' + '100'.repeat(14) + '&t=20000' },
    { label: 'A cyclic tag system, the kind that makes rule 110 universal', href: '#/tag?kind=cyclic&b=011,10,101&w=1&t=500' },
    { label: 'Every Post system with blocks up to length 3, removing 2', href: '#/tag/gallery?kind=post&v=2' },
    { label: 'Elements kept in place instead of left-aligned', href: '#/tag?kind=post&v=2&b=01,011&w=10010&t=300&align=fixed' },
    { label: 'Only the irregular ones among 50,625 NKS 2-tag systems', href: '#/tag/gallery?kind=nks&v=2&filter=irregular' },
  ],
  learn: [{ label: 'Tag systems', topic: 'tag' }],
};

function readParams(q: URLSearchParams): TagParams {
  const num = (key: string, d: number) => (q.has(key) && Number.isFinite(Number(q.get(key))) ? Number(q.get(key)) : d);
  const kind: TagKind = (['post', 'nks', 'cyclic'] as TagKind[]).includes(q.get('kind') as TagKind) ? q.get('kind') as TagKind : 'post';
  const v = kind === 'cyclic' ? 1 : Math.max(1, Math.min(kind === 'nks' ? 3 : 5, Math.floor(num('v', kind === 'post' ? 3 : 2))));
  const def = TAG_PRESETS[0].p;
  let blocks = (q.get('b') ?? (kind === 'post' ? def.blocks!.join(',') : kind === 'nks' ? TAG_PRESETS[2].p.blocks!.join(',') : TAG_PRESETS[4].p.blocks!.join(','))).split(',').map((b) => b.replace(/[^01]/g, ''));
  const need = blockCount(kind, v);
  if (need) blocks = Array.from({ length: need }, (_, i) => blocks[i] ?? '');
  else if (!blocks.length) blocks = ['1'];
  return { kind, v, blocks, init: (q.get('w') ?? (q.has('b') ? '10010' : def.init!)).replace(/[^01]/g, '') || '1', steps: Math.max(1, Math.min(20000, num('t', q.has('b') ? 400 : def.steps!))), align: q.get('align') === 'fixed' ? 'fixed' : 'left' };
}

function toQuery(p: TagParams): URLSearchParams {
  const q = new URLSearchParams({ kind: p.kind, b: p.blocks.join(','), w: p.init, t: String(p.steps) });
  if (p.kind !== 'cyclic') q.set('v', String(p.v));
  if (p.align === 'fixed') q.set('align', 'fixed');
  return q;
}

const specOf = (p: TagParams): TagSpec => ({ kind: p.kind, v: p.v, blocks: p.blocks });

const MAX_W = 3000;

/** Paints a tag run, either left-aligned (each row starts at the left) or with elements kept in place. */
export function paintTag(canvas: HTMLCanvasElement, run: TagRun, align: 'left' | 'fixed', upTo = run.steps, o: { maxScale?: number; maxPixels?: number } = {}): void {
  let W = 1;
  if (align === 'left') for (let t = 0; t <= run.steps; t++) W = Math.max(W, lengthAt(run, t));
  else W = run.end[run.steps];
  W = Math.min(W, MAX_W);
  const pal = tapePalette(2);
  paintRows(canvas, W, run.steps + 1, (y, row) => {
    if (y > upTo) return;
    const a = run.front[y], b = run.end[y];
    const x0 = align === 'left' ? 0 : a;
    for (let i = a; i < b; i++) { const x = i - a + x0; if (x < W) row[x] = run.seq[i]; }
  }, pal, o);
}

export function tagRuleBox(p: Pick<TagParams, 'kind' | 'v' | 'blocks'>): HTMLElement {
  const pal = tapePalette(2);
  const cells = (s: string, cls = '') => h('span', { class: `tg-cells ${cls}` }, s.length ? [...s].map((c) => (c === '0' || c === '1' ? h('i', { style: { background: rgb(pal[Number(c)] as RGB) } }) : h('i', { class: 'any', title: 'any colour' }))) : h('em', { class: 'muted' }, 'nothing'));
  if (p.kind === 'cyclic') {
    return h('div', { class: 'tg-rule' }, h('span', { class: 'muted' }, 'Remove 1; if it was ', cells('1'), ' append the next block in the cycle: '),
      ...p.blocks.flatMap((b, i) => [i ? h('span', { class: 'muted' }, ' → ') : null, cells(b)]), h('span', { class: 'muted' }, ' → (repeat)'));
  }
  const removed = (i: number) => (p.kind === 'post' ? String(i) : i.toString(2).padStart(p.v, '0'));
  return h('div', { class: 'tg-rule' },
    h('span', { class: 'muted' }, `Remove ${p.v} from the front; ${p.kind === 'post' ? 'if the first was' : 'if they were'}`),
    ...p.blocks.map((b, i) => h('span', { class: 'tg-case' }, cells(p.kind === 'post' ? removed(i) + '·'.repeat(Math.max(0, p.v - 1)) : removed(i), 'lhs'), ' → append ', cells(b))));
}

export function mountTagExplorer(root: HTMLElement, q: URLSearchParams): () => void {
  const p = readParams(q);
  const canvas = h('canvas', {});
  let run: TagRun;
  const player = new Player((t) => { if (run) paintTag(canvas, run, p.align, t); }, 'step');
  const ruleBox = h('div', {});
  const plotBox = h('div', { class: 'tg-plot' });
  const blocksBox = h('div', {});

  const go = (animate = false) => {
    const t0 = performance.now();
    run = runTag(specOf(p), p.init, p.steps);
    const ms = performance.now() - t0;
    const b = classifyTag(run);
    frame.title.textContent = p.kind === 'cyclic' ? `Cyclic tag system ${p.blocks.join(', ')}` : `${p.kind === 'post' ? 'Post' : 'NKS'} tag system, remove ${p.v}`;
    frame.badge.textContent = TAG_LABEL[b];
    frame.badge.className = `tag behaviour mc-${b}`;
    frame.badge.href = '#/learn/tag';
    const ending = run.outcome === 'halts' ? `stops at step ${run.steps} (fewer than ${p.kind === 'cyclic' ? 1 : p.v} left)` : run.outcome === 'repeats' ? `repeats from step ${run.repeatAt} with period ${run.period}` : `length ${lengthAt(run, run.steps)} after ${run.steps} steps`;
    frame.perf.textContent = `${ending} · CPU ${ms.toFixed(1)} ms`;
    ruleBox.replaceChildren(tagRuleBox(p));
    const lens = Array.from({ length: run.steps + 1 }, (_, t) => lengthAt(run, t));
    const maxLen = Math.max(2, ...lens);
    plotBox.replaceChildren(h('div', { class: 'tryit-title' }, 'Length of the sequence'),
      plot((x) => lens[Math.min(lens.length - 1, Math.max(0, Math.round(x)))], { x0: 0, x1: Math.max(1, run.steps), y0: 0, y1: maxLen, xLabel: 'step', yLabel: 'length', width: 560, height: 150 }));
    renderBlocks();
    replaceQuery('tag', toQuery(p));
    player.setTotal(run.steps, animate ? 0 : run.steps);
    frame.fit();
    if (animate) player.play(true);
  };

  const renderBlocks = () => {
    const labels = p.kind === 'post' ? ['After 0', 'After 1'] : p.kind === 'nks' ? Array.from({ length: 2 ** p.v }, (_, i) => `After ${i.toString(2).padStart(p.v, '0')}`) : p.blocks.map((_, i) => `Block ${i + 1}`);
    blocksBox.replaceChildren(...p.blocks.map((b, i) => {
      const inp = h('input', { type: 'text', value: b, spellcheck: false, placeholder: '(nothing)' });
      inp.addEventListener('change', () => { p.blocks[i] = inp.value.replace(/[^01]/g, ''); go(); });
      return field(labels[i], inp);
    }), p.kind === 'cyclic' ? h('div', { class: 'row' },
      h('button', { class: 'btn small', onclick: () => { p.blocks.push('1'); go(); } }, '+ block'),
      p.blocks.length > 1 ? h('button', { class: 'btn small', onclick: () => { p.blocks.pop(); go(); } }, '− block') : null) : '');
  };

  const randomRule = () => {
    const r = rng(randomSeed());
    const list = blockList(3);
    const n = p.kind === 'cyclic' ? p.blocks.length : blockCount(p.kind, p.v);
    p.blocks = Array.from({ length: n }, () => list[Math.floor(r() * list.length)]);
    go();
  };

  const vInput = numberInput(p.v, 1, 5, (v) => { p.v = p.kind === 'nks' ? Math.min(3, v) : v; if (p.kind === 'nks') p.blocks = Array.from({ length: 2 ** p.v }, (_, i) => p.blocks[i] ?? ''); go(); });
  const initInput = h('input', { type: 'text', value: p.init, spellcheck: false });
  initInput.addEventListener('change', () => { p.init = initInput.value.replace(/[^01]/g, '') || '1'; initInput.value = p.init; go(); });

  const sections = [
    h('section', {},
      h('h3', {}, termLink('tag-system', 'Rule')),
      field('Kind', select<TagKind>(p.kind, [['post', 'Post: block depends on the first removed'], ['nks', 'NKS: block depends on all removed'], ['cyclic', 'Cyclic tag']], (v) => {
        p.kind = v;
        if (v === 'cyclic') { p.v = 1; p.blocks = [...TAG_PRESETS[4].p.blocks!]; }
        else if (v === 'nks') { p.v = Math.min(3, Math.max(2, p.v)); p.blocks = Array.from({ length: 2 ** p.v }, (_, i) => TAG_PRESETS[2].p.blocks![i] ?? '1'); }
        else { p.v = 3; p.blocks = [...TAG_PRESETS[0].p.blocks!]; }
        vInput.value = String(p.v); vField.hidden = v === 'cyclic'; go();
      })),
      blocksBox,
      h('div', { class: 'row' }, h('button', { class: 'btn', onclick: randomRule }, '🎲 Random blocks')),
      h('small', { class: 'hint' }, 'Presets:'),
      h('div', { class: 'chips' }, TAG_PRESETS.map((x) => h('button', { class: 'chip', title: x.note, onclick: () => { location.hash = href('tag', toQuery({ ...p, ...x.p } as TagParams)); } }, x.label)))),
    h('section', {},
      h('h3', {}, termLink('initial-condition', 'Initial sequence')),
      field('Start', initInput, '0s and 1s'),
      h('button', { class: 'btn', onclick: () => { p.init = randomWord(12, randomSeed()); initInput.value = p.init; go(); } }, '🎲 Random 12')),
    h('section', {},
      h('h3', {}, 'Evolution'),
      field('Steps', numberInput(p.steps, 1, 20000, (v) => { p.steps = v; go(); })),
      field('Rows', select<TagParams['align']>(p.align, [['left', 'Left-aligned'], ['fixed', 'Elements kept in place']], (v) => { p.align = v; go(); }))),
  ];
  const vField = field('Elements removed per step', vInput);
  vField.hidden = p.kind === 'cyclic';
  sections[0].insertBefore(vField, blocksBox);

  const frame = machineFrame({
    category: 'tag', crumbs: ['Rewriting systems', 'Strings and sequences', 'Tag systems'], guide: GUIDE, sections,
    galleryHref: href('tag/gallery', { kind: p.kind === 'cyclic' ? 'post' : p.kind, v: p.kind === 'cyclic' ? 2 : p.v }), player, canvas, ruleBox, below: plotBox,
    bookmark: () => ({ title: `Tag system ${p.blocks.join(',')} (${p.kind}${p.kind === 'cyclic' ? '' : `, ${p.v}`})`, query: toQuery(p).toString() }),
  });
  root.append(frame.el);
  go(q.get('play') === '1');
  return () => frame.destroy();
}

// ------------------------------------------------------------------- gallery

const CLASSES: { key: TagBehaviour; label: string }[] = (['halts', 'repeats', 'grows', 'irregular'] as TagBehaviour[]).map((key) => ({ key, label: TAG_LABEL[key] }));
const SCAN_STEPS = 300;
const MAX_LEN = 3;

export function mountTagGallery(root: HTMLElement, q: URLSearchParams): () => void {
  const kind: 'post' | 'nks' = q.get('kind') === 'nks' ? 'nks' : 'post';
  const v = Math.max(1, Math.min(kind === 'nks' ? 2 : 4, Number(q.get('v')) || 2));
  const init = (q.get('w') ?? '10010').replace(/[^01]/g, '') || '1';
  const count = blockCount(kind, v);
  const nb = blockList(MAX_LEN).length;
  const total = nb ** count;
  const spec = (n: number): TagSpec => ({ kind, v, blocks: blocksFromNumber(n, count, MAX_LEN) });
  const spaceSel = select(`${kind}${v}`, [
    ...[1, 2, 3, 4].map((x) => [`post${x}`, `Post, remove ${x} (${(nb ** 2).toLocaleString()})`] as [string, string]),
    ['nks2', `NKS, remove 2 (${(nb ** 4).toLocaleString()})`],
  ], (val) => { location.hash = href('tag/gallery', { kind: val.slice(0, -1), v: val.slice(-1), w: init }); });
  const initInput = h('input', { type: 'text', value: init, spellcheck: false, class: 'num-wide' });
  initInput.addEventListener('change', () => { location.hash = href('tag/gallery', { kind, v, w: initInput.value.replace(/[^01]/g, '') || '1' }); });
  const steps = 60;
  return mountSpaceGallery(root, {
    path: 'tag/gallery',
    base: { kind, v: String(v), w: init },
    title: `Tag systems: ${kind === 'post' ? 'Post' : 'NKS'}, remove ${v}`,
    total,
    toolbar: [
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Space'), spaceSel),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Start'), initInput),
    ],
    intro: h('p', { class: 'muted' }, `Every system whose blocks have at most ${MAX_LEN} elements, each run for ${steps} steps from ${init}. The label lists the blocks (· for an empty one). `, h('a', { href: '#/learn/tag' }, 'About tag systems')),
    paint: (c, n) => paintTag(c, runTag(spec(n), init, steps), 'left', steps, { maxScale: 2 }),
    label: (n) => spec(n).blocks.map((b) => b || '·').join(' '),
    aspect: 1,
    classes: CLASSES,
    boring: ['halts', 'repeats', 'grows'],
    classify: (n) => classifyTag(runTag(spec(n), init, SCAN_STEPS, 20000, true)),
    scan: async (out, progress, cancelled) => {
      await chunked(total, (n) => { out[n] = CLASSES.findIndex((c) => c.key === classifyTag(runTag(spec(n), init, SCAN_STEPS, 20000, true))); }, progress, cancelled);
    },
    scanKey: `tag-${kind}${v}-${init}`,
    open: (n) => href('tag', { kind, v, b: spec(n).blocks.join(','), w: init, t: 400 }),
  }, q);
}

