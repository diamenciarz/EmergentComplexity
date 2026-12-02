import type { Topic } from './topics';
import { h } from '../ui/dom';
import { href } from '../router';
import { md } from './markup';
import { figureRow } from './widgets';
import { paint2D, paintSequential, paintSubstitution } from '../categories/substitution/view';
import { parseSeqRules, run2D, runBlock, runNeighbour, runSequential } from '../categories/substitution/model';
import { paintMultiway } from '../categories/multiway/view';
import { parseMWRules, runMultiway, successors } from '../categories/multiway/model';

function fig(c: HTMLCanvasElement, link: string, label: string, caption?: string, smooth = false): HTMLElement {
  c.className = `fig-canvas mc-fig${smooth ? ' smooth' : ''}`;
  return h('figure', { class: 'fig' }, c, h('figcaption', {}, h('a', { href: link }, label), caption ? h('span', {}, ' · ', ...md(caption)) : ''));
}

function subFig(kind: 'block' | 'neighbour', rule: string[], init: string, steps: number, caption?: string, k = 2): HTMLElement {
  const c = h('canvas', {});
  const rows = kind === 'neighbour' ? runNeighbour(rule, init, steps) : runBlock(rule, init, steps, k);
  paintSubstitution(c, rows, k, rows.length - 1, { width: 260, maxHeight: 200 });
  const q: Record<string, string | number> = { kind, b: rule.join(','), w: init, t: steps };
  if (k === 3) q.k = 3;
  return fig(c, href('substitution', q), rule.map((b, i) => `${kind === 'neighbour' ? i.toString(2).padStart(2, '0') : i}→${b}`).join(', '), caption);
}

function sub2DFig(rule: string[], steps: number, caption?: string): HTMLElement {
  const c = h('canvas', {});
  const g = run2D(rule, steps);
  paint2D(c, g[g.length - 1]);
  return fig(c, href('substitution', { kind: '2d', b: rule.join(','), t: steps }), rule.join(' / '), caption);
}

function seqFig(rules: string, init: string, steps: number, caption?: string): HTMLElement {
  const c = h('canvas', {});
  paintSequential(c, runSequential(parseSeqRules(rules), init, steps), steps, { maxScale: 4 });
  return fig(c, href('substitution', { kind: 'sequential', r: rules, w: init, t: steps }), rules, caption);
}

function mwFig(rules: string, init: string, gens: number, caption?: string, width = 300): HTMLElement {
  const c = h('canvas', {});
  paintMultiway(c, runMultiway(parseMWRules(rules), init, gens), gens, { width });
  c.style.width = `${width}px`;
  return fig(c, href('multiway', { r: rules, w: init, g: gens }), `${rules} from ${init}`, caption, true);
}

/** All one-step successors of a string, listed with where each rule matched. */
function successorList(rules: string, s: string): HTMLElement {
  const rs = parseMWRules(rules);
  const rows: HTMLElement[] = [];
  for (const r of rs) {
    for (let i = s.indexOf(r.lhs); i >= 0; i = s.indexOf(r.lhs, i + 1)) {
      const out = s.slice(0, i) + r.rhs + s.slice(i + r.lhs.length);
      rows.push(h('tr', {}, h('td', {}, h('code', {}, `${r.lhs} → ${r.rhs || '∅'}`)), h('td', {}, `at position ${i + 1}`),
        h('td', {}, h('code', {}, s.slice(0, i), h('span', { class: 'tg-removed' }, r.lhs), s.slice(i + r.lhs.length)), ' ⟶ ', h('code', {}, out))));
    }
  }
  return h('div', { class: 'widget' }, h('table', { class: 'tm-decode' }, h('tr', {}, h('th', {}, 'Rule'), h('th', {}, 'Where'), h('th', {}, 'Result')), rows),
    h('p', { class: 'muted small' }, `${successors(s, rs).length} successors in all. A single rewriting system would pick one of them; a multiway system keeps them all.`));
}

