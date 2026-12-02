import type { Route } from '../router';
import { CAConfig, mountCAExplorer, mountCAGallery } from './ca1d/view';
import { mountHypergraphExplorer, mountHypergraphGallery } from './hypergraph/view';

export interface Category {
  id: string;
  name: string;
  blurb: string;
  /** Size of the numbered rule space, if there is one. */
  space?: string;
  status: 'ready' | 'planned';
  mount?: (root: HTMLElement, route: Route) => () => void;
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
    mount: ca(ECA),
  },
  {
    id: 'tca3',
    name: TCA3.name,
    blurb: 'Three colours, where the new colour depends only on the sum of the three cells above. A bigger space with the same mix of behaviours.',
    space: '2,187 codes',
    status: 'ready',
    mount: ca(TCA3),
  },
  {
    id: 'hypergraph',
    name: 'Spatial hypergraphs',
    blurb: 'Wolfram-model rewriting: a rule repeatedly replaces small patterns of relations among abstract points. Space-like structures can emerge from nothing but self-loops.',
    space: 'curated + random by signature',
    status: 'ready',
    mount: (root, route) => (route.path[1] === 'gallery' ? mountHypergraphGallery(root, route.query) : mountHypergraphExplorer(root, route.query)),
  },
  { id: 'turing', name: 'Turing machines', blurb: 'A head with a few states moving on a tape of cells. Numbered by state and colour count.', space: '4,096 (2 states, 2 colours)', status: 'planned' },
  { id: 'mobile', name: 'Mobile automata', blurb: 'Like cellular automata, but only one active cell is updated at each step.', status: 'planned' },
  { id: 'substitution', name: 'Substitution systems', blurb: 'Each element is replaced by a block of new elements every step, giving nested patterns.', status: 'planned' },
  { id: 'tag', name: 'Tag systems', blurb: 'Remove elements from the front of a sequence and append blocks to the end depending on what was removed.', status: 'planned' },
  { id: 'multiway', name: 'Multiway systems', blurb: 'String rewriting where every possible replacement is followed, giving a branching graph of states.', status: 'planned' },
  { id: 'register', name: 'Register machines', blurb: 'A few registers holding integers, a tiny program of increments and decrement-jumps.', status: 'planned' },
];

export function category(id: string): Category | undefined {
  return CATEGORIES.find((c) => c.id === id);
}
