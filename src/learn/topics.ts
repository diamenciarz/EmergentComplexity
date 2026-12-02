import { ECA, TCA3 } from '../categories/registry';
import { caFigure, centreColumn, classTable, ecaBuilder, figureRow, growthPlot, rewriteSteps, signatureLab, tcaBuilder } from './widgets';

/**
 * Learn pages, written for this app. Each block is a paragraph (string with the
 * markup from markup.ts), a heading, a list, a "try this" box, a side note or a
 * live widget.
 */
export type Block =
  | string
  | { h: string }
  | { list: string[] }
  | { tryit: { label: string; href: string; note?: string }[] }
  | { note: string }
  | { widget: () => HTMLElement };

export interface Topic {
  id: string;
  title: string;
  summary: string;
  /** Section on the Learn index. */
  section: 'Foundations' | 'Cellular automata' | 'Hypergraphs' | 'Big ideas';
  blocks: Block[];
}

export const TOPICS: Topic[] = [
  {
    id: 'simple-programs',
    section: 'Foundations',
    title: 'What is a simple program?',
    summary: 'Rules, starting points and steps: the three ingredients of every system in this app.',
    blocks: [
      'Every system here is built from the same three ingredients: a [[rule]], an [[initial-condition]] and repetition. You choose the rule and the start; the program applies the rule over and over; you look at what comes out.',
      'The surprise this app is built to show is that **very short rules can produce very complicated behaviour**. Engineering intuition says complexity needs complicated parts. Here a rule that fits in one byte can generate patterns nobody has managed to predict.',
      { h: 'Why look at whole rule spaces?' },
      'Instead of designing one rule to do something, you can enumerate *all* rules of a given kind (a [[rule-space]]) and simply look at what each one does, like a naturalist surveying species. That is what the *Browse rules* galleries are for. Most rules turn out to be boring, a few are wildly complex, and the interesting question is what separates them.',
      { h: 'How the app is organised' },
      'Programs are grouped into families (cellular automata, rewriting systems, machines) and sub-families. Each one has an **explorer** (one rule in depth, with step-by-step playback) and a **gallery** (the whole rule space at a glance). Underlined words like [[seed]] link to the [glossary](#/learn/glossary); hover them for a quick definition.',
      { tryit: [
        { label: 'Open rule 30', href: '#/eca?code=30', note: 'the classic “simple rule, complex result”' },
        { label: 'Browse all 256 elementary rules', href: '#/eca/gallery' },
      ] },
    ],
  },
  {
    id: 'eca',
    section: 'Cellular automata',
    title: 'Elementary cellular automata and rule numbers',
    summary: 'Eight cases, one byte: how a rule number encodes a cellular automaton.',
    blocks: [
      'Picture a row of cells, each black or white. At every tick, all cells update together. A cell’s new colour depends only on its [[neighbourhood]]: itself and the cell on each side. Three cells, two colours each, gives 2 × 2 × 2 = **8 possible neighbourhoods**, and the rule is just the new colour for each of them.',
      'The usual picture is a [[spacetime]]: the first row is the start, each next row is one step later. Patterns you see going *down* the page are histories, not shapes.',
      { h: 'Reading a rule number' },
      'Line up the 8 neighbourhoods from 111 down to 000. Write the new colour under each (1 for black, 0 for white). That gives 8 bits, which is a binary number from 0 to 255: the [[rule-number]]. Each neighbourhood is worth a power of two, so the rule number is the sum of the powers of two whose case turns black. Try it:',
      { widget: () => ecaBuilder(30) },
      'Every one of the 2⁸ = 256 possible tables is a rule, so the list of elementary automata is complete and small enough to look at in one gallery.',
      { h: 'Things to notice' },
      { list: [
        'From one black cell, nothing can appear outside a 45° triangle: information moves at most one cell per step. That triangle is the [[light-cone]].',
        'If the case 000 turns black, the endless white [[background]] flips to black on the next step. Those rules aren’t [[quiescent]], and their pictures can look striped.',
        'Swapping left and right gives the [[mirror]] rule; swapping black and white gives the [[complement]]. Both make the “same” behaviour, so the 256 rules collapse to **88 essentially different ones**. The gallery can show just those.',
        'Rules like 90 and 150 are [[additive]]: the new cell is an XOR of neighbours. They make perfectly [[nested]] patterns.',
      ] },
      { widget: () => figureRow(caFigure(ECA, 90, { steps: 31, caption: 'nested (left XOR right)' }), caFigure(ECA, 30, { steps: 31, caption: 'random-looking' }), caFigure(ECA, 86, { steps: 31, caption: 'mirror of 30' }), caFigure(ECA, 110, { steps: 31, caption: 'localized structures' })) },
      { note: 'Boundaries: the explorer’s default *infinite* boundary treats the row as endless background, sized so that what you see is exact. *Cyclic* wraps the row into a ring, which is the natural choice for random starts.' },
      { tryit: [
        { label: 'Rule 30 vs its mirror 86', href: '#/eca?code=86', note: 'same pattern, reflected' },
        { label: 'Only the 88 class representatives', href: '#/eca/gallery?filter=classes' },
        { label: 'Rule 1: a flickering background', href: '#/eca?code=1' },
      ] },
    ],
  },
  {
    id: 'classes',
    section: 'Cellular automata',
    title: 'Four kinds of behaviour',
    summary: 'Uniform, repetitive, random, complex: a rough map of what rules do.',
    blocks: [
      'Run every elementary rule from a random row and the results fall into a handful of recognisable kinds. Stephen Wolfram proposed four [[class|classes]] in the 1980s. They are informal (there is no exact test) but they are a useful vocabulary:',
      { widget: () => classTable() },
      { list: [
        '**Class 1:** all structure is erased. Whatever you start with, you end with a blank row.',
        '**Class 2:** the row quickly settles into fixed blocks or simple stripes that repeat. Information stays local.',
        '**Class 3:** the pattern stays irregular forever. Small changes to the start spread outward and change everything.',
        '**Class 4:** in between: a regular background with [[localized-structure|localized structures]] (often [[glider|gliders]]) that move and collide. This is where computation tends to live.',
      ] },
      'The galleries label each rule with an automatic guess. It runs the rule from a random ring of cells and checks whether the last rows are uniform or repeat (possibly shifted). It can’t tell class 3 from class 4, so both appear as *irregular*: telling them apart is a job for your eyes.',
      { note: 'A single black cell can be misleading: rule 90 looks perfectly regular from one cell, yet from a random row it behaves like class 3. Always check both starts.' },
      { tryit: [
        { label: 'Only irregular rules (classes 3 and 4)', href: '#/eca/gallery?init=random&filter=irregular&t=60' },
        { label: 'Rule 110 from random: find the gliders', href: '#/eca?code=110&init=random&t=400&w=400' },
        { label: 'Rule 54 from random', href: '#/eca?code=54&init=random&t=300' },
      ] },
    ],
  },
  {
    id: 'totalistic',
    section: 'Cellular automata',
    title: 'Totalistic rules and codes',
    summary: 'More colours, fewer cases: rules that only look at the sum.',
    blocks: [
      'With more colours, the number of neighbourhoods explodes: three colours and three cells already give 27 cases and 3²⁷ ≈ 7.6 trillion rules. A [[totalistic]] rule tames this by ignoring *where* the colours are and only adding them up.',
      'With colours 0, 1, 2 and three cells, the sum runs from 0 to 6: just **7 cases**. Write the new colour for each sum as a digit in base 3 (sum 6 first, sum 0 last) and you get the rule’s [[code]], a number from 0 to 3⁷ − 1 = 2,186.',
      { widget: () => tcaBuilder(1599) },
      'The same four kinds of behaviour from elementary rules show up again, which hints that they are not an accident of one particular family. Code 1599 is a favourite: from a single cell it grows irregularly for thousands of steps before finally settling down, a reminder that you can’t judge a rule by its first hundred steps.',
      { widget: () => figureRow(caFigure(TCA3, 1599, { steps: 60 }), caFigure(TCA3, 1635, { steps: 60 }), caFigure(TCA3, 2040, { steps: 60 })) },
      { tryit: [
        { label: 'All 2,187 codes', href: '#/tca3/gallery' },
        { label: 'Code 1599 for 2,000 steps', href: '#/tca3?code=1599&t=2000' },
      ] },
    ],
  },
  {
    id: 'hypergraphs',
    section: 'Hypergraphs',
    title: 'Hypergraphs and rewriting',
    summary: 'No grid at all: rules that rewrite a network of relations, growing space as they go.',
    blocks: [
      'Cellular automata assume a fixed grid. A [[hypergraph]] rewriting system drops even that. The state is just a list of relations between abstract points, and a rule says which small pattern of relations to look for and what to replace it with.',
      { h: 'Hyperedges' },
      'A [[hyperedge]] is an ordered list of vertices: `{3,7}` relates vertex 3 to vertex 7 (drawn as an arrow), `{3,7,9}` relates three vertices at once. The number of vertices is its [[arity]]. A state is a list of hyperedges like `{{1,2},{1,3},{2,3}}`, and the vertex numbers are only names.',
      { h: 'Rules' },
      'A rule has a left side and a right side written with variables: `{{x,y}} -> {{x,y},{y,z}}` means “find any binary edge; call its ends x and y; keep it and add an edge from y to a new vertex z”. Variables that appear only on the right are [[fresh-vertex|fresh vertices]]; that is how these systems grow.',
      'Matching is structural: `{{x,y},{x,z}}` matches any two edges that start at the same vertex. Different variables may land on the same vertex, so it also matches two [[self-loop|self-loops]] on one point.',
      { widget: () => rewriteSteps('{{x,y},{x,z}} -> {{x,z},{x,w},{y,w},{z,w}}', '{{0,0},{0,0}}', 3) },
      { h: 'Generations and events' },
      'Each replacement is an [[event]]. In one [[generation]] the app applies as many non-overlapping events as it can, scanning the oldest edges first (its [[updating-order]]). Different orders can give different hypergraphs; rules where the cause-and-effect structure doesn’t depend on the order are called [[causal-invariance|causally invariant]].',
      { h: 'Why bother?' },
      'Start such a rule from a couple of self-loops and, for many rules, the result after a few thousand events looks like a mesh, a surface or a higher-dimensional blob. Nothing in the rule mentions space or dimension. This is the starting point of the [[wolfram-model]], which asks whether physical space could be a structure like this.',
      { tryit: [
        { label: 'Watch “branching growth” step by step', href: '#/hypergraph?play=1' },
        { label: 'A rule that knits a surface (3D view)', href: '#/hypergraph?rule=%7B%7Bx%2Cy%2Cy%7D%2C%7By%2Cz%2Cu%7D%7D%20-%3E%20%7B%7Bu%2Cz%2Cz%7D%2C%7Bu%2Cx%2Cv%7D%2C%7By%2Cu%2Cv%7D%7D&init=%7B%7B0%2C0%2C0%7D%2C%7B0%2C0%2C0%7D%7D&t=600&d=3' },
      ] },
    ],
  },
  {
    id: 'signatures',
    section: 'Hypergraphs',
    title: 'Rule signatures',
    summary: 'What “2₂ → 4₂” means, and why rules are browsed by signature.',
    blocks: [
      'Hypergraph rules don’t come with a single number like elementary automata. Instead, they are grouped by their [[signature]]: a count of how many edges of each [[arity]] the rule reads and writes.',
      'Read `2₂ → 4₂` as “**two** edges of arity **2** become **four** edges of arity **2**”. The big number is the count, the subscript is the arity. Mixed rules list each kind: `1₃ 1₂ → 2₃ 1₂` reads one ternary and one binary edge.',
      { widget: () => signatureLab() },
      { h: 'Why it matters' },
      { list: [
        'It sets the rule space. For a fixed signature there are only finitely many essentially different rules, so you can survey them, just like the 256 elementary automata. The *random rules by signature* gallery samples them.',
        'It hints at growth. If the right side has more edges than the left, every event adds edges. `2₂ → 4₂` turns every 2 edges it uses into 4, so it can at most double the edge count in one generation; `1₂ → 2₂` doubles it exactly when every edge matches.',
        'It hints at shape. Binary edges make ordinary directed graphs; ternary edges (drawn as shaded triangles) often knit into surfaces.',
        'Bigger signatures are richer but far more numerous. Small ones like `1₂ → 2₂` are mostly trees and rings; interesting geometry starts around `2₂ → 3₂` and `2₃ → 3₃`.',
      ] },
      { tryit: [
        { label: 'Browse 2₂ → 3₂ rules', href: '#/hypergraph/gallery?sig=2' },
        { label: 'Browse 2₃ → 3₃ rules', href: '#/hypergraph/gallery?sig=5' },
      ] },
    ],
  },
  {
    id: 'dimension',
    section: 'Hypergraphs',
    title: 'Measuring dimension from growth',
    summary: 'How a network with no coordinates can still be 1-, 2- or 2.4-dimensional.',
    blocks: [
      'A hypergraph has no coordinates, so “is it 2D or 3D?” has no direct answer. The pictures in the app are just layouts, and the same graph can be drawn flat or in 3D. But you can *measure* how space-like it is.',
      'Pick a vertex. Count the vertices within 1 step, 2 steps, 3 steps… That count is the size of a [[ball]], V(r). On a line it grows like r, on a grid like r², in a cubic lattice like r³. In general **V(r) ≈ c·rᵈ**, and the exponent d is the effective [[dimension]].',
      'On a log–log plot, a power law is a straight line whose slope is d. The app averages ball sizes over 40 random centres and fits that slope:',
      { widget: () => growthPlot() },
      { h: 'Caveats' },
      { list: [
        'Small r is dominated by local detail, and large r by the graph’s edge, so the estimate uses a middle range (shown under the readout).',
        'Values like 2.3 are real outcomes, not errors: tree-like growth makes d climb with size (trees are “infinite-dimensional”), and some rules settle at non-integer values.',
        'It’s an estimate for one generation. Watch it change as you scrub through the evolution.',
      ] },
      { tryit: [
        { label: 'Ring subdivision (d → 1)', href: '#/hypergraph?rule=%7B%7Bx%2Cy%7D%7D%20-%3E%20%7B%7Bx%2Cz%7D%2C%7Bz%2Cy%7D%7D&init=%7B%7B0%2C0%7D%7D&t=8' },
        { label: 'Binary tree (d keeps growing)', href: '#/hypergraph?rule=%7B%7Bx%2Cy%7D%7D%20-%3E%20%7B%7Bx%2Cy%7D%2C%7By%2Cz%7D%7D&init=%7B%7B0%2C1%7D%7D&t=11' },
      ] },
    ],
  },
  {
    id: 'irreducibility',
    section: 'Big ideas',
    title: 'Randomness, universality and irreducibility',
    summary: 'Why some simple programs can’t be shortcut, and can compute anything.',
    blocks: [
      { h: 'Randomness from nothing' },
      'Rule 30 starts from one black cell, with no randomness put in, yet its centre column looks statistically random. It has been used as a practical random number generator.',
      { widget: () => centreColumn() },
      { h: 'Universality' },
      'A system is [[universality|universal]] if, with the right initial condition, it can emulate any computer. Rule 110 is: its [[glider|gliders]] can be arranged to act as signals and their collisions as logic. This was proved by Matthew Cook (published 2004), making an 8-case rule as powerful in principle as any computer.',
      { h: 'Computational irreducibility' },
      'For a planet’s orbit you can jump straight to next year with a formula. For rule 30, as far as anyone knows, there is no such shortcut: to learn row one million you compute the million rows before it. That is [[irreducibility]]. If it is common, then simulation (watching programs run, as in this app) is not a crude substitute for theory but sometimes the only option.',
      'Wolfram’s [[computational-equivalence|principle of computational equivalence]] goes further and conjectures that almost every non-trivial system is universal. It is a hypothesis, not a theorem; the galleries are a good place to form your own opinion.',
      { tryit: [
        { label: 'Rule 30, 1,000 steps', href: '#/eca?code=30&t=1000' },
        { label: 'Rule 110 from random', href: '#/eca?code=110&init=random&t=600&w=600' },
      ] },
    ],
  },
  {
    id: 'experimenting',
    section: 'Foundations',
    title: 'How to experiment',
    summary: 'A short field guide for exploring without getting lost.',
    blocks: [
      { list: [
        '**Change one thing at a time.** Same rule, different start; or same start, neighbouring rule numbers (use `[` and `]`).',
        '**Always try two starts:** a single cell shows structure, a random row shows typical behaviour.',
        '**Run longer than feels necessary.** Code 1599 changes its mind after thousands of steps.',
        '**Use symmetry.** If a rule looks interesting, its mirror and complement are the same rule in disguise; skip them in the gallery.',
        '**Bookmark as you go.** A bookmark stores the rule, the start and the random [[seed]], so ▶ Replay shows exactly what you saw. Add a note about why it caught your eye.',
        '**For hypergraphs**, start from self-loops, then try a different initial state. Watch the dimension readout as the generations go by, and switch to 3D when a flat layout looks tangled.',
        '**Make a hypothesis, then check it in the gallery:** “rules whose number is odd always flicker” is easy to test, and a good way to learn the numbering.',
      ] },
    ],
  },
];

export function topic(id: string): Topic | undefined {
  return TOPICS.find((t) => t.id === id);
}