export const STRING_TOPICS: Topic[] = [
  {
    id: 'substitution',
    section: 'Rewriting systems',
    title: 'Substitution systems',
    summary: 'Replace every element by a block, over and over: nested fractals, and the step that turns them random.',
    blocks: [
      'A [[substitution-system]] starts with a short sequence of coloured elements and, at every step, replaces **each** element by a block of new elements according to its colour. With the rule 0 → 01, 1 → 10, a single 0 becomes 01, then 0110, then 01101001, and so on: each step doubles the length.',
      'The pictures draw every step as a band of the same width, so the elements of each row are half as wide as the ones above and sit directly under the element they came from. Read down the page and you watch each element split.',
      { widget: () => figureRow(subFig('block', ['01', '10'], '0', 8, 'Thue–Morse'), subFig('block', ['01', '0'], '0', 11, 'Fibonacci'), subFig('block', ['000', '101'], '1', 6, 'Cantor set')) },
      { h: 'Why the patterns are nested' },
      'Every 1 in the sequence produces exactly the same descendants as every other 1, whatever surrounds it. So the part of the picture below any element is a smaller copy of the picture below an element of that colour: the whole pattern is built from scaled copies of itself, which is what [[nested]] means. The first example is the Thue–Morse sequence, studied by Axel Thue in 1912, which never contains the same block three times in a row. The second, 0 → 01, 1 → 0, gives the Fibonacci word: its lengths 1, 2, 3, 5, 8, 13 … are the Fibonacci numbers, and it never settles into a repeating cycle.',
      { note: 'Biologists know these as **L-systems**, introduced by Aristid Lindenmayer in 1968 to model how plants and algae grow: every cell divides by the same rule at the same time.' },
      { h: 'Looking at the neighbour changes everything' },
      'Now let the block depend on the element **and its right-hand neighbour**. There are four cases (00, 01, 10, 11), and the elements are no longer independent, so the self-similarity argument breaks. Most such rules are still nested, but some, like 00 → 0, 01 → 1, 10 → 11, 11 → 0 below, look thoroughly random. The gallery finds 39 random-looking rules among the 1,296 with blocks of one or two elements.',
      { widget: () => figureRow(subFig('neighbour', ['0', '1', '11', '0'], '1', 30, 'random-looking'), subFig('neighbour', ['1', '0', '00', '1'], '1', 30, 'random-looking'), subFig('neighbour', ['0', '1', '01', '1'], '1', 30, 'regular')) },
      { h: 'Two dimensions: fractals' },
      'In two dimensions each cell becomes a 2 × 2 block. If a dark cell becomes three dark cells and one white one, and white stays white, every step keeps 3 of each 4 cells: the result is the Sierpiński triangle, a fractal whose dimension is log 3 / log 2 ≈ 1.58 (each halving of scale triples the number of pieces). Every rule of this kind gives an exactly nested pattern.',
      { widget: () => figureRow(sub2DFig(['0000', '1110'], 7, 'Sierpiński'), sub2DFig(['0110', '1001'], 7), sub2DFig(['0000', '1101'], 7)) },
      { h: 'Sequential substitution' },
      'A [[sequential-substitution]] works like the find-and-replace in a text editor. The rules are tried in order; the first one whose left side appears anywhere is applied **once**, at the leftmost place it matches; then the next step starts again from the first rule. Each row of the picture is one step, with the newly inserted letters tinted orange. Even with two rules the behaviour can be intricate: below, the first rule keeps sorting Bs to the right until none is left of an A, then the second rule plants new Bs, and the string grows in an uneven staircase.',
      { widget: () => figureRow(seqFig('BA -> AB, A -> BAA', 'ABA', 150, 'one replacement per step')) },
      { tryit: [
        { label: 'Thue–Morse in the explorer', href: '#/substitution?kind=block&b=01,10&w=0&t=10' },
        { label: 'The 39 random-looking neighbour-dependent rules', href: '#/substitution/gallery?space=neighbour&filter=irregular' },
        { label: 'All 256 two-dimensional rules', href: '#/substitution/gallery?space=2d' },
        { label: 'Three colours', href: '#/substitution/gallery?space=block3' },
      ] },
    ],
  },
  {
    id: 'multiway',
    section: 'Rewriting systems',
    title: 'Multiway systems',
    summary: 'Follow every possible rewrite at once, and the history of a string becomes a branching, merging graph.',
    blocks: [
      'A sequential substitution system picks one place to apply one rule at each step. But a string usually offers several choices: the rule A → AB can apply to every A, and with two rules there are even more options. A [[multiway-system]] refuses to choose. It follows **every** possible rewrite, so one string has many successors:',
      { widget: () => successorList('A -> BBB, BB -> A', 'ABBA') },
      'Do this for each successor in turn and you get a graph of states. Generation g holds the strings first reachable in g steps; an arrow joins each string to each string one rewrite away.',
      { widget: () => figureRow(mwFig('A -> BBB, BB -> A', 'A', 7, 'splits and merges'), mwFig('A -> AB, B -> A', 'A', 6, 'grows like Fibonacci')) },
      { h: 'Branching and merging' },
      'Different paths often lead to the same string: rewrite one A first and then another, or the other way round, and you reach the same result. With [[state-merging]] on, those paths meet at one node, so the picture is a graph rather than a tree. Sorting with AB → BA is the extreme case: every order of swaps ends at the same sorted string, and the graph closes up into a diamond. Systems where all branches can always be brought back together are called *confluent*; a stronger property, [[causal-invariance]], is central in the Wolfram Physics Project.',
      { widget: () => figureRow(mwFig('AB -> BA', 'ABABAB', 9, 'all paths reach BBBAAA', 320)) },
      { h: 'How fast they grow' },
      'Counting new states per generation sorts multiway systems roughly into three kinds: those that reach only finitely many states (all paths end or loop back), those that grow steadily, and those whose branches multiply exponentially. The gallery runs every system with one or two short rules over A and B and labels it accordingly; the plot under the explorer shows the counts.',
      { h: 'Why physicists care' },
      'In the Wolfram Physics Project, the multiway graph of a rule acting on a hypergraph is proposed as the structure behind quantum mechanics: the branches are the different possible histories, and the way branches split and merge gives a kind of space of its own, *branchial space*, in which distance measures how far apart two histories are. Whether or not that turns out to be how nature works, multiway systems are a clean way to see all the possible behaviours of a non-deterministic rule at once.',
      { tryit: [
        { label: 'A → BBB, BB → A in the explorer', href: '#/multiway?r=' + encodeURIComponent('A -> BBB, BB -> A') + '&w=A&g=8' },
        { label: 'Sorting: everything merges', href: '#/multiway?r=' + encodeURIComponent('AB -> BA') + '&w=ABABAB&g=10' },
        { label: 'Two-rule systems that branch exponentially', href: '#/multiway/gallery?count=2&filter=exponential' },
        { label: 'Two-rule systems with finitely many states', href: '#/multiway/gallery?count=2&filter=finite' },
      ] },
    ],
  },
];
