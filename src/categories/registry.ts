import type { Route } from '../router';
import { CAConfig, mountCAExplorer, mountCAGallery } from './ca1d/view';
import { mountHypergraphExplorer, mountHypergraphGallery } from './hypergraph/view';
import { mountParticleExplorer, mountParticleGallery } from './particles/view';
import { mountGame } from './game/view';
import { mountConvExplorer, mountConvGallery, mountLeniaGallery } from './conv/view';
import { mountTuringExplorer, mountTuringGallery } from './turing/view';
import { mountMobileExplorer, mountMobileGallery } from './mobile/view';
import { mountTagExplorer, mountTagGallery } from './tag/view';
import { mountRegisterExplorer, mountRegisterGallery } from './register/view';
import { mountSubstitutionExplorer, mountSubstitutionGallery } from './substitution/view';
import { mountMultiwayExplorer, mountMultiwayGallery } from './multiway/view';
import { mountLodExplorer } from './lod/view';
import { mountCcdExplorer } from './ccd/view';
import { mountLifeExplorer, mountLifeGallery } from './life/view';
import { mountFlockExplorer, mountFlockGallery } from './boids/view';

export interface Category {
  id: string;
  name: string;
  blurb: string;
  /** Size of the numbered rule space, if there is one. */
  space?: string;
  status: 'ready' | 'planned';
  /** Learn topic that explains this category. */
  learn?: string;
  /** False for pages with no gallery of rules (games). */
  gallery?: boolean;
  /** Label for the main button and nav link, if not "Explore". */
  action?: string;
  mount?: (root: HTMLElement, route: Route) => () => void;
}

/** A family of programs; groups nest, and leaves are category ids. */
export interface CategoryGroup {
  id: string;
  name: string;
  blurb: string;
  children: (CategoryGroup | string)[];
}

export const ECA: CAConfig = {
  id: 'eca',
  name: 'Elementary cellular automata',
  k: 2,
  r: 1,
  totalistic: false,
  defaultCode: 30,
  highlights: [
    { code: 30, note: 'Randomness from a single cell' },
    { code: 110, note: 'Localized structures; proven computationally universal' },
    { code: 90, note: 'Nested (Sierpiński) pattern' },
    { code: 45, note: 'Irregular, random-looking' },
    { code: 73, note: 'Walls separating regions' },
    { code: 54, note: 'Interacting particles' },
    { code: 184, note: 'Traffic flow' },
    { code: 150, note: 'Additive, nested' },
  ],
  crumbs: ['Cellular automata', 'One-dimensional', 'Elementary'],
  guide: {
    intro: 'Each row is a moment in time; the next row is computed from the one above. A cell’s new colour depends on itself and its two neighbours, using the 8-case table shown under the title. That table *is* the rule, and its 8 bits make the [[rule-number]].',
    tries: [
      { label: 'Rule 30 from one cell: randomness from nothing', href: '#/eca?code=30' },
      { label: 'Rule 90: a nested (fractal) pattern', href: '#/eca?code=90' },
      { label: 'Rule 110 from a random row: moving structures', href: '#/eca?code=110&init=random&t=300' },
      { label: 'Rule 184: traffic jams forming and dissolving', href: '#/eca?code=184&init=random&d=0.45&t=200' },
    ],
    learn: [{ label: 'Rule numbers', topic: 'eca' }, { label: 'Four kinds of behaviour', topic: 'classes' }],
  },
};

export const TCA3: CAConfig = {
  id: 'tca3',
  name: 'Three-colour totalistic automata',
  k: 3,
  r: 1,
  totalistic: true,
  defaultCode: 1599,
  highlights: [
    { code: 1599, note: 'Long irregular transient before settling' },
    { code: 1635, note: 'Worth a look' },
    { code: 1815, note: 'Worth a look' },
    { code: 2007, note: 'Worth a look' },
    { code: 177, note: 'Worth a look' },
    { code: 1329, note: 'Worth a look' },
  ],
  crumbs: ['Cellular automata', 'One-dimensional', 'Three-colour totalistic'],
  guide: {
    intro: 'Three colours (white, orange, dark). Each cell adds up the colours of itself and its two neighbours (0 to 6) and looks up the new colour for that sum. The 7 lookups are the digits of the [[code]] in base 3.',
    tries: [
      { label: 'Code 1599 for 1,500 steps: a very long transient', href: '#/tca3?code=1599&t=1500' },
      { label: 'Step through codes with [ and ] and watch the icon change', href: '#/tca3?code=1000' },
      { label: 'All 2,187 codes, irregular ones only', href: '#/tca3/gallery?filter=irregular' },
    ],
    learn: [{ label: 'Totalistic rules', topic: 'totalistic' }],
  },
};

