/**
 * Glossary of terms used across the app. Definitions are written for this
 * project in plain language. Markup: [[term-id]] or [[term-id|text]] links to
 * another term, [text](#/route) is a link, **bold**, *italic*, `code`.
 */
export interface Term {
  id: string;
  term: string;
  /** Inline wording when linked without explicit text (defaults to the term in lower case). */
  short?: string;
  def: string;
  /** Learn topic that covers it in depth. */
  topic?: string;
  /** A place in the app to see it. */
  try?: { label: string; href: string };
}

export const GLOSSARY: Term[] = [
  { id: 'particle-life', term: 'Particle Life', topic: 'particle-life', def: 'A simulation of coloured particles that attract or repel each other according to an [[attraction-matrix]]. Originally Jeffrey Ventrella’s *Clusters*. Random matrices often produce life-like cells, swimmers and worms.', try: { label: 'Open the explorer', href: '#/particle-life' } },
  { id: 'attraction-matrix', term: 'Attraction matrix', topic: 'particle-life', def: 'The k × k table that defines a [[particle-life|Particle Life]] world. Entry (row i, column j), between −1 and 1, is how strongly colour i is pulled towards (positive) or pushed from (negative) colour j. It need not be symmetric, and that is what makes things move.', try: { label: 'Edit one', href: '#/particle-life' } },
  { id: 'interaction-radius', term: 'Interaction radius', topic: 'particle-life', def: 'The distance beyond which two particles ignore each other. Together with the particle count it sets how many neighbours each particle feels (n·π·r²), which controls the size and number of clusters.' },
  { id: 'repulsion-core', term: 'Repulsion core (β)', topic: 'particle-life', def: 'The inner part of the [[interaction-radius]], as a fraction β of it, where every pair pushes apart regardless of colour. It keeps particles from piling onto one point and sets how tightly clusters pack.' },
  { id: 'friction', term: 'Friction', topic: 'particle-life', def: 'Each step, a particle keeps only part of its velocity. The app gives it as a half-life: the time for a particle left alone to lose half its speed. Friction is what lets symmetric worlds come to rest.' },
  { id: 'non-reciprocal', term: 'Non-reciprocal interaction', topic: 'particle-organisms', def: 'A force between two kinds of particle that is not equal and opposite: A is pulled towards B more than B is pulled towards A, or B is even pushed away. It breaks Newton’s third law, injects energy and lets clusters propel themselves. In the [[attraction-matrix]] it means entry (i, j) ≠ entry (j, i).', try: { label: 'Chasers', href: '#/particle-life?k=2&m=0,100,-100,0' } },
  { id: 'momentum', term: 'Momentum conservation', topic: 'particle-organisms', def: 'With equal and opposite forces, the total momentum of a system never changes, so a symmetric Particle Life world can’t drift as a whole. [[non-reciprocal|Non-reciprocal]] forces break this, which is why the explorer shows a “net drift”.' },
  { id: 'self-propelled', term: 'Self-propelled cluster', topic: 'particle-organisms', def: 'A group of particles that moves steadily in one direction with nothing outside pushing it, because chasing and fleeing between its own members keeps it going. The particle analogue of a [[glider]].' },
  { id: 'torus', term: 'Torus (wrap-around world)', topic: 'particle-life', def: 'A space whose edges are joined: leave on the right and you come back on the left, leave at the top and you come back at the bottom. It avoids walls, so every place in the world is alike. Compare the cyclic [[boundary]] of a row of cells.' },
  { id: 'emergence', term: 'Emergence', topic: 'particle-organisms', def: 'Behaviour of a whole that isn’t stated in the rules for its parts, like gliders in rule 110, space in a hypergraph, or cells with membranes in Particle Life. The rules talk only about neighbours; the structures appear by themselves.' },
  { id: 'additive', short: 'additive', term: 'Additive rule', topic: 'eca', def: 'A rule whose new cell is a sum (mod k) of neighbours, like rule 90 (left + right) or rule 150 (left + centre + right). Patterns from separate starting cells simply overlay, which is why additive rules make perfectly nested pictures from a single cell.', try: { label: 'Rule 150', href: '#/eca?code=150' } },
  { id: 'arity', term: 'Arity', topic: 'arity', def: 'How many slots a [[hyperedge]] has, i.e. the length of its vertex list. `{x,y}` has arity 2 (an ordinary arrow), `{x,y,z}` has arity 3 (drawn as arrows over a shaded triangle), `{x}` has arity 1 (a [[unary-edge|mark]] on one vertex). In a [[signature]], arities are written as subscripts.', try: { label: 'See every arity drawn three ways', href: '#/learn/arity' } },
  { id: 'unary-edge', term: 'Unary edge', topic: 'arity', def: 'A hyperedge with one slot, `{x}`. It is not the vertex itself but a separate item attached to it, like a mark or token: rules can match it, delete it or move it. Drawn as a ring around the vertex.' },
  { id: 'incidence-graph', term: 'Incidence graph', topic: 'arity', def: 'A way to draw any hypergraph as an ordinary graph: each hyperedge becomes its own small node, with one numbered spoke per slot to the vertex in that slot. It makes edges of every arity look alike.' },
  { id: 'background', term: 'Background', topic: 'eca', def: 'The colour of the endless blank region around a pattern. Some rules change it: if the case 000 maps to 1, an all-white row turns all-black next step, so the background flickers. The app tracks it so pictures stay correct.', try: { label: 'Rule 1 (flickering background)', href: '#/eca?code=1' } },
  { id: 'ball', term: 'Ball (in a graph)', topic: 'dimension', def: 'All vertices within a graph distance r of a chosen centre. How its size V(r) grows with r reveals the graph’s [[dimension]].' },
  { id: 'boundary', term: 'Boundary condition', topic: 'eca', def: 'What a cell at the edge of the row sees beyond the edge. *Infinite* means the row is surrounded by endless [[background]]; *cyclic* means the row wraps around so the left edge neighbours the right edge, like a ring.' },
  { id: 'ca', term: 'Cellular automaton', topic: 'simple-programs', def: 'A row (or grid) of cells, each holding one of k colours, all updating at the same time by the same local [[rule]] that looks only at a cell’s [[neighbourhood]].' },
  { id: 'causal-invariance', term: 'Causal invariance', topic: 'hypergraphs', def: 'A property of some rewriting rules: whatever order you apply the possible replacements in, the network of cause and effect between [[event|events]] comes out the same. The Wolfram Physics Project links it to relativity. This app uses one fixed [[updating-order]].' },
  { id: 'class', short: 'behaviour class', term: 'Behaviour classes', topic: 'classes', def: 'Wolfram’s informal sorting of what rules do from random starts: (1) die out to uniform, (2) settle into simple repetition, (3) stay random-looking, (4) build [[localized-structure|localized structures]] that move and interact. The galleries show an automatic guess (classes 3 and 4 together).', try: { label: 'Sort the gallery by behaviour', href: '#/eca/gallery?init=random&filter=irregular&t=60' } },
  { id: 'code', term: 'Code (totalistic)', topic: 'totalistic', def: 'The number naming a [[totalistic]] rule. Write it in base k; the last digit is the new colour when the neighbourhood sums to 0, the next when it sums to 1, and so on.' },
  { id: 'complement', short: 'complement', term: 'Complement rule', topic: 'eca', def: 'The rule you get by swapping black and white everywhere (in the inputs and the output). It makes the same pictures with colours inverted. Rule 110’s complement is 137.' },
  { id: 'computational-equivalence', term: 'Computational equivalence', topic: 'irreducibility', def: 'Wolfram’s conjecture that almost every system whose behaviour isn’t obviously simple is as computationally powerful as any computer, i.e. [[universality|universal]]. Unproven, but rule 110 is a famous data point.' },
  { id: 'dimension', term: 'Dimension (effective)', topic: 'dimension', def: 'For a network, the exponent d in V(r) ≈ c·r^d, where V(r) is the size of a [[ball]] of radius r. A ring gives 1, a grid 2, a cubic lattice 3; rewriting rules can produce anything in between, including non-integers.', try: { label: 'See it live', href: '#/hypergraph' } },
  { id: 'eca', term: 'Elementary cellular automaton', topic: 'eca', def: 'The simplest interesting [[ca]]: one row, two colours, each cell looking at itself and its two neighbours. There are exactly 256 such rules.', try: { label: 'All 256', href: '#/eca/gallery' } },
  { id: 'event', term: 'Event', topic: 'hypergraphs', def: 'One application of a rewriting rule: a matched group of edges is removed and the rule’s right-hand side is added. A [[generation]] is many events at once.' },
  { id: 'fresh-vertex', term: 'Fresh vertex', topic: 'hypergraphs', def: 'A variable that appears only on the right-hand side of a hypergraph rule. Each [[event]] creates a brand-new vertex for it, which is how these systems grow.' },
  { id: 'generation', term: 'Generation', topic: 'hypergraphs', def: 'One sweep of a rewriting system in which every non-overlapping match is replaced. In a cellular automaton the equivalent is a single time step.' },
  { id: 'glider', term: 'Glider', topic: 'classes', def: 'A small pattern that repeats itself while moving across the space, like a particle. Rule 110 and rule 54 have many; they are the hallmark of class 4.', try: { label: 'Rule 110 from random', href: '#/eca?code=110&init=random&t=300' } },
  { id: 'hyperedge', term: 'Hyperedge', topic: 'hypergraphs', def: 'A relation among an ordered list of vertices, written `{x,y,z}`. With two vertices it is an ordinary arrow; with three or more the app draws a chain of arrows over a shaded polygon.' },
  { id: 'hypergraph', term: 'Hypergraph', topic: 'hypergraphs', def: 'A collection of [[hyperedge|hyperedges]] over a set of vertices. Unlike a drawing on paper, it has no built-in geometry: only which points are related to which.' },
  { id: 'initial-condition', term: 'Initial condition', topic: 'simple-programs', def: 'The state a program starts from: a single black cell, a random row, a hand-made pattern, or a small hypergraph. The same rule can look completely different from different starts.' },
  { id: 'irreducibility', term: 'Computational irreducibility', topic: 'irreducibility', def: 'When there is no shortcut to predict what a system will do: the only way to know step 1000 is to compute all 999 steps before it. Rule 30 is the standard example.' },
  { id: 'k', term: 'k (number of colours)', topic: 'totalistic', def: 'How many states a cell can be in. Elementary automata have k = 2; the totalistic family here has k = 3.' },
  { id: 'light-cone', term: 'Light cone', topic: 'eca', def: 'The triangle of cells that a single cell can influence: information travels at most r cells per step, so from one black cell nothing can appear outside a 45° triangle (for r = 1).' },
  { id: 'localized-structure', term: 'Localized structure', topic: 'classes', def: 'A compact pattern that keeps its identity over time, standing still or moving as a [[glider]], against a regular background. Collisions between them can act like computation.' },
  { id: 'minimal-init', term: 'Self-loop initial state', topic: 'hypergraphs', def: 'The conventional starting point for a hypergraph rule: one edge per left-hand edge of the rule, each connecting a single vertex to itself, e.g. `{{0,0},{0,0}}`. It is the simplest state the rule can match.' },
  { id: 'mirror', short: 'mirror', term: 'Mirror rule', topic: 'eca', def: 'The rule you get by swapping left and right. It draws the reflected picture. Rule 30’s mirror is 86; rule 90 is its own mirror.' },
  { id: 'neighbourhood', term: 'Neighbourhood', topic: 'eca', def: 'The cells a cell looks at to decide its next colour: itself plus r cells on each side. With r = 1 that is 3 cells, so there are 2³ = 8 possible patterns for two colours.' },
  { id: 'nested', short: 'nested', term: 'Nested pattern', topic: 'classes', def: 'A pattern made of smaller copies of itself, like the Sierpiński triangle from rule 90. Regular, but never simply periodic.', try: { label: 'Rule 90', href: '#/eca?code=90' } },
  { id: 'quiescent', short: 'quiescent', term: 'Quiescent rule', topic: 'eca', def: 'A rule where a blank neighbourhood stays blank (000 → 0). Only quiescent rules can grow a pattern from a single cell on an unchanging background. The gallery filter “Blank stays blank” shows them.' },
  { id: 'r', term: 'r (range)', topic: 'eca', def: 'How many cells to each side a cell can see. Elementary and the totalistic family here use r = 1.' },
  { id: 'rule', term: 'Rule', topic: 'simple-programs', def: 'The fixed recipe applied at every step: for a cellular automaton, a lookup table from neighbourhood to new colour; for a hypergraph, a pattern to find and what to replace it with.' },
  { id: 'rule-number', term: 'Rule number', topic: 'eca', def: 'A compact name for a lookup table. List the outputs for the 8 neighbourhoods from 111 down to 000; read those 8 bits as a binary number. 00011110 is 30.', try: { label: 'Build a rule', href: '#/learn/eca' } },
  { id: 'rule-space', term: 'Rule space', topic: 'simple-programs', def: 'The set of all rules of a given kind, e.g. the 256 elementary rules. Exploring a rule space systematically, rather than designing one rule, is the core idea of this app.' },
  { id: 'seed', term: 'Seed', topic: 'simple-programs', def: 'The number that fixes a “random” initial condition (or random rule). The same seed always gives the same start, so random experiments can be bookmarked and replayed.' },
  { id: 'self-loop', term: 'Self-loop', topic: 'arity', def: 'An edge whose slots repeat a vertex, like `{0,0}` (from 0 to itself) or `{0,0,0}`. A binary self-loop is drawn as a small loop beside the vertex; don’t confuse it with the [[unary-edge|unary edge]] `{0}`, drawn as a ring around it.' },
  { id: 'signature', term: 'Signature', topic: 'signatures', def: 'A summary of a hypergraph rule’s shape: how many edges of which [[arity]] it reads and writes. `2₂ → 4₂` means “two binary edges become four binary edges”. Rules with the same signature form one [[rule-space]].', try: { label: 'Random rules by signature', href: '#/hypergraph/gallery' } },
  { id: 'spacetime', term: 'Spacetime diagram', topic: 'eca', def: 'The usual picture of a one-dimensional automaton: each row is the whole state at one moment, and time runs down the page.' },
  { id: 'totalistic', short: 'totalistic', term: 'Totalistic rule', topic: 'totalistic', def: 'A rule that only looks at the sum of the colours in the neighbourhood, not at which cell has which colour. Far fewer cases, so bigger colour counts stay manageable.' },
  { id: 'universality', term: 'Universality', topic: 'irreducibility', def: 'The ability to emulate any computer program, given a suitable initial condition. Rule 110 was proved universal by Matthew Cook (published 2004).' },
  { id: 'updating-order', term: 'Updating order', topic: 'hypergraphs', def: 'When several matches overlap, which one is applied. This app scans edges oldest first and applies each match that doesn’t overlap one already chosen. Other orders give different (but often similar-looking) results.' },
  { id: 'wolfram-model', term: 'Wolfram model', topic: 'hypergraphs', def: 'Hypergraph rewriting as used by the Wolfram Physics Project, where the hypergraph is proposed as a model of space and [[event|events]] as moments of time.' },
];

/** How a term reads inside a sentence. */
export function inlineText(t: Term): string {
  if (t.short) return t.short;
  const base = t.term.replace(/ \([^)]*\)$/, '');
  return base.startsWith('Wolfram') ? base : base.charAt(0).toLowerCase() + base.slice(1);
}

export function term(id: string): Term | undefined {
  return GLOSSARY.find((t) => t.id === id);
}
