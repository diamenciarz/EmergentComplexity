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
import { CURRICULUM } from '../curriculum/data';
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
  /** A symbol for top-level subjects. */
  icon?: string;
  /** Learn topic ids explained at this level of the tree. */
  lessons?: string[];
  /** Curriculum topics placed here (filled in from src/curriculum/data.ts). */
  topics?: string[];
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
  { id: 'marching-squares', name: 'Marching squares', blurb: 'Turning a grid of numbers into smooth outlines, the 2D cousin of marching cubes.', status: 'planned' },
  { id: 'pathfinding', name: 'Pathfinding (A*)', blurb: 'How game characters find their way: searching a graph with a guess of the distance left.', status: 'planned' },
  { id: 'gradient-descent', name: 'Gradient descent', blurb: 'Rolling downhill on a loss landscape: learning rates, momentum and Adam, and why training gets stuck or explodes.', status: 'planned' },
  { id: 'backprop', name: 'Backpropagation', blurb: 'The chain rule run backwards through a network, one node at a time, so every weight learns its share of the blame.', status: 'planned' },
  { id: 'attention', name: 'Attention and transformers', blurb: 'Queries, keys and values: how each token decides which others to listen to.', status: 'planned' },
  { id: 'diffusion', name: 'Diffusion models', blurb: 'Making images by learning to remove noise, one small step at a time.', status: 'planned' },
  { id: 'reinforcement-learning', name: 'Reinforcement learning', blurb: 'An agent in a grid world learning values and policies from reward alone.', status: 'planned' },
  { id: 'linear-maps', name: 'Matrices as transformations', blurb: 'Every matrix stretches, rotates or squashes space; drag the basis vectors and watch.', status: 'planned' },
  { id: 'eigenvectors', name: 'Eigenvectors and PCA', blurb: 'The directions a matrix only stretches, and how they find the main axes of a cloud of data.', status: 'planned' },
  { id: 'bayes', name: 'Bayes’ rule', blurb: 'Updating beliefs with evidence, drawn as areas so the arithmetic becomes obvious.', status: 'planned' },
  { id: 'fourier', name: 'Fourier transform', blurb: 'Any signal as a sum of circles spinning at different speeds, and why convolution becomes multiplication.', status: 'planned' },
  { id: 'chaos', name: 'Chaos and the logistic map', blurb: 'One line of algebra, period doubling and sensitive dependence on initial conditions.', status: 'planned' },
  { id: 'integrators', name: 'Numerical integration', blurb: 'Euler, Verlet and Runge–Kutta on an orbit: why some methods leak energy and others don’t.', status: 'planned' },
  { id: 'ising', name: 'Ising model and phase transitions', blurb: 'Tiny magnets that align with their neighbours, and the critical temperature where order suddenly appears.', status: 'planned' },
  { id: 'waves', name: 'The wave equation', blurb: 'Ripples, interference and standing waves on a grid you can poke.', status: 'planned' },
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
 * The index: subjects, then topics and sub-topics, as deep as needed. Leaves
 * (children that are strings) are simulations from CATEGORIES; `lessons` are
 * Learn topic ids (src/learn/topics.ts) explained at that level. To add a
 * simulation or a lesson, put its id in the right group (new groups are fine).
 * Every category and every Learn topic is placed exactly once (see the tests),
 * and lessons are read in tree order (the Learn pager follows it).
 */