const ca = (cfg: CAConfig) => (root: HTMLElement, route: Route) =>
  route.path[1] === 'gallery' ? mountCAGallery(root, cfg, route.query) : mountCAExplorer(root, cfg, route.query);

export const CATEGORIES: Category[] = [
  {
    id: 'eca',
    name: ECA.name,
    blurb: 'A row of black and white cells; each cell’s next colour depends on itself and its two neighbours. 256 possible rules, from trivial to rule 30’s randomness and rule 110’s universality.',
    space: '256 rules',
    status: 'ready',
    learn: 'eca',
    mount: ca(ECA),
  },
  {
    id: 'tca3',
    name: TCA3.name,
    blurb: 'Three colours, where the new colour depends only on the sum of the three cells above. A bigger space with the same mix of behaviours.',
    space: '2,187 codes',
    status: 'ready',
    learn: 'totalistic',
    mount: ca(TCA3),
  },
  {
    id: 'hypergraph',
    name: 'Spatial hypergraphs',
    blurb: 'Wolfram-model rewriting: a rule repeatedly replaces small patterns of relations among abstract points. Space-like structures can emerge from nothing but self-loops.',
    space: 'curated + random by signature',
    status: 'ready',
    learn: 'hypergraphs',
    mount: (root, route) => (route.path[1] === 'gallery' ? mountHypergraphGallery(root, route.query) : mountHypergraphExplorer(root, route.query)),
  },
  {
    id: 'particle-life',
    name: 'Particle Life',
    blurb: 'Coloured particles that pull and push each other according to a small matrix of numbers. No grid, no time steps you can see, yet cells, membranes, snakes and swimmers appear from random starts.',
    space: 'any k×k matrix, up to 8 colours',
    status: 'ready',
    learn: 'particle-life',
    mount: (root, route) => (route.path[1] === 'gallery' ? mountParticleGallery(root, route.query) : mountParticleExplorer(root, route.query)),
  },
  {
    id: 'swarm-pilot',
    name: 'Swarm Pilot',
    blurb: 'A game in a Particle Life world. Fly a small ship among living swarms: collect green, dodge red, shoot yellow. Every creature is emergent, and slow seasons reshape the attraction matrix. Each map comes from a seed.',
    space: 'one map per seed',
    status: 'ready',
    learn: 'swarm-pilot',
    gallery: false,
    action: 'Play',
    mount: (root, route) => mountGame(root, route.query),
  },
  {
    id: 'conv',
    name: 'Convolution automata',
    blurb: 'Every cell holds a brightness from 0 to 1 and updates by a weighted sum of its 3×3 neighbourhood (a convolution) passed through an activation function. Nine numbers and one formula give worms, waves, dividing cells and slime moulds; Game of Life is one special case.',
    space: 'any 3×3 kernel × any activation',
    status: 'ready',
    learn: 'convolution',
    mount: (root, route) => (route.path[1] === 'gallery' ? mountConvGallery(root, route.query) : mountConvExplorer(root, route.query, 'neural')),
  },
  {
    id: 'lenia',
    name: 'Lenia',
    blurb: 'Game of Life made smooth: a large ring-shaped kernel, a bell-shaped growth function and tiny time steps. Home of Orbium and hundreds of other gliding, spinning and dividing “creatures”.',
    space: 'kernel radius, rings, μ, σ, T',
    status: 'ready',
    learn: 'lenia',
    mount: (root, route) => (route.path[1] === 'gallery' ? mountLeniaGallery(root) : mountConvExplorer(root, route.query, 'lenia')),
  },
  {
    id: 'cluster-lod',
    name: 'Cluster level of detail (Nanite)',
    blurb: 'How Unreal Engine 5’s Nanite draws film-quality meshes: cut the mesh into clusters, simplify groups of them again and again into a hierarchy, then pick, per region, the coarsest clusters whose error stays under a pixel. Fly a camera over a terrain and watch the detail follow you, crack-free.',
    space: 'a terrain, a camera and an error budget',
    status: 'ready',
    learn: 'cluster-lod',
    gallery: false,
    mount: (root, route) => mountLodExplorer(root, route.query),
  },
  {
    id: 'ccd',
    name: 'Swept collisions (CCD)',
    blurb: 'Why fast bullets pass through thin walls, and the fix games use: test the whole path of each step against every wall, not just where it lands. Spray particles at a thin wall and a spinning blade, with discrete and swept tests side by side.',
    space: 'any step size, speed and bounce',
    status: 'ready',
    learn: 'ccd',
    gallery: false,
    mount: (root, route) => mountCcdExplorer(root, route.query),
  },
  { id: 'spatial-hash', name: 'Spatial hashing and grids', blurb: 'Finding nearby things fast: drop objects into grid cells so each one only checks its neighbourhood. The trick behind Particle Life on the GPU.', status: 'planned' },
  { id: 'bvh', name: 'Bounding volume hierarchies', blurb: 'Boxes inside boxes: the tree that makes ray tracing and collision queries fast.', status: 'planned' },
  { id: 'marching-squares', name: 'Marching squares', blurb: 'Turning a grid of numbers into smooth outlines, the 2D cousin of marching cubes.', status: 'planned' },
  { id: 'pathfinding', name: 'Pathfinding (A*)', blurb: 'How game characters find their way: searching a graph with a guess of the distance left.', status: 'planned' },
  {
    id: 'boids',
    name: 'Flocking (boids)',
    blurb: 'Birds that steer by three local rules (keep apart, fly the same way, stay together) and form flocks with no leader. Also Vicsek’s model, where copying your neighbours’ heading gives a phase transition from disorder to collective motion.',
    space: 'rule weights, field of view, noise · boids and Vicsek',
    status: 'ready',
    learn: 'boids',
    mount: (root, route) => (route.path[1] === 'gallery' ? mountFlockGallery(root) : mountFlockExplorer(root, route.query)),
  },
  {
    id: 'life',
    name: 'Life-like automata',
    blurb: 'Cells on a grid, alive or dead, each counting its live neighbours: born at some counts, surviving at others. Home of Conway’s Game of Life, its gliders and guns, and hundreds of other rules (HighLife, Day & Night, Seeds, Brian’s Brain…).',
    space: '262,144 B/S rules (Moore) · 1,024 (von Neumann) · Generations',
    status: 'ready',
    learn: 'life',
    mount: (root, route) => (route.path[1] === 'gallery' ? mountLifeGallery(root, route.query) : mountLifeExplorer(root, route.query)),
  },
  {
    id: 'turing',
    name: 'Turing machines',
    blurb: 'A head with a few internal states moves along a tape of cells, reading and writing one cell per step. Numbered exactly as in A New Kind of Science, from the 4,096 two-state machines up to the 2,3 machine proved universal.',
    space: '4,096 (2,2) · 2,985,984 (2,3) · up to 3,3',
    status: 'ready',
    learn: 'turing',
    mount: (root, route) => (route.path[1] === 'gallery' ? mountTuringGallery(root, route.query) : mountTuringExplorer(root, route.query)),
  },
  {
    id: 'mobile',
    name: 'Mobile automata',
    blurb: 'Like a cellular automaton, but only one active cell is updated at each step, and the rule also says where the active cell goes next. Simple ones give nested patterns; letting the rule rewrite the whole neighbourhood gives randomness.',
    space: '65,536 simple · 4.3 billion extended',
    status: 'ready',
    learn: 'mobile',
    mount: (root, route) => (route.path[1] === 'gallery' ? mountMobileGallery(root, route.query) : mountMobileExplorer(root, route.query)),
  },
  {
    id: 'substitution',
    name: 'Substitution systems',
    blurb: 'Every element is replaced by a block of new elements at each step. Alone, that gives nested fractals (in 1D and 2D); let each element look at its neighbour and randomness appears. Also sequential substitution, one replacement at a time.',
    space: '196–1,728 rules per gallery, any rule by hand',
    status: 'ready',
    learn: 'substitution',
    mount: (root, route) => (route.path[1] === 'gallery' ? mountSubstitutionGallery(root, route.query) : mountSubstitutionExplorer(root, route.query)),
  },
  {
    id: 'tag',
    name: 'Tag systems',
    blurb: 'Remove a few elements from the front of a sequence and append a block at the end, chosen by what was removed. Post’s 1921 example 00 / 1101 is still unsolved; cyclic tag systems made rule 110’s universality proof work.',
    space: 'Post, NKS and cyclic; 225–50,625 per gallery',
    status: 'ready',
    learn: 'tag',
    mount: (root, route) => (route.path[1] === 'gallery' ? mountTagGallery(root, route.query) : mountTagExplorer(root, route.query)),
  },
  {
    id: 'multiway',
    name: 'Multiway systems',
    blurb: 'String rewriting where every possible replacement is followed at once, giving a graph of states that branches and merges. The idea behind branchial space and quantum mechanics in the Wolfram Physics Project.',
    space: '90 one-rule and 8,100 two-rule systems, any rules by hand',
    status: 'ready',
    learn: 'multiway',
    mount: (root, route) => (route.path[1] === 'gallery' ? mountMultiwayGallery(root, route.query) : mountMultiwayExplorer(root, route.query)),
  },
  {
    id: 'register',
    name: 'Register machines',
    blurb: 'Two registers holding whole numbers and a tiny program of increments and decrement-and-jumps: the simplest model of an ordinary computer. Watch the registers as bars and find the rare short programs that don’t just count.',
    space: '(2+2L)^L programs of length L',
    status: 'ready',
    learn: 'register',
    mount: (root, route) => (route.path[1] === 'gallery' ? mountRegisterGallery(root, route.query) : mountRegisterExplorer(root, route.query)),
  },
];

