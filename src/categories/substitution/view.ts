import { field, h, numberInput, select } from '../../ui/dom';
import { Player } from '../../ui/player';
import { href, replaceQuery } from '../../router';
import { randomSeed, rng } from '../../lib/rng';
import { termLink } from '../../learn/markup';
import { Guide } from '../../learn/guide';
import { reroll } from '../../lib/interesting';
import { rerollToast } from '../../ui/interesting';
import { paintRows, rgb, RGB, tapePalette } from '../machines/history';
import { machineFrame } from '../machines/frame';
import { chunked, mountSpaceGallery } from '../machines/gallery';
import {
  classifySequence, parseSeqRules, ruleFromNumber, run2D, runBlock, runNeighbour, runSequential,
  SeqStep, SPACES, spaceSize, SUB_LABEL, SubBehaviour, SubKind,
} from './model';

interface SubParams {
  kind: SubKind;
  k: number;
  rule: string[];
  /** Sequential rules as text. */
  seq: string;
  init: string;
  steps: number;
}

export const SUB_PRESETS: { label: string; note: string; p: Partial<SubParams> }[] = [
  { label: 'Thue–Morse', note: '0 → 01, 1 → 10: the classic nested sequence that never repeats a block three times in a row', p: { kind: 'block', k: 2, rule: ['01', '10'], init: '0', steps: 10 } },
  { label: 'Fibonacci', note: '0 → 01, 1 → 0: lengths follow the Fibonacci numbers; the pattern is nested but not periodic', p: { kind: 'block', k: 2, rule: ['01', '0'], init: '0', steps: 14 } },
  { label: 'Cantor set', note: '0 → 000, 1 → 101: the middle third of every dark stretch is removed', p: { kind: 'block', k: 2, rule: ['000', '101'], init: '1', steps: 7 } },
  { label: 'Three colours', note: '0 → 00, 1 → 12, 2 → 21', p: { kind: 'block', k: 3, rule: ['00', '12', '21'], init: '1', steps: 10 } },
  { label: 'Neighbour-dependent, random', note: 'Each element looks at its right neighbour: 00 → 0, 01 → 1, 10 → 11, 11 → 0. Random-looking, unlike any neighbour-independent rule', p: { kind: 'neighbour', k: 2, rule: ['0', '1', '11', '0'], init: '1', steps: 40 } },
  { label: 'Sierpiński carpet (2D)', note: 'Each dark cell becomes three dark cells and a white one', p: { kind: '2d', k: 2, rule: ['0000', '1110'], steps: 8 } },
  { label: 'Checker fractal (2D)', note: 'Dark → dark/white diagonal, white → white/dark', p: { kind: '2d', k: 2, rule: ['0110', '1001'], steps: 8 } },
  { label: 'Sequential BA → AB, A → BAA', note: 'One replacement per step: sort Bs to the right, then grow. The length rises in an irregular staircase', p: { kind: 'sequential', seq: 'BA -> AB, A -> BAA', init: 'ABA', steps: 400 } },
];

const GUIDE: Guide = {
  intro: 'A [[substitution-system]] replaces every element of a sequence by a block of new elements at each step, so the sequence grows. Each row of the picture is one step, stretched to the same width, so every element is drawn narrower than its parent and sits right below the place it came from. The rule, under the title, says what each colour becomes.',
  tries: [
    { label: 'Thue–Morse: a nested, never-repeating sequence', href: '#/substitution?kind=block&b=01,10&w=0&t=10' },
    { label: 'Neighbour-dependent: randomness appears', href: '#/substitution?kind=neighbour&b=0,1,11,0&w=1&t=40' },
    { label: 'A 2D fractal: each cell becomes a 2×2 block', href: '#/substitution?kind=2d&b=0000,1110&t=8' },
    { label: 'Sequential substitution, one replacement per step', href: '#/substitution?kind=sequential&r=' + encodeURIComponent('BA -> AB, A -> BAA') + '&w=ABA&t=400' },
    { label: 'All 1,296 neighbour-dependent rules, random-looking only', href: '#/substitution/gallery?space=neighbour&filter=irregular' },
  ],
  learn: [{ label: 'Substitution systems', topic: 'substitution' }],
};