export const TREE: CategoryGroup[] = [
  {
    id: 'complex-systems',
    icon: '✺',
    name: 'Complex systems',
    blurb: 'Tiny programs, enormous behaviour: cellular automata, rewriting systems and swarms, where simple local rules make patterns nobody wrote down.',
    lessons: ['simple-programs', 'classes', 'irreducibility', 'experimenting', 'interesting'],
    children: [
      {
        id: 'cellular',
        name: 'Cellular automata',
        blurb: 'A grid of cells that all update at once, each looking only at its neighbours.',
        children: [
          { id: 'ca1d', name: 'One-dimensional', blurb: 'A single row of cells; time runs down the page.', lessons: ['eca', 'totalistic'], children: ['eca', 'tca3'] },
          {
            id: 'ca2d',
            name: 'Two-dimensional',
            blurb: 'A flat grid of cells; time is animation.',
            lessons: ['life', 'life-objects'],
            children: [
              'life',
              { id: 'ca-continuous', name: 'Continuous (convolution)', blurb: 'Cells hold any value from 0 to 1 and look at their neighbourhood through a weighted sum, a convolution with a kernel.', lessons: ['convolution', 'lenia'], children: ['conv', 'lenia'] },
            ],
          },
          { id: 'ca-variants', name: 'Variants', blurb: 'Relaxing the “everyone updates at once” assumption.', lessons: ['mobile'], children: ['mobile'] },
        ],
      },
      {
        id: 'rewriting',
        name: 'Rewriting systems',
        blurb: 'Programs that repeatedly replace pieces of a structure with other pieces.',
        children: [
          { id: 'graphs', name: 'Graphs and hypergraphs', blurb: 'Rewriting networks of relations, where space itself can emerge.', lessons: ['hypergraphs', 'arity', 'signatures', 'dimension'], children: ['hypergraph'] },
          { id: 'strings', name: 'Strings and sequences', blurb: 'Rewriting rows of symbols.', lessons: ['substitution', 'tag', 'multiway'], children: ['substitution', 'tag', 'multiway'] },
        ],
      },
      {
        id: 'particles',
        name: 'Particles and collective motion',
        blurb: 'No grid at all: particles move continuously and interact with whatever is nearby. Cells, swimmers and flocks emerge from a handful of numbers.',
        lessons: ['particle-life', 'particle-organisms', 'boids'],
        children: ['particle-life', 'boids'],
      },
    ],
  },
  {
    id: 'ai',
    icon: '◈',
    name: 'AI and machine learning',
    blurb: 'What actually happens inside the models: how networks learn from gradients, why attention works, and how agents learn from reward.',
    children: [
      { id: 'ai-learning', name: 'How networks learn', blurb: 'Loss landscapes, gradients and the backpropagation that computes them.', children: ['gradient-descent', 'backprop'] },
      { id: 'ai-architectures', name: 'Architectures', blurb: 'The building blocks of modern models.', children: ['attention', 'diffusion'] },
      { id: 'ai-agents', name: 'Agents', blurb: 'Search, games, and learning to act from trial, error and reward.', children: ['reinforcement-learning'] },
    ],
  },
  {
    id: 'math',
    icon: '∑',
    name: 'Mathematics',
    blurb: 'The ideas everything else is built on, made visual: transformations you can drag, distributions you can sample, signals you can take apart, and the numerical methods that compute them.',
    children: [
      { id: 'math-discrete', name: 'Discrete mathematics', blurb: 'Sets, logic, proofs, counting and graphs.', children: [] },
      { id: 'math-number', name: 'Number theory and algebra', blurb: 'Modular arithmetic, primes, groups and finite fields: the maths of cryptography and error-correcting codes.', children: [] },
      { id: 'math-linear', name: 'Linear algebra', blurb: 'Vectors, matrices and what they do to space.', children: ['linear-maps', 'eigenvectors'] },
      { id: 'math-calculus', name: 'Calculus', blurb: 'Change, slopes and areas.', children: [] },
      { id: 'math-probability', name: 'Probability and information', blurb: 'Reasoning with uncertainty, measuring surprise, and sending messages through noise.', lessons: ['channel-capacity', 'ecc-codes'], children: ['bayes'] },
      { id: 'math-numerical', name: 'Numerical and iterative methods', blurb: 'Floating point, and the iterative methods that approximate what exact methods cannot afford: eigenvalues of huge matrices, sparse linear systems, roots and optima.', children: [] },
      { id: 'math-signals', name: 'Signals', blurb: 'Breaking any shape into waves.', children: ['fourier'] },
      { id: 'math-dynamics', name: 'Dynamics and chaos', blurb: 'Simple equations with unpredictable futures.', children: ['chaos'] },
    ],
  },
  {
    id: 'physics',
    icon: '⚛',
    name: 'Physics',
    blurb: 'Simulations of the physical world, from orbits to magnets, and the numerical tricks that keep them stable.',
    children: [
      { id: 'physics-mechanics', name: 'Mechanics', blurb: 'Forces, motion and how to integrate them without blowing up.', children: ['integrators'] },
      { id: 'physics-statistical', name: 'Statistical physics', blurb: 'Order from many interacting parts.', children: ['ising'] },
      { id: 'physics-waves', name: 'Waves', blurb: 'Interference, resonance and the wave equation.', children: ['waves'] },
    ],
  },
  {
    id: 'cs',
    icon: '⌘',
    name: 'Computer science',
    blurb: 'Everything a five-year Computer Science degree covers, from algorithms and the limits of computation to operating systems, networks, compilers, security and graphics.',
    children: [
      {
        id: 'cs-programming',
        name: 'Programming paradigms and concurrency',
        blurb: 'The models under the code: functional programming, and concurrency from data races to lock-free algorithms.',
        children: [
          { id: 'prog-basics', name: 'Programming basics', blurb: 'Imperative and object-oriented programming, memory and types.', children: [] },
          { id: 'prog-functional', name: 'Functional programming', blurb: 'Programming with values and functions instead of changing state.', children: [] },
          { id: 'prog-concurrency', name: 'Concurrency', blurb: 'Many things at once on shared memory, and how to get it right.', children: [] },
        ],
      },
      {
        id: 'algorithms',
        name: 'Algorithms and data structures',
        blurb: 'The core of computer science, taken apart so you can watch every step.',
        children: [
          { id: 'alg-structures', name: 'Data structures', blurb: 'Ways to organise data so the questions you ask are fast.', children: [] },
          { id: 'alg-design', name: 'Sorting and design paradigms', blurb: 'Divide and conquer, greedy choices and dynamic programming.', children: [] },
          { id: 'alg-graphs', name: 'Graph algorithms', blurb: 'Traversal, shortest paths, spanning trees, flows and geometry.', children: ['pathfinding'] },
          { id: 'alg-strings', name: 'String algorithms', blurb: 'Searching, comparing and indexing text and DNA.', children: [] },
          { id: 'alg-random', name: 'Randomised algorithms', blurb: 'Coins that make algorithms simpler, faster and smaller.', children: [] },
          { id: 'alg-approx', name: 'Approximation and optimisation', blurb: 'Good-enough answers to problems too hard to solve exactly.', children: [] },
          { id: 'alg-advanced', name: 'Advanced algorithms', blurb: 'MSc topics: amortisation, online and external-memory algorithms, and more.', children: [] },
        ],
      },
      {
        id: 'cs-theory',
        name: 'Theory of computation',
        blurb: 'What can be computed at all, and what can be computed efficiently.',
        children: [
          {
            id: 'machines',
            name: 'Models of computation',
            blurb: 'Programs with an explicit head or registers, closest to ordinary computers, and the limits of what any computer can do.',
            lessons: ['turing', 'machine-behaviour', 'register'],
            children: ['turing', 'register'],
          },
        ],
      },
      {
        id: 'cs-os',
        name: 'Operating systems',
        blurb: 'The software that shares one machine between many programs.',
        children: [
          { id: 'os-processes', name: 'Processes and scheduling', blurb: 'Running many programs on a few cores.', children: [] },
          { id: 'os-memory', name: 'Memory management', blurb: 'Giving every program its own address space.', children: [] },
          { id: 'os-storage', name: 'Storage and I/O', blurb: 'Files, disks and devices.', children: [] },
          { id: 'os-virtualisation', name: 'Virtualisation', blurb: 'Machines inside machines.', children: [] },
        ],
      },
      {
        id: 'cs-networks',
        name: 'Computer networks',
        blurb: 'The layers of the internet, and every acronym in between.',
        children: [
          { id: 'net-basics', name: 'Foundations', blurb: 'Layers, signals and how to measure a network.', lessons: ['net-layers'], children: [] },
          { id: 'net-link', name: 'Link layer', blurb: 'Getting a frame to the next machine: Ethernet and Wi-Fi.', children: [] },
          { id: 'net-internet', name: 'Network layer', blurb: 'IP addresses and routing across the internet.', children: [] },
          { id: 'net-transport', name: 'Transport layer', blurb: 'UDP and TCP: ports, reliability and congestion.', children: [] },
          { id: 'net-apps', name: 'Application layer', blurb: 'DNS, HTTP and the protocols apps speak.', children: [] },
          { id: 'net-advanced', name: 'Advanced networking', blurb: 'Programmable and mobile networks.', children: [] },
        ],
      },
      {
        id: 'cs-databases',
        name: 'Databases',
        blurb: 'How data is stored, found, and kept correct under concurrent use and crashes.',
        children: [
          { id: 'db-model', name: 'Data models and SQL', blurb: 'Tables, queries and schema design.', children: [] },
          { id: 'db-engine', name: 'Inside a database engine', blurb: 'Pages, indexes and query plans.', children: [] },
          { id: 'db-transactions', name: 'Transactions', blurb: 'Isolation, concurrency control and recovery.', children: [] },
          { id: 'db-beyond', name: 'Beyond relational', blurb: 'NoSQL, big data and vector search.', children: [] },
        ],
      },
      {
        id: 'cs-distributed',
        name: 'Parallel and distributed systems',
        blurb: 'Many processors and many machines working as one.',
        children: [
          { id: 'dist-parallel', name: 'Parallel computing', blurb: 'Speed-up from many cores and GPUs.', children: [] },
          { id: 'dist-foundations', name: 'Distributed foundations', blurb: 'Failures, messages and time.', children: [] },
          { id: 'dist-consensus', name: 'Consensus', blurb: 'Getting machines to agree.', children: [] },
          { id: 'dist-data', name: 'Distributed data', blurb: 'Replication, consistency and partitioning.', children: [] },
          { id: 'dist-cloud', name: 'Cloud systems', blurb: 'How services run at scale.', children: [] },
        ],
      },
      {
        id: 'cs-software',
        name: 'Software engineering',
        blurb: 'Architecture, testing, analysis and formal methods.',
        children: [],
      },
      {
        id: 'cs-languages',
        name: 'Programming languages and compilers',
        blurb: 'How source code becomes machine code, and the theory of languages.',
        children: [
          { id: 'lang-front', name: 'Compiler front end', blurb: 'Lexing, parsing and checking.', children: [] },
          { id: 'lang-middle', name: 'Optimisation and code generation', blurb: 'IR, analysis and machine code.', children: [] },
          { id: 'lang-runtime', name: 'Runtimes', blurb: 'Interpreters, JITs and garbage collectors.', children: [] },
          { id: 'lang-theory', name: 'Language theory', blurb: 'Lambda calculus, types and semantics.', children: [] },
        ],
      },
      {
        id: 'cs-security',
        name: 'Security and cryptography',
        blurb: 'Ciphers from the maths up, and how real systems are attacked and defended.',
        children: [
          { id: 'sec-crypto', name: 'Cryptography', blurb: 'Ciphers, hashes, signatures and key exchange.', children: [] },
          { id: 'sec-systems', name: 'Systems and web security', blurb: 'Exploits, mitigations and the attacks behind the headlines.', children: [] },
        ],
      },
      {
        id: 'cs-graphics',
        name: 'Computer graphics and simulation',
        blurb: 'Drawing worlds and making them move: rendering, geometry, animation and physics engines.',
        children: [
          { id: 'gfx-raster', name: 'Rasterisation', blurb: 'From triangles to pixels.', children: [] },
          { id: 'gfx-shading', name: 'Shading and lighting', blurb: 'Shaders, materials and shadows.', children: [] },
          { id: 'gfx-ray', name: 'Ray tracing', blurb: 'Following light backwards.', children: [] },
          { id: 'gfx-geometry', name: 'Geometry', blurb: 'Meshes, curves and implicit surfaces.', children: [] },
          { id: 'gfx-animation', name: 'Animation and physics', blurb: 'Skeletons, rigid bodies, cloth and fluids.', children: [] },
          { id: 'alg-graphics', name: 'Graphics algorithms', blurb: 'Drawing huge worlds fast.', lessons: ['cluster-lod'], children: ['cluster-lod', 'marching-squares'] },
          { id: 'alg-physics', name: 'Physics and collision', blurb: 'Making things touch, bounce and not fall through each other.', lessons: ['ccd'], children: ['ccd', 'spatial-hash'] },
        ],
      },
      { id: 'cs-hci', name: 'HCI and visualisation', blurb: 'How people perceive and use interfaces.', children: [] },
      { id: 'cs-society', name: 'Society and ethics', blurb: 'Law, ethics and sustainability.', children: [] },
    ],
  },
  {
    id: 'hardware',
    icon: '▣',
    name: 'Computer hardware',
    blurb: 'From a single transistor to a GPU running thousands of threads: how the machine under the code really works.',
    children: [
      { id: 'hw-logic', name: 'Digital logic', blurb: 'Switches that compute.', children: [] },
      { id: 'hw-cpu', name: 'Processors', blurb: 'How a CPU keeps busy.', children: [] },
      { id: 'hw-memory', name: 'Memory and storage', blurb: 'Why memory is the bottleneck, and how caches hide it.', children: [] },
      { id: 'hw-io', name: 'Input and output', blurb: 'Buses, interrupts and DMA.', children: [] },
      { id: 'hw-gpu', name: 'GPUs and accelerators', blurb: 'Massive parallelism, the engine of graphics and deep learning.', children: [] },
    ],
  },
  {
    id: 'games',
    icon: '◉',
    name: 'Games',
    blurb: 'Playable worlds built from the simulations above. Nothing in them is animated by hand: the creatures are the simulation.',
    lessons: ['swarm-pilot'],
    children: ['swarm-pilot'],
  },
];