/**
 * The index, organised as families and sub-families. To add a program, add a
 * Category above and put its id in the right place here (new groups are fine).
 */
export const TREE: CategoryGroup[] = [
  {
    id: 'cellular',
    name: 'Cellular automata',
    blurb: 'A grid of cells that all update at once, each looking only at its neighbours.',
    children: [
      { id: 'ca1d', name: 'One-dimensional', blurb: 'A single row of cells; time runs down the page.', children: ['eca', 'tca3'] },
      {
        id: 'ca2d',
        name: 'Two-dimensional',
        blurb: 'A flat grid of cells; time is animation.',
        children: [
          'life',
          { id: 'ca-continuous', name: 'Continuous (convolution)', blurb: 'Cells hold any value from 0 to 1 and look at their neighbourhood through a weighted sum, a convolution with a kernel.', children: ['conv', 'lenia'] },
        ],
      },
      { id: 'ca-variants', name: 'Variants', blurb: 'Relaxing the “everyone updates at once” assumption.', children: ['mobile'] },
    ],
  },
  {
    id: 'rewriting',
    name: 'Rewriting systems',
    blurb: 'Programs that repeatedly replace pieces of a structure with other pieces.',
    children: [
      { id: 'graphs', name: 'Graphs and hypergraphs', blurb: 'Rewriting networks of relations, where space itself can emerge.', children: ['hypergraph'] },
      { id: 'strings', name: 'Strings and sequences', blurb: 'Rewriting rows of symbols.', children: ['substitution', 'tag', 'multiway'] },
    ],
  },
  {
    id: 'particles',
    name: 'Particle systems',
    blurb: 'No grid at all: particles move continuously and interact with whatever is nearby. Not cellular automata, but the same story of simple local rules and emergent structure.',
    children: ['particle-life', 'boids'],
  },
  {
    id: 'games',
    name: 'Games',
    blurb: 'Playable worlds built from the programs above. Nothing in them is animated by hand: the creatures are the simulation.',
    children: ['swarm-pilot'],
  },
  {
    id: 'algorithms',
    name: 'Algorithms',
    blurb: 'Clever techniques from games and graphics, taken apart so you can watch every step and break them on purpose.',
    children: [
      { id: 'alg-graphics', name: 'Graphics', blurb: 'Drawing huge worlds fast.', children: ['cluster-lod', 'marching-squares'] },
      { id: 'alg-physics', name: 'Physics and collision', blurb: 'Making things touch, bounce and not fall through each other.', children: ['ccd', 'spatial-hash', 'bvh'] },
      { id: 'alg-search', name: 'Search', blurb: 'Finding the way.', children: ['pathfinding'] },
    ],
  },
  {
    id: 'machines',
    name: 'Machines',
    blurb: 'Programs with an explicit head or registers, closest to ordinary computers.',
    children: ['turing', 'register'],
  },
];

export function category(id: string): Category | undefined {
  return CATEGORIES.find((c) => c.id === id);
}

export function isGroup(x: CategoryGroup | string): x is CategoryGroup {
  return typeof x !== 'string';
}

/** The chain of groups leading to a category, for breadcrumbs. */
export function trail(id: string, groups: (CategoryGroup | string)[] = TREE, path: CategoryGroup[] = []): CategoryGroup[] | null {
  for (const g of groups) {
    if (!isGroup(g)) { if (g === id) return path; continue; }
    const found = trail(id, g.children, [...path, g]);
    if (found) return found;
  }
  return null;
}

/** All category ids under a group, depth first. */
export function leaves(g: CategoryGroup): string[] {
  return g.children.flatMap((c) => (isGroup(c) ? leaves(c) : [c]));
}