function readParams(q: URLSearchParams): SubParams {
  const num = (key: string, d: number) => (q.has(key) && Number.isFinite(Number(q.get(key))) ? Number(q.get(key)) : d);
  const kind: SubKind = (['block', 'neighbour', '2d', 'sequential'] as SubKind[]).includes(q.get('kind') as SubKind) ? q.get('kind') as SubKind : 'block';
  const k = kind === 'block' ? Math.max(2, Math.min(3, num('k', 2))) : 2;
  const cases = kind === 'neighbour' ? 4 : k;
  const def = SUB_PRESETS.find((x) => x.p.kind === kind && (x.p.k ?? 2) === k)?.p ?? SUB_PRESETS[0].p;
  let rule = (q.get('b') ?? def.rule?.join(',') ?? '').split(',').map((b) => [...b].filter((c) => Number(c) < k).join(''));
  rule = Array.from({ length: cases }, (_, i) => rule[i] || (kind === '2d' ? '0000' : '0'));
  if (kind === '2d') rule = rule.map((b) => b.padEnd(4, '0').slice(0, 4));
  return {
    kind, k, rule,
    seq: q.get('r') ?? 'BA -> AB, A -> BAA',
    init: q.get('w') ?? def.init ?? (kind === 'sequential' ? 'ABA' : '1'),
    steps: Math.max(0, Math.min(kind === 'sequential' ? 5000 : 60, num('t', def.steps ?? 10))),
  };
}

function toQuery(p: SubParams): URLSearchParams {
  const q = new URLSearchParams({ kind: p.kind, t: String(p.steps) });
  if (p.kind === 'sequential') { q.set('r', p.seq); q.set('w', p.init); return q; }
  if (p.kind === 'block' && p.k === 3) q.set('k', '3');
  q.set('b', p.rule.join(','));
  if (p.kind !== '2d') q.set('w', p.init);
  return q;
}

/**
 * Draws each step as one band of the same total width, NKS style: an element of
 * a row with n elements is 1/n of the width. Where elements are thinner than a
 * pixel, the pixel gets their average colour, so deep rows read as shades.
 */