// Curriculum topics (src/curriculum/data.ts) go into the group their `group` names.
for (const t of CURRICULUM) {
  const g = allGroups().find((x) => x.id === t.group);
  if (!g) throw new Error(`curriculum topic ${t.id}: no group ${t.group}`);
  (g.topics ??= []).push(t.id);
}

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

/** Every group in the tree, depth first. */
export function allGroups(groups: CategoryGroup[] = TREE): CategoryGroup[] {
  return groups.flatMap((g) => [g, ...allGroups(g.children.filter(isGroup))]);
}

export function group(id: string): CategoryGroup | undefined {
  return allGroups().find((g) => g.id === id);
}

/** The chain of groups leading to a group, including itself. */
export function groupTrail(id: string, groups: CategoryGroup[] = TREE, path: CategoryGroup[] = []): CategoryGroup[] | null {
  for (const g of groups) {
    if (g.id === id) return [...path, g];
    const found = groupTrail(id, g.children.filter(isGroup), [...path, g]);
    if (found) return found;
  }
  return null;
}

/** The chain of groups that holds a Learn topic, for breadcrumbs. */
export function lessonTrail(topicId: string): CategoryGroup[] | null {
  const g = allGroups().find((x) => x.lessons?.includes(topicId));
  return g ? groupTrail(g.id) : null;
}

/** All Learn topic ids in the tree, in reading order. */
export function lessonOrder(groups: CategoryGroup[] = TREE): string[] {
  return groups.flatMap((g) => [...(g.lessons ?? []), ...lessonOrder(g.children.filter(isGroup))]);
}

/** All lessons under a group, its sub-groups included. */
export function groupLessons(g: CategoryGroup): string[] {
  return lessonOrder([g]);
}

/** All curriculum topics under a group, its sub-groups included. */
export function groupTopics(g: CategoryGroup): string[] {
  return [...(g.topics ?? []), ...g.children.filter(isGroup).flatMap(groupTopics)];
}

/** The chain of groups that holds a curriculum topic. */
export function topicTrail(topicId: string): CategoryGroup[] | null {
  const g = allGroups().find((x) => x.topics?.includes(topicId));
  return g ? groupTrail(g.id) : null;
}
