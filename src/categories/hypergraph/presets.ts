export interface HyperPreset {
  name: string;
  rule: string;
  init: string;
  steps: number;
  note: string;
}

export const PRESETS: HyperPreset[] = [
  {
    name: 'Branching growth',
    rule: '{{x,y},{x,z}} -> {{x,z},{x,w},{y,w},{z,w}}',
    init: '{{0,0},{0,0}}',
    steps: 12,
    note: 'Two edges sharing a source are replaced by four, adding a vertex each time. A standard first example of a Wolfram-model rule.',
  },
  {
    name: 'Ternary surface',
    rule: '{{x,y,y},{y,z,u}} -> {{u,z,z},{u,x,v},{y,u,v}}',
    init: '{{0,0,0},{0,0,0}}',
    steps: 500,
    note: 'Only one place matches at a time, so it grows by one event per generation. Over hundreds of steps the triangles knit into something that looks like a two-dimensional surface.',
  },
  {
    name: 'Binary tree',
    rule: '{{x,y}} -> {{x,y},{y,z}}',
    init: '{{0,1}}',
    steps: 9,
    note: 'Every edge keeps itself and sprouts one new edge from its tip, so the edge count doubles each generation.',
  },
  {
    name: 'Ring subdivision',
    rule: '{{x,y}} -> {{x,z},{z,y}}',
    init: '{{0,0}}',
    steps: 8,
    note: 'Each edge is split in two. Starting from a self-loop this gives a ring that doubles in length every step.',
  },
  {
    name: 'Triangle subdivision',
    rule: '{{x,y,z}} -> {{x,u,w},{y,v,u},{z,w,v}}',
    init: '{{0,1,2}}',
    steps: 6,
    note: 'Each ternary edge (drawn as a shaded triangle) is replaced by three corner triangles, a nested Sierpiński-like structure.',
  },
  {
    name: 'Path doubling with back-links',
    rule: '{{x,y},{y,z}} -> {{w,y},{y,z},{z,w},{x,w}}',
    init: '{{0,0},{0,0}}',
    steps: 12,
    note: 'Two consecutive edges are rewired around a new vertex.',
  },
  {
    name: 'Unary seeds',
    rule: '{{x}} -> {{x,y},{y},{y}}',
    init: '{{0}}',
    steps: 8,
    note: 'Unary edges (drawn as rings) mark growth points; each spawns a new vertex carrying two more markers.',
  },
];