export function paintSubstitution(canvas: HTMLCanvasElement, rows: Uint8Array[], k: number, upTo = rows.length - 1, o: { width?: number; maxHeight?: number } = {}): void {
  const W = o.width ?? 1024;
  const n = rows.length;
  const band = Math.max(1, Math.min(24, Math.floor((o.maxHeight ?? 900) / n)));
  canvas.width = W;
  canvas.height = n * band;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(W, canvas.height);
  const pal = tapePalette(k);
  for (let y = 0; y < n && y <= upTo; y++) {
    const row = rows[y];
    const len = row.length;
    if (!len) continue;
    // prefix sums of each colour so a pixel can average the elements it covers
    const pre = new Float64Array((len + 1) * k);
    for (let i = 0; i < len; i++) for (let c = 0; c < k; c++) pre[(i + 1) * k + c] = pre[i * k + c] + (row[i] === c ? 1 : 0);
    const frac = (x: number, c: number) => { // count of colour c in [0, x) elements, x fractional
      const i = Math.floor(x), f = x - i;
      return pre[i * k + c] + (i < len ? f * (row[i] === c ? 1 : 0) : 0);
    };
    for (let px = 0; px < W; px++) {
      const a = (px * len) / W, b = ((px + 1) * len) / W;
      let r = 0, g = 0, bl = 0;
      for (let c = 0; c < k; c++) { const w = (frac(b, c) - frac(a, c)) / (b - a); r += w * pal[c][0]; g += w * pal[c][1]; bl += w * pal[c][2]; }
      // thin separators between elements when they are wide enough to see
      const edge = len <= W / 6 && Math.floor(a) !== Math.floor(b - 1e-9) && px > 0;
      for (let dy = 0; dy < band; dy++) {
        const i = ((y * band + dy) * W + px) * 4;
        const shade = edge || (band > 3 && dy === band - 1) ? 0.85 : 1;
        img.data[i] = r * shade; img.data[i + 1] = g * shade; img.data[i + 2] = bl * shade; img.data[i + 3] = 255;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

export function paint2D(canvas: HTMLCanvasElement, grid: { size: number; cells: Uint8Array }, k = 2): void {
  const pal = tapePalette(k);
  paintRows(canvas, grid.size, grid.size, (y, row) => { row.set(grid.cells.subarray(y * grid.size, (y + 1) * grid.size)); }, pal, { maxScale: Math.max(1, Math.floor(512 / grid.size)), maxPixels: 1024 });
}

const SEQ_PAL: RGB[] = [[247, 244, 236], [29, 35, 51], [246, 205, 170], [200, 95, 30]];

/** Sequential steps, one row each, left-aligned; the part just inserted is tinted orange. */
export function paintSequential(canvas: HTMLCanvasElement, run: SeqStep[], upTo = run.length - 1, o: { maxScale?: number; maxPixels?: number } = {}): void {
  let W = 1;
  for (const s of run) W = Math.max(W, s.s.length);
  paintRows(canvas, Math.min(W, 3000), run.length, (y, row) => {
    if (y > upTo) return;
    const st = run[y];
    for (let x = 0; x < st.s.length && x < row.length; x++) {
      const b = st.s.charCodeAt(x) === 66 ? 1 : 0;
      row[x] = x >= st.at && x < st.at + st.len ? b + 2 : b;
    }
  }, SEQ_PAL, o);
}

export function subRuleBox(p: Pick<SubParams, 'kind' | 'k' | 'rule' | 'seq'>): HTMLElement {
  const pal = tapePalette(p.k);
  const cells = (s: string) => h('span', { class: 'tg-cells' }, [...s].map((c) => h('i', { style: { background: rgb(pal[Number(c)] ?? pal[0]) } })));
  if (p.kind === 'sequential') {
    let rules: { lhs: string; rhs: string }[] = [];
    try { rules = parseSeqRules(p.seq); } catch { /* shown in the panel */ }
    const ab = (s: string) => (s ? cells(s.replace(/A/g, '0').replace(/B/g, '1')) : h('em', { class: 'muted' }, 'nothing'));
    return h('div', { class: 'tg-rule' }, rules.map((r, i) => h('span', { class: 'tg-case' }, h('span', { class: 'muted' }, `${i + 1}.`), ab(r.lhs), '→', ab(r.rhs), h('code', { class: 'muted' }, ` ${r.lhs} → ${r.rhs || '∅'}`))));
  }
  if (p.kind === '2d') {
    return h('div', { class: 'tg-rule' }, p.rule.map((b, c) => h('span', { class: 'tg-case' }, cells(String(c)), '→',
      h('span', { class: 'sb-block' }, [...b].map((d) => h('i', { style: { background: rgb(pal[Number(d)]) } }))))));
  }
  const lhs = (i: number) => (p.kind === 'neighbour' ? i.toString(2).padStart(2, '0') : String(i));
  return h('div', { class: 'tg-rule' }, p.rule.map((b, i) => h('span', { class: 'tg-case' }, cells(lhs(i)), '→', cells(b))),
    p.kind === 'neighbour' ? h('span', { class: 'muted small' }, '(element, right neighbour) → block') : null);
}

export function mountSubstitutionExplorer(root: HTMLElement, q: URLSearchParams): () => void {
  const p = readParams(q);
  const canvas = h('canvas', {});
  let rows: Uint8Array[] = [];
  let grids: { size: number; cells: Uint8Array }[] = [];
  let seqRun: SeqStep[] = [];
  const paint = (t: number) => {
    if (p.kind === '2d') { if (grids[t]) paint2D(canvas, grids[t]); }
    else if (p.kind === 'sequential') paintSequential(canvas, seqRun, t);
    else paintSubstitution(canvas, rows, p.k, t);
  };
  const player = new Player(paint, 'step');
  const ruleBox = h('div', {});
  const blocksBox = h('div', {});
  const error = h('div', { class: 'error' });
  const below = h('div', { class: 'tg-plot sb-text' });

  const go = (animate = false) => {
    error.textContent = '';
    const t0 = performance.now();
    let total = 0, info = '';
    if (p.kind === '2d') {
      grids = run2D(p.rule, p.steps);
      total = grids.length - 1;
      info = `${grids[total].size} × ${grids[total].size} cells after ${total} steps`;
      frame.badge.hidden = true;
      below.replaceChildren();
      below.hidden = true;
    } else if (p.kind === 'sequential') {
      try { seqRun = runSequential(parseSeqRules(p.seq), p.init.toUpperCase().replace(/[^AB]/g, ''), p.steps); } catch (e) { error.textContent = (e as Error).message; seqRun = [{ s: p.init, at: -1, len: 0, rule: -1 }]; }
      total = seqRun.length - 1;
      const last = seqRun[total];
      info = total < p.steps ? `stops after ${total} steps: no rule applies${last.s.length > 4000 ? ' (or the string got too long)' : ''}` : `length ${last.s.length} after ${total} steps`;
      frame.badge.hidden = true;
      below.replaceChildren(h('div', { class: 'tryit-title' }, 'Last strings'), ...seqRun.slice(-6).map((s) => h('div', {}, h('code', {}, s.s.length > 120 ? s.s.slice(0, 120) + '…' : s.s))));
    } else {
      rows = p.kind === 'neighbour' ? runNeighbour(p.rule, p.init, p.steps) : runBlock(p.rule, p.init, p.steps, p.k);
      total = rows.length - 1;
      const last = rows[total];
      info = `${last.length.toLocaleString()} elements after ${total} steps${total < p.steps ? ' (stopped: too long or empty)' : ''}`;
      const b = classifySequence(last);
      frame.badge.hidden = false;
      frame.badge.textContent = SUB_LABEL[b];
      frame.badge.className = `tag behaviour mc-${b}`;
      frame.badge.href = '#/learn/substitution';
      below.replaceChildren(h('div', { class: 'tryit-title' }, 'First steps as digits'), ...rows.slice(0, 7).map((r, i) => h('div', {}, h('span', { class: 'muted' }, `${i}: `), h('code', {}, r.length > 120 ? Array.from(r.subarray(0, 120)).join('') + '…' : Array.from(r).join('')))));
    }
    if (p.kind !== '2d') below.hidden = false;
    frame.title.textContent = p.kind === 'sequential' ? 'Sequential substitution system' : p.kind === '2d' ? '2D substitution system' : `${p.kind === 'neighbour' ? 'Neighbour-dependent' : 'Substitution'} system ${p.rule.join(' ')}`;
    frame.perf.textContent = `${info} · CPU ${(performance.now() - t0).toFixed(1)} ms`;
    ruleBox.replaceChildren(subRuleBox(p));
    renderBlocks();
    replaceQuery('substitution', toQuery(p));
    player.setTotal(total, animate ? 0 : total);
    frame.fit();
    if (animate) player.play(true);
  };

  const renderBlocks = () => {
    if (p.kind === 'sequential') {
      const inp = h('textarea', { rows: 3, value: p.seq, spellcheck: false });
      inp.addEventListener('change', () => { p.seq = inp.value; go(); });
      blocksBox.replaceChildren(field('Rules, in priority order', inp, 'e.g. BA -> AB, A -> BAA (letters A and B)'));
      return;
    }
    const labels = p.kind === 'neighbour' ? ['00 →', '01 →', '10 →', '11 →'] : p.rule.map((_, i) => `${i} →`);
    blocksBox.replaceChildren(...p.rule.map((b, i) => {
      const inp = h('input', { type: 'text', value: b, spellcheck: false });
      inp.addEventListener('change', () => {
        let v = [...inp.value].filter((c) => /\d/.test(c) && Number(c) < p.k).join('');
        if (p.kind === '2d') v = v.padEnd(4, '0').slice(0, 4);
        p.rule[i] = v || '0';
        go();
      });
      return field(labels[i], inp, p.kind === '2d' ? 'Four digits: top-left, top-right, bottom-left, bottom-right' : undefined);
    }));
  };

  const randomRule = () => {
    const r = rng(randomSeed());
    const id = p.kind === 'neighbour' ? 'neighbour' : p.kind === '2d' ? '2d' : p.k === 3 ? 'block3' : 'block2';
    const sp = SPACES[id];
    const pick = reroll(() => ruleFromNumber(Math.floor(r() * spaceSize(id)), sp.cases, sp.options), (rule) => {
      if (sp.kind === '2d') return true; // no behaviour test for 2D rules
      const rows = sp.kind === 'neighbour' ? runNeighbour(rule, sp.init, 40, 8000) : runBlock(rule, sp.init, 40, sp.k, 8000);
      const b = classifySequence(rows[rows.length - 1]);
      return b !== 'short' && b !== 'uniform';
    });
    rerollToast(pick);
    p.rule = pick.value;
    go();
  };

  const initInput = h('input', { type: 'text', value: p.init, spellcheck: false });
  initInput.addEventListener('change', () => { p.init = p.kind === 'sequential' ? initInput.value.toUpperCase().replace(/[^AB]/g, '') || 'A' : [...initInput.value].filter((c) => Number(c) < p.k).join('') || '1'; initInput.value = p.init; go(); });
  const initField = field('Start', initInput, p.kind === 'sequential' ? 'Letters A and B' : 'Digits');
  initField.hidden = p.kind === '2d';
  const spaceId = () => (p.kind === 'neighbour' ? 'neighbour' : p.kind === '2d' ? '2d' : p.k === 3 ? 'block3' : 'block2');

  const sections = [
    h('section', {},
      h('h3', {}, termLink('substitution-system', 'Rule')),
      field('Kind', select<string>(p.kind === 'block' && p.k === 3 ? 'block3' : p.kind, [['block', 'Each element → a block (2 colours)'], ['block3', 'Each element → a block (3 colours)'], ['neighbour', 'Depends on the right neighbour'], ['2d', '2D: each cell → 2×2 block'], ['sequential', 'Sequential string rewriting']], (v) => {
        const preset = SUB_PRESETS.find((x) => (v === 'block3' ? x.p.k === 3 : x.p.kind === v && (x.p.k ?? 2) === 2));
        location.hash = href('substitution', toQuery({ ...p, ...preset?.p, kind: v === 'block3' ? 'block' : v as SubKind, k: v === 'block3' ? 3 : 2 } as SubParams));
      })),
      blocksBox, error,
      p.kind === 'sequential' ? null : h('div', { class: 'row' }, h('button', { class: 'btn', onclick: randomRule }, '🎲 Random rule')),
      h('small', { class: 'hint' }, 'Presets:'),
      h('div', { class: 'chips' }, SUB_PRESETS.map((x) => h('a', { class: 'chip', title: x.note, href: href('substitution', toQuery({ ...p, ...x.p } as SubParams)) }, x.label)))),
    h('section', {},
      h('h3', {}, termLink('initial-condition', 'Initial condition')),
      initField,
      p.kind === '2d' ? h('small', { class: 'hint' }, 'Starts from one dark cell.') : null),
    h('section', {},
      h('h3', {}, 'Evolution'),
      field('Steps', numberInput(p.steps, 0, p.kind === 'sequential' ? 5000 : 60, (v) => { p.steps = v; go(); }), p.kind === 'sequential' ? undefined : 'Stops early when the sequence passes 2 million elements')),
  ];

  const frame = machineFrame({
    category: 'substitution', crumbs: ['Rewriting systems', 'Strings and sequences', 'Substitution systems'], guide: GUIDE, sections,
    galleryHref: href('substitution/gallery', { space: p.kind === 'sequential' ? 'block2' : spaceId() }), player, canvas, ruleBox, below,
    bookmark: () => ({ title: `Substitution: ${p.kind === 'sequential' ? p.seq : p.rule.join(' ')}`, query: toQuery(p).toString() }),
  });
  if (p.kind === '2d') canvas.classList.add('sb-square');
  root.append(frame.el);
  go(q.get('play') === '1');
  return () => frame.destroy();
}

const CLASSES: { key: SubBehaviour; label: string }[] = (['short', 'uniform', 'regular', 'irregular'] as SubBehaviour[]).map((key) => ({ key, label: SUB_LABEL[key] }));

export function mountSubstitutionGallery(root: HTMLElement, q: URLSearchParams): () => void {
  const id = SPACES[q.get('space') ?? ''] ? q.get('space')! : 'block2';
  const sp = SPACES[id];
  const total = spaceSize(id);
  const rule = (n: number) => ruleFromNumber(n, sp.cases, sp.options);
  const steps = sp.kind === '2d' ? 6 : sp.kind === 'neighbour' ? 12 : 8;
  const scanSteps = 40;
  const lastRow = (n: number) => { const rows = sp.kind === 'neighbour' ? runNeighbour(rule(n), sp.init, scanSteps, 8000) : runBlock(rule(n), sp.init, scanSteps, sp.k, 8000); return rows[rows.length - 1]; };
  const spaceSel = select(id, Object.entries(SPACES).map(([key, s]) => [key, `${s.label} (${spaceSize(key).toLocaleString()})`] as [string, string]), (v) => { location.hash = href('substitution/gallery', { space: v }); });
  return mountSpaceGallery(root, {
    path: 'substitution/gallery',
    base: { space: id },
    title: 'Substitution systems',
    total,
    toolbar: [h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Space'), spaceSel)],
    intro: h('p', { class: 'muted' }, sp.kind === '2d' ? `Every rule that turns each of the 2 colours into a 2×2 block, after ${steps} steps from one dark cell. ` : `Every rule in this space, ${steps} steps from a single ${sp.init}. The label lists the blocks, case by case. `, h('a', { href: '#/learn/substitution' }, 'About substitution systems')),
    paint: (c, n) => {
      if (sp.kind === '2d') { const g = run2D(rule(n), steps); paint2D(c, g[g.length - 1]); return; }
      const rows = sp.kind === 'neighbour' ? runNeighbour(rule(n), sp.init, steps) : runBlock(rule(n), sp.init, steps, sp.k);
      paintSubstitution(c, rows, sp.k, rows.length - 1, { width: 160, maxHeight: 120 });
    },
    label: (n) => rule(n).join(' '),
    aspect: sp.kind === '2d' ? 1 : 4 / 3,
    classes: sp.kind === '2d' ? undefined : CLASSES,
    boring: ['short', 'uniform'],
    classify: sp.kind === '2d' ? undefined : (n) => classifySequence(lastRow(n)),
    scan: sp.kind === '2d' ? undefined : async (out, progress, cancelled) => {
      await chunked(total, (n) => { out[n] = CLASSES.findIndex((c) => c.key === classifySequence(lastRow(n))); }, progress, cancelled);
    },
    scanKey: `sub-${id}`,
    open: (n) => href('substitution', sp.kind === '2d' ? { kind: '2d', b: rule(n).join(','), t: 8 } : { kind: sp.kind, k: sp.k, b: rule(n).join(','), w: sp.init, t: sp.kind === 'neighbour' ? 40 : 10 }),
  }, q);
}
