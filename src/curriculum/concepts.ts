import { CURRICULUM, CurriculumTopic } from './data';

/*
 * Concepts shared between curriculum topics. Each topic lists its concepts as
 * short phrases; few phrases repeat word for word, so topics also count as
 * related when one names the other's concept inside a longer phrase
 * ("Bloom filters" in "Bloom filters and false positives") or when every key
 * word of the concept appears in the topic.
 */

const STOP = new Set(['and', 'the', 'for', 'with', 'from', 'into', 'what', 'when', 'how', 'why', 'its', 'vs', 'of', 'a', 'an', 'in', 'on', 'to', 'as', 'by', 'or', 'is', 'it', 'at', 'be']);

/** Lower case, no parentheses or punctuation, single spaces. */
export function normConcept(s: string): string {
  return ` ${s.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[’'`]/g, '').replace(/[^\p{L}\p{N}+#*/-]+/gu, ' ').replace(/(^|\s)[-/]+|[-/]+(?=\s|$)/g, ' ').trim()} `.replace(/ s /g, ' ');
}

/** Words that carry meaning: no stop words, plurals folded. */
function keyWords(s: string): string[] {
  return normConcept(s).trim().split(' ').filter((w) => w.length > 1 && !STOP.has(w)).map(stem);
}

function stem(w: string): string {
  return w.length > 4 && w.endsWith('ies') ? w.slice(0, -3) + 'y' : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w;
}

const topicWords = new Map<string, Set<string>>();
function wordsOf(t: CurriculumTopic): Set<string> {
  let w = topicWords.get(t.id);
  if (!w) topicWords.set(t.id, w = new Set(keyWords([t.name, ...t.concepts].join(' '))));
  return w;
}

export interface ConceptMatch { topic: CurriculumTopic; how: 'exact' | 'phrase' | 'words'; via: string }

/** Every topic that relates to a concept, closest first; `exclude` (the topic it was clicked on) is left out. */
export function topicsWithConcept(concept: string, exclude?: string): ConceptMatch[] {
  const n = normConcept(concept);
  const words = keyWords(concept);
  const out: ConceptMatch[] = [];
  for (const t of CURRICULUM) {
    if (t.id === exclude) continue;
    let best: ConceptMatch | null = null;
    const rank = { exact: 0, phrase: 1, words: 2 } as const;
    const offer = (m: ConceptMatch) => { if (!best || rank[m.how] < rank[best.how]) best = m; };
    for (const c of [...t.concepts, t.name]) {
      const m = normConcept(c);
      if (m === n) offer({ topic: t, how: 'exact', via: c });
      else if ((m.includes(n) && n.trim().length >= 3) || (n.includes(m) && m.trim().length >= 4)) offer({ topic: t, how: 'phrase', via: c });
    }
    if (!best && words.length) {
      const text = wordsOf(t);
      const hit = words.filter((w) => text.has(w)).length;
      if (hit === words.length && (words.length > 1 || words[0].length >= 5)) best = { topic: t, how: 'words', via: '' };
    }
    if (best) out.push(best);
  }
  const rank = { exact: 0, phrase: 1, words: 2 };
  return out.sort((a, b) => rank[a.how] - rank[b.how] || Number(a.topic.year) - Number(b.topic.year));
}
