/**
 * Extended mobile automata worth a look. Found by sampling about 50 million
 * rules from an all-white row (choosing each case only when the run first
 * needs it), keeping those whose visited region grows unevenly, and ranking
 * them by how varied the cells they leave behind are.
 */
export const EXTENDED_MOBILE_EXAMPLES: { n: number; note: string; steps?: number }[] = [
  { n: 874557210, note: 'random-looking', steps: 3000 },
  { n: 3222180278, note: 'random-looking', steps: 3000 },
  { n: 2151227099, note: 'random-looking, drifting', steps: 3000 },
];
