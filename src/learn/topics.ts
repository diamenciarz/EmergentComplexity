import { ECA, TCA3 } from '../categories/registry';
import { forceCurveWidget, motifDemos, oneColourDemo, symmetryDemo } from './particles';
import { seasonWidget } from './game';
import { activationShapes, convolutionWidget, flickerDemo, growthWidget, lifeTable, orbiumVariants, presetDemos, ringKernelWidget } from './conv';
import { arityLadder, edgeLab, ternaryFigure, unaryFigure } from './arity';
import { MACHINE_TOPICS } from './machineTopics';
import { STRING_TOPICS } from './stringTopics';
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
  section: 'Foundations' | 'Cellular automata' | 'Machines' | 'Rewriting systems' | 'Hypergraphs' | 'Particle systems' | 'Games' | 'Big ideas';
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
    id: 'convolution',
    section: 'Cellular automata',
    title: 'Convolution automata: kernels and activations',
    summary: 'Weighted sums instead of neighbour counts, an activation function instead of a rule table, and why Game of Life is a special case.',
    blocks: [
      'Elementary automata look up the colours of a cell and its neighbours in a table. Totalistic ones only add the colours up. [[convolution|Convolution automata]] go one step further: every neighbour gets its own **weight**, the weighted values are added, and a smooth function turns the sum into the cell’s new value. Cells are no longer black or white but any brightness from 0 to 1, so these are also called [[continuous-ca|continuous cellular automata]].',
      { h: 'The two ingredients' },
      { list: [
        'A [[kernel]]: a small grid of weights, here 3 × 3. Positive (green) weights mean “a bright cell here pushes me up”, negative (red) ones “a bright cell here pushes me down”.',
        'An [[activation-function]] f: any formula in x, the weighted sum. Its result, clamped to [0, 1], is the new value.',
      ] },
      'One step lays the kernel over every cell in turn, multiplies each weight by the value under it, adds the nine products to get x, and sets the cell to f(x). Laying a kernel over every position like this is a [[convolution]], the operation behind blur and sharpen filters in photo editors. All cells update at once, from the old grid, exactly as in every other cellular automaton.',
      { widget: () => convolutionWidget() },
      { h: 'Game of Life is a special case' },
      'Conway’s Game of Life is usually stated as: a live cell with 2 or 3 live neighbours survives, an empty cell with exactly 3 is born, everything else is empty next step. Choose the kernel with 1 on every neighbour and **9** in the middle. Then x = 9 × (the cell) + (live neighbours), and since a cell has at most 8 neighbours, the single number x tells you both whether the cell is alive and how many neighbours it has. Life keeps exactly three values of x:',
      { widget: () => lifeTable() },
      'So Life is the convolution automaton with that kernel and f(x) = (x == 3) + (x == 11) + (x == 12). Every [[totalistic]] or outer-totalistic rule can be written this way; convolution automata are what you get when you stop insisting that the weights are whole numbers and the activation picks out a few exact sums.',
      { tryit: [{ label: 'Game of Life, as a convolution', href: '#/conv?k=1,1,1,1,9,1,1,1,1&a=(x%20%3D%3D%203)%20%2B%20(x%20%3D%3D%2011)%20%2B%20(x%20%3D%3D%2012)&init=binary&d=0.3&cm=mono' }] },
      { h: 'Smooth activations make soft, organic patterns' },
      'Replace the spiky Life activation with a smooth curve and the grid starts to look like biology. The presets use a handful of shapes, each plotted over the range of sums its kernel can actually produce (shaded):',
      { widget: () => activationShapes() },
      'Most of these kernels have positive corners and negative edges (or the reverse), and an activation that is lowest at x = 0. A cell lights up when its neighbourhood is *unbalanced* and goes dark when the positive and negative contributions cancel. Patterns that keep their neighbourhoods unbalanced survive, and they turn out to be threads, rings and blobs:',
      { widget: () => presetDemos(['Worms', 'Mitosis', 'Slime mould']) },
      { h: 'Why spots, stripes and worms?' },
      'A common recipe in nature for spots and stripes is **short-range activation, long-range inhibition**: a bright patch encourages its immediate surroundings and suppresses things a little further away. That is [[lateral-inhibition]], the mechanism Alan Turing proposed in 1952 for animal coat patterns, and the reason the patterns have a typical width. A kernel with a positive centre ring and a negative outer ring is exactly that recipe written as nine numbers; even in a 3 × 3 kernel, the edges and corners play the near and far roles.',
      { h: 'The flicker, and why the explorer blends two steps' },
      'Run worms without blending and a fine checkerboard shimmers over everything. Many kernels with alternating signs make each cell overshoot one step and undershoot the next, so the grid has a component that flips every step. The explorer’s “Blend the last two steps” option (on by default) shows the average of the last two grids, which cancels most of the flip (for worms, more than half of the fine detail) and leaves the slow pattern; a fixed fine texture inside the worms remains. Nothing about the simulation changes, only the drawing.',
      { widget: () => flickerDemo() },
      { h: 'Why “neural”?' },
      'A convolution followed by an activation is exactly one layer of a convolutional neural network, the kind used to recognise images. Running such a layer on its own output, over and over, gives a [[neural-ca|neural cellular automaton]]. Here you set the nine weights by hand (the presets follow Emergent Garden’s *Neural Patterns*). Researchers have also *trained* the weights, with many channels and a small network in place of f, to grow a chosen picture from a single cell and repair it when damaged (Mordvintsev and colleagues, “Growing Neural Cellular Automata”, 2020).',
      { h: 'Experiments' },
      { tryit: [
        { label: 'Worms: make the centre weight positive', href: '#/conv?k=0.68,-0.9,0.68,-0.9,-0.66,-0.9,0.68,-0.9,0.68&a=1%20-%202%5E(-0.6*x%5E2)&cm=rose', note: 'drag the centre cell up past 0: what happens to the worms?' },
        { label: 'Life: change the 9 in the middle to 8', href: '#/conv?k=1,1,1,1,9,1,1,1,1&a=(x%20%3D%3D%203)%20%2B%20(x%20%3D%3D%2011)%20%2B%20(x%20%3D%3D%2012)&init=binary&d=0.3&cm=mono', note: 'now a live cell with n neighbours gives x = 8 + n, so the kept sums 11 and 12 mean survival with 3 or 4 neighbours: the rule B3/S34' },
        { label: 'Waves: switch the activation to Identity', href: '#/conv?k=0.565,-0.716,0.565,-0.716,0.627,-0.716,0.565,-0.716,0.565&a=abs(1.2*x)&cm=ocean', note: 'without abs(), negative sums become 0: do the waves survive?' },
        { label: 'Mitosis: press Negate', href: '#/conv?k=-0.939,0.88,-0.939,0.88,0.4,0.88,-0.939,0.88,-0.939&a=1%20-%201%2F(0.9*x%5E2%20%2B%201)&cm=moss', note: 'this activation is symmetric around 0, so is anything left the same?' },
        { label: 'Browse random kernels', href: '#/conv/gallery', note: 'most die, fill up or boil; how many make shapes?' },
        { label: 'Same kernels, sine activation', href: '#/conv/gallery?act=7', note: 'compare what the same kernels do' },
        { label: 'Draw on a frozen pattern', href: '#/conv?k=0,1,0,1,1,1,0,1,0&a=2%5E(-(x%20-%203.5)%5E2)&cm=viridis', note: 'wait for pathways to settle, then drag a line across: it reroutes' },
      ] },
      { note: 'Bookmarks store the kernel, the formula, the starting grid and its seed, so a bookmark replays from the same start. GPU and CPU runs can drift apart after many steps because of floating-point rounding, and a chaotic rule magnifies the difference.' },
    ],
  },
  {
    id: 'lenia',
    section: 'Cellular automata',
    title: 'Lenia: Life made smooth',
    summary: 'Continuous states, space and time. A ring-shaped kernel, a growth function, and creatures that glide, turn and divide.',
    blocks: [
      '[[lenia|Lenia]] was created by Bert Wang-Chak Chan in 2018 by asking what Game of Life becomes when *everything* is made continuous. Cell values are real numbers between 0 and 1, like in the convolution automata. On top of that the neighbourhood is a large, smooth disc instead of eight cells, and each step changes a cell only by a small amount. The result looks less like a computer pattern and more like a microscope slide.',
      { h: '1. A big, ring-shaped kernel' },
      'Each cell looks at every cell within a radius R, typically 10 to 30 cells, through a [[ring-kernel]]: a smooth bump that is zero at the centre and at the edge and highest in between. The weights are scaled to sum to 1, so the weighted sum u is an *average* brightness of the ring around the cell. Some creatures need several rings of different heights.',
      { widget: () => ringKernelWidget() },
      'With R = 13, the kernel covers over 500 cells. Doing that sum for every cell of a big grid is a lot of work, which is why the explorer runs it on the GPU. Without a GPU it uses the Fourier transform, a mathematical shortcut that turns a convolution into a simple multiplication.',
      { h: '2. A growth function' },
      'Instead of setting the new value directly, Lenia computes a [[growth-function|growth]] from u: positive when u is close to a sweet spot μ, negative otherwise. The width σ says how picky cells are.',
      { widget: () => growthWidget() },
      { h: '3. Small time steps' },
      'Each step, every cell adds growth × dt to its value, where dt = 1/T is the [[time-step]], and is clamped to [0, 1]. With T = 10 a cell needs at least five steps to go from empty to full, so changes are gradual and motion looks smooth. As T grows, Lenia approaches a continuous-time system, described by a differential equation rather than a step rule.',
      { note: 'Life fits in this scheme too. Take a 3 × 3 kernel of 1s around an empty centre, not scaled to sum to 1, so u is the number of live neighbours. A growth function that is +1 for u = 3, 0 for u = 2 and −1 otherwise, with dt = 1, gives exactly B3/S23: births at 3, survival at 2 or 3. Lenia smooths every one of those choices.' },
      { h: 'Creatures' },
      'With the right μ and σ, some patterns hold their shape while they move. The most famous is the **Orbium**, a crescent that glides in a straight line forever. The balance is delicate. Its front grows because it sits just in the sweet spot, its back shrinks because it doesn’t, and the two rates match so the body stays the same size. Shift μ a little and the balance is gone:',
      { widget: () => orbiumVariants() },
      'Chan catalogued hundreds of such creatures, gave them Latin names like a naturalist would (Orbium, Scutium, Gyrorbium, Hydrogeminium…) and found that they fall into families with shared shapes and behaviour: gliders, spinners, oscillators, ones that split in two. None of this is built into the rules. Like the gliders of Life and the swimmers of Particle Life, they are [[emergence|emergent]].',
      { h: 'Lenia and the other systems in this app' },
      { list: [
        'Compared with **Game of Life**: same idea (look at your neighbourhood, grow or die), but every quantity is continuous, so creatures can be rotated, scaled and slightly deformed and still work.',
        'Compared with the **convolution automata**: Lenia adds to the old value instead of replacing it, and its kernel is large and smooth instead of 3 × 3. That is what makes it look like it moves in continuous space.',
        'Compared with **Particle Life**: both have non-equilibrium “organisms”, but Lenia’s creatures are patterns in a field, not groups of particles. Matter is not conserved; the Orbium is constantly built at the front and dissolved at the back.',
      ] },
      { h: 'Experiments' },
      { tryit: [
        { label: 'Orbium at T = 40', href: '#/lenia?init=orbium&T=40', note: 'smaller steps: does it still glide, and how fast?' },
        { label: 'Orbium with R = 20, then press ⏮', href: '#/lenia?init=orbium&R=20', note: 'the creature is rescaled to the new kernel and works at the new size' },
        { label: 'Five Orbia', href: '#/lenia?init=orbium&c=5&seed=7', note: 'watch the collisions: some survive, some are destroyed' },
        { label: 'Gyrorbium: widen σ slowly', href: '#/lenia?init=gyrorbium', note: 'how far can σ go before it stops turning or falls apart?' },
        { label: 'Random soup with Orbium rules', href: '#/lenia?init=soup&R=13&T=10&b=1&m=0.15&s=0.015', note: 'noise doesn’t make Orbia here: it explodes into a labyrinth of stripes. Creatures need the right starting shape' },
        { label: 'Drop creatures by clicking', href: '#/lenia?init=scutium', note: 'the brush drops the selected creature at a random angle' },
        { label: 'All creatures', href: '#/lenia/gallery' },
      ] },
      { note: 'The creatures and their parameters come from Bert Chan’s catalogue of Lenia species (github.com/Chakazul/Lenia). The explorer uses his kernel (a bump exp(4 − 1/(r(1−r))) per ring) and Gaussian growth function, so the creatures behave as in the original.' },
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
      'A [[hyperedge]] is an ordered list of vertices: `{3,7}` relates vertex 3 to vertex 7 (drawn as an arrow), `{3,7,9}` relates three vertices at once. The number of vertices is its [[arity]] (if one edge holding three vertices sounds odd, see [How one edge can hold three vertices](#/learn/arity)). A state is a list of hyperedges like `{{1,2},{1,3},{2,3}}`, and the vertex numbers are only names.',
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
    id: 'arity',
    section: 'Hypergraphs',
    title: 'Arity: how one edge can hold three vertices',
    summary: 'Why an edge isn’t really a line, what a one-vertex edge is, and how to read the shaded triangles and rings in the explorer.',
    blocks: [
      'In school graphs an edge is a line between two dots, so an edge touching three dots sounds impossible. The trick is that a line is only a *drawing*. What an edge really is, is a **relation**: a short, ordered list of vertices that the system treats as one item. Its [[arity]] is simply the length of that list.',
      { h: 'Think of sentences with blanks' },
      'A relation is like a sentence with numbered blanks:',
      { list: [
        '**Arity 2:** “__ points to __”. Fill it with 3 and 7 and you get `{3,7}`. Two blanks, so it fits naturally on a line with an arrow.',
        '**Arity 3:** “__ is between __ and __”, or “__ passed __ to __”. Fill it with 1, 2 and 3 and you get `{1,2,3}`. Three blanks filled at once. You can’t split it into separate pairs without losing something: “1 passed 2 to 3” is not the same as knowing “1 passed something” and “something went to 3”.',
        '**Arity 1:** “__ is marked”. Fill it with 5 and you get `{5}`. One blank, so it says something about a single vertex.',
      ] },
      'Nothing in the model is geometric. A state is just a list like `{{1,2,3},{3,4},{4}}`, and rules look for patterns in that list. The drawings below are three different ways of making such a list visible.',
      { widget: () => ternaryFigure() },
      { note: 'The hub drawing is the most honest one. It turns the hyperedge itself into a small node (the square) and draws a numbered spoke to the vertex in each slot. Mathematicians call this the *incidence graph*. It works for every arity in exactly the same way.' },
      { h: 'Order matters' },
      'The list is ordered: `{1,2,3}` and `{3,2,1}` are different edges, just as “1 passed 2 to 3” differs from “3 passed 2 to 1”. That is why the explorer draws a ternary edge as a chain of arrows 1→2→3 over its shaded triangle: the shading says “these belong to one edge”, the arrows give the order. Try *Order matters* in the lab below.',
      { widget: () => arityLadder() },
      { h: 'Arity 1 is not just a dot' },
      'A vertex is a name. It has no state of its own and only exists because some edge mentions it. A unary edge `{5}` is an extra *item* in the state that mentions vertex 5 and nothing else, like a sticker on it. The difference matters because rules work on edges, never on bare vertices:',
      { list: [
        'A rule can look for a vertex that carries a mark, and only fire there.',
        'A rule can remove the mark, or move it to a neighbour, which makes it behave like a token or a walker.',
        'A vertex can carry several marks, `{5},{5}`, and each can be matched separately.',
      ] },
      'The explorer draws a unary edge as a coloured ring around its vertex, and stacks rings when there are several.',
      { widget: () => unaryFigure() },
      'Here is a mark doing something. The rule `{{x},{x,y}} -> {{x,y},{y}}` says “if a marked vertex has an outgoing arrow, keep the arrow and move the mark to its end”. Start it on a path and the ring walks along:',
      { widget: () => rewriteSteps('{{x},{x,y}} -> {{x,y},{y}}', '{{1},{1,2},{2,3},{3,4}}', 3) },
      { h: 'Self-loops and repeated vertices' },
      'Nothing stops a vertex from filling more than one slot. `{1,1}` is a binary edge from 1 to itself: a [[self-loop]], drawn as a little loop beside the vertex. `{1,1,2}` is a ternary edge whose first two slots are both 1. And `{0,0,0}` is a ternary edge whose three slots all hold vertex 0, so all of it collapses onto a single point.',
      'This is why the explorer often starts from `{{0,0,0},{0,0,0}}` or `{{0,0},{0,0}}`. They are the smallest states that every rule with that shape of left side can match, because a pattern’s variables are allowed to land on the same vertex. In the hub drawing you can still see both edges and all their slots, even though there is only one vertex.',
      'Watch the difference between `{1}` and `{1,1}`: the first is a unary edge (a ring around the vertex), the second a binary self-loop (a loop beside it). Different arity, different item, and rules treat them differently.',
      { h: 'Try it yourself' },
      'Type any list of edges, or pick an example, and see it drawn all three ways with a description of each edge. Colours match across the three pictures and the list.',
      { widget: () => edgeLab() },
      { h: 'Where arity shows up in signatures' },
      'A rule’s [[signature]] counts edges by arity, writing the arity as a subscript. The walker rule above reads one binary and one unary edge and writes the same, so its signature is `1₂ 1₁ → 1₂ 1₁`. The surface-knitting rule `{{x,y,y},{y,z,u}} -> …` reads two ternary edges and writes three: `2₃ → 3₃`.',
      'Arity shapes what a rule tends to build. Binary edges give ordinary directed networks: trees, rings, meshes. Ternary edges, drawn as triangles, tend to share sides and knit into surfaces. Unary edges rarely build anything themselves, but they act as markers that steer where other changes happen.',
      { tryit: [
        { label: 'Decode signatures in the signature lab', href: '#/learn/signatures' },
        { label: 'Run the walker in the explorer', href: '#/hypergraph?rule=%7B%7Bx%7D%2C%7Bx%2Cy%7D%7D%20-%3E%20%7B%7Bx%2Cy%7D%2C%7By%7D%7D&init=%7B%7B1%7D%2C%7B1%2C2%7D%2C%7B2%2C3%7D%2C%7B3%2C4%7D%2C%7B4%2C5%7D%2C%7B5%2C1%7D%7D&t=10' },
        { label: 'Browse ternary rules (2₃ → 3₃)', href: '#/hypergraph/gallery?sig=5' },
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
    id: 'particle-life',
    section: 'Particle systems',
    title: 'Particle Life: forces from a matrix',
    summary: 'Coloured dots, one table of numbers, and a single force law. How the simulation works.',
    blocks: [
      '[[particle-life|Particle Life]] goes back to Jeffrey Ventrella’s *Clusters* and was later popularised under its current name by open-source versions and videos, notably Tom Mohr’s. It is not a cellular automaton: there is no grid and particles move smoothly. But it belongs in this app for the same reason as rule 30: a rule you can write on a napkin produces behaviour you would never guess from reading it.',
      { h: 'The ingredients' },
      { list: [
        '**Particles** of k colours, scattered at random in a square world that wraps around at the edges (a [[torus]]).',
        'An [[attraction-matrix]]: a k × k table of numbers between −1 and 1. Entry (row i, column j) says how strongly a particle of colour i is pulled towards (positive) or pushed away from (negative) a particle of colour j.',
        'An [[interaction-radius]]: particles further apart than this ignore each other.',
        '[[friction|Friction]]: at every step each particle keeps only part of its speed, so motion dies out unless something keeps feeding it.',
      ] },
      { h: 'The force law' },
      'Take two particles at some distance. If they are very close (inside the [[repulsion-core]]), they push apart, whatever their colours. This stops everything collapsing into a point and gives clumps a size. Further out, up to the radius, the matrix takes over: the force rises from 0 to the matrix value and back to 0, like a tent. Beyond the radius there is nothing.',
      { widget: () => forceCurveWidget() },
      'Each step, every particle adds up these forces from all its neighbours, adds the result to its velocity, shrinks its velocity by the friction factor, and moves. That is the whole program.',
      { h: 'Reading the matrix' },
      'The matrix is read **row by row**: a row lists what one colour *feels*. The diagonal says how a colour treats its own kind: positive diagonal entries make clumps of one colour, negative ones make that colour spread out. Off-diagonal entries are where it gets interesting, because nothing forces entry (i, j) to equal entry (j, i). Red can love yellow while yellow hates red.',
      { widget: () => oneColourDemo() },
      { note: 'Density matters more than the particle count. What a particle “sees” is roughly the number of others within its radius, n·π·r² for a world of width 1. The explorer shows that number and, by default, keeps it fixed when you change the count, so 2,000 and 20,000 particles behave alike (the bigger run just has room for more organisms).' },
      { tryit: [
        { label: 'Open the explorer', href: '#/particle-life' },
        { label: 'One colour, self-attracting', href: '#/particle-life?k=1&m=80' },
        { label: 'Browse random four-colour matrices', href: '#/particle-life/gallery?k=4' },
      ] },
    ],
  },
  {
    id: 'particle-organisms',
    section: 'Particle systems',
    title: 'Where the organisms come from',
    summary: 'Why symmetric matrices freeze, asymmetric ones swim, and how membranes, chains and cells appear.',
    blocks: [
      'Watch a random matrix for a minute and you will see things that look alive: blobs with a skin, swimmers, worms, cells that split. None of these are in the rules. The rules only say who pulls whom. This page explains the main mechanisms, so that you can design them on purpose.',
      { h: '1. Symmetric matrices settle down' },
      'If entry (i, j) equals entry (j, i), every pull is answered by an equal and opposite pull, as in Newton’s third law. Then the forces come from an energy landscape: particles roll downhill, friction removes the energy, and the system ends at rest in some arrangement of clumps. Pretty, but dead. Total [[momentum|momentum]] also stays at zero, so the system as a whole cannot start drifting.',
      { h: '2. Asymmetry is the engine' },
      'Now let red be pulled towards yellow while yellow is pushed away from red. When they meet, red chases and yellow flees, and the pair accelerates in yellow’s direction. Forces like this are [[non-reciprocal]]: there is no energy landscape, and energy is pumped in continuously. Friction drains it, and the two balance at a steady cruising speed. A group that moves itself this way is a [[self-propelled]].',
      { widget: () => symmetryDemo() },
      'This is the core of the “organism” feeling. Living things are also not at equilibrium: they keep taking in energy and getting rid of it, and they hold their shape *while* doing so. In Particle Life the non-reciprocal forces play the role of food, and friction the role of heat loss.',
      { h: '3. Motifs to build with' },
      { list: [
        '**Cores**: a strongly positive diagonal entry makes a dense blob of that colour.',
        '**Membranes**: a colour pulled towards a core colour but slightly repelled by itself spreads into a thin shell around the core instead of a lump.',
        '**Movers**: an off-diagonal pair with opposite signs (one chases, one flees) gives the cluster a direction.',
        '**Chains**: each colour sticks to itself and is weakly pulled towards the next one, so blobs line up head to tail and slither.',
        '**Cycles**: red chases yellow, yellow chases green, green chases red. No arrangement can satisfy everyone, so the system never settles.',
      ] },
      { widget: () => motifDemos() },
      'Combine a core, a membrane and a mover and you get a cell that swims. Add a colour that is attracted to the membrane from outside and you may get one cell engulfing another. Most random matrices with five or more colours contain several of these motifs at once, which is why they so often look biological.',
      { h: 'This is emergence' },
      'Nothing in the program mentions cells, membranes or swimming. Those words only describe what many particles do together. That is [[emergence]]: the same lesson as rule 30 and the hypergraphs, in a world that looks a lot more like biology.',
      { h: 'Experiments' },
      { tryit: [
        { label: 'Chasers, then press “Make symmetric”', href: '#/particle-life?k=2&m=0,100,-100,0', note: 'motion dies; press Randomize to bring it back' },
        { label: 'Chasers with a little self-attraction (0.5 on the diagonal)', href: '#/particle-life?k=2&m=50,100,-100,50', note: 'the engines get trapped: red packs inside yellow balls, the forces balance and everything stops' },
        { label: 'Symmetric preset: change one entry above the diagonal', href: '#/particle-life?k=4&m=80,-40,30,-20,-40,60,-50,40,30,-50,50,10,-20,40,10,90', note: 'watch the readout switch from “Settles down” to “Keeps moving”' },
        { label: 'Cells with membranes: halve the friction (lower half-life)', href: '#/particle-life?k=6&m=-36,-8,13,-56,25,70,-40,-8,33,14,-2,-49,21,61,-29,60,-73,-1,-86,26,74,87,-39,74,-13,-76,8,-61,16,-78,-39,36,53,-83,-10,85' },
        { label: 'Snakes: change the colour count from 6 to 3', href: '#/particle-life?k=6&m=100,20,0,0,0,0,0,100,20,0,0,0,0,0,100,20,0,0,0,0,0,100,20,0,0,0,0,0,100,20,20,0,0,0,0,100' },
        { label: 'Gallery: count movers with and without “Symmetric only”', href: '#/particle-life/gallery?k=5' },
        { label: 'Press Transpose on any matrix', href: '#/particle-life', note: 'chasers become fleers: does the motion reverse?' },
      ] },
      { note: 'Found something alive-looking? Bookmark it: the bookmark stores the matrix, the parameters and the seed of the starting positions, so it replays exactly. With WebGPU on, the runs are not bit-for-bit identical between machines, but they start from the same positions.' },
    ],
  },
  {
    id: 'swarm-pilot',
    section: 'Games',
    title: 'Swarm Pilot: a game where the enemies are emergent',
    summary: 'How a Particle Life world becomes a game: roles for colours, the ship as a particle, seasons, respawning and seeds.',
    blocks: [
      'Most games animate their creatures by hand: a sprite sheet, a path to follow, a script for when to attack. [Swarm Pilot](#/swarm-pilot) has none of that. You play a small cell swimming through a microscopic world. Its world is a [[particle-life|Particle Life]] simulation of fourteen thousand dots on the GPU, and every swarm that hunts you, every clump of food that drifts away, is [[emergence|emergent]] behaviour of one [[attraction-matrix]].',
      { h: 'Colours with jobs' },
      { list: [
        '**Red** is the hazard. A red dot that touches you tears your membrane.',
        '**Green** is food. Swallowing it scores and heals you; at full health it builds up a shield instead.',
        '**Yellow** is ammo. Touching it loads it; Space fires it back out.',
        '**Blue and purple** are wildlife. They do nothing to you, but they push and pull the other colours, so they shape where food and hazards gather.',
      ] },
      { h: 'You are a particle too' },
      'Your cell takes part in the simulation as one extra, strong particle with a longer reach. Each colour has one more number: how it reacts to you (the ▲ column below). If red’s number is positive, red swarms *hunt* you; if it is negative they shy away. Bullets are particles of the ammo colour, so the rest of the world reacts to them through the ammo column of the matrix: a shot can scatter a swarm, or drag one along behind it.',
      { h: 'Seasons' },
      'Every map has two matrices, a calm one and a stormy one, and the world drifts between them. In a storm red is pulled towards green and towards you, and green flees red, so food gets guarded by swarms. In calm weather red loses interest and food clumps up. Every entry also wobbles a little on its own slow cycle, so each calm spell looks a bit different. The **danger level** follows two slow waves of different lengths added together, and the panel at the top right of the game shows it with a forecast: often the best move is to hide until a storm passes.',
      { widget: () => seasonWidget() },
      { h: 'Plants: hypergraphs that eat' },
      'Scattered over each map are plants. Each one is a small [[hypergraph]] that grows by a Wolfram-model rule, such as the 2₂ → 4₂ branching-growth rule from the [hypergraph explorer](#/hypergraph). Its vertices sit in the world as particles of their own: mostly cyan wood, with the odd green fruit or yellow pod. Particles feel them through the matrix like any other colour, so some colours cling to a plant, some avoid it, and the core push of every vertex can trap particles between the branches.',
      { list: [
        '**Feeding.** Each plant feeds on one colour. The GPU counts how long particles of that colour touch each vertex; when a vertex has had enough, the rule is applied once at a match that includes it.',
        '**Ageing.** The chance that a match grows halves for every 40 seconds of age of its edges, so young tips grow and old wood stops. Each plant also has a size limit.',
        '**Roots.** A plant’s first vertex is fixed in place. Other vertices take root by chance when they appear, when they are two minutes old, or after a lot of contact. Everything else is held only by springs along the edges.',
        '**Pushed about.** Particles push the free vertices back (the GPU adds up these pushes and the CPU moves the vertices), so swarms bend branches and plants sway. Your cell shoves branches aside, which frees trapped food.',
        '**Walls.** Every edge is a solid segment. Particles, flyers, your cell and your shots cannot cross one, however fast they move: each step is checked as a swept segment (the path from the old position to the new one) against the nearby edges, and a move that would cross or graze an edge is stopped just in front of it, keeping only the sliding part of its velocity. That makes a plant a place to hide from red swarms.',
        '**Breaking.** Every step a red particle presses on an edge wears it down, and a shot takes a big chunk out of it. Broken edges vanish; a piece cut off from all its roots drifts with the particles and takes root again where it ends up.',
        '**Set free.** A vertex that has lost every edge leaves the plant, even a rooted one, and becomes an ordinary particle: fruit stays food, pods stay ammo, and wood turns into the colour the plant fed on. On the GPU, one particle of that colour from out of sight answers the request (the first to claim it with an atomic compare-and-swap) and moves to the vertex, so the particle counts stay constant.',
        '**Pollination.** In calm weather, a well-fed tip blooms and glows in its plant\'s colour. A flyer that brushes a bloom picks up pollen: it takes on a tint of that colour, and particles feel it a little differently (red is drawn to carriers, and a red that reaches one knocks the pollen off). When a carrier touches a plant of the same species (same rewriting rule) other than the one it came from, that plant gets a growth burst there, often with fruit, and its growth limit goes up. Sometimes it also drops a seed that roots nearby as a new plant. Without pollination, a plant only grows a little from feeding, then stalls. The whole exchange runs in the flocking kernel: the flyer keeps its pollen in its own info word, and each delivery is counted per plant vertex for the CPU to act on. Flyers scatter from your cell, so you can herd a flock from plant to plant.',
      ] },
      { h: 'Flyers: boids among the particles' },
      'The pink flocks are [boids](https://en.wikipedia.org/wiki/Boids): each flyer steers to keep its distance from close neighbours, match their heading and stay near the group, and it swerves round plants and away from you. Flyers feel the particles only weakly (through a row of their own, at a quarter strength) and bounce off plant edges, while every particle feels them at full strength through the pink column of the matrix. That one-way coupling is the interesting part: a flock can sweep a swarm along, scatter it, or drag food out of hiding, while nothing pushes back.',
      { h: 'Keeping the world full' },
      'Whenever a dot is eaten or shot, it reappears at once somewhere out of sight, so each colour always has the same number of particles and the world never runs dry. Where it reappears is a hash of the map seed, the step number and its slot, so even respawning is part of the deterministic program.',
      { h: 'One seed, one map' },
      'The [[seed]] fixes everything about a map: the starting positions, both matrices, the ship column, the wobble of every entry, the season waves and where you start. Bookmark a map you like and it comes back with the same weather at the same times. (Your flying changes what the dots do, and the GPU adds tiny rounding differences between machines, so two runs drift apart in the details; the map and its seasons stay the same.)',
      { tryit: [
        { label: 'Play a random map', href: '#/swarm-pilot' },
        { label: 'Play map 1234', href: '#/swarm-pilot?seed=1234' },
        { label: 'How Particle Life works', href: '#/learn/particle-life' },
      ] },
    ],
  },
  ...MACHINE_TOPICS,
  ...STRING_TOPICS,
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
