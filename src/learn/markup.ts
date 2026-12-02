import { h } from '../ui/dom';
import { inlineText, term } from './glossary';

/** Renders the small inline markup used by Learn pages and the glossary. */
export function md(text: string): Node[] {
  const out: Node[] = [];
  const re = /\[\[([a-z0-9-]+)(?:\|([^\]]+))?\]\]|\[([^\]]+)\]\(([^)]+)\)|\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(document.createTextNode(text.slice(last, m.index)));
    if (m[1]) out.push(termLink(m[1], m[2]));
    else if (m[3]) out.push(h('a', { href: m[4], ...(m[4].startsWith('http') ? { target: '_blank', rel: 'noopener' } : {}) }, m[3]));
    else if (m[5]) out.push(h('strong', {}, m[5]));
    else if (m[6]) out.push(h('em', {}, m[6]));
    else if (m[7]) out.push(h('code', {}, m[7]));
    last = re.lastIndex;
  }
  if (last < text.length) out.push(document.createTextNode(text.slice(last)));
  return out;
}

/** A dotted-underline link to a glossary entry, with its definition as a tooltip. */
export function termLink(id: string, text?: string): HTMLElement {
  const t = term(id);
  const plain = t ? t.def.replace(/\[\[([a-z0-9-]+)(?:\|([^\]]+))?\]\]/g, (_, a, b) => { const x = term(a); return b ?? (x ? inlineText(x) : a); }).replace(/[*`]/g, '') : '';
  return h('a', { class: 'term', href: `#/learn/glossary?t=${id}`, title: plain }, text ?? (t ? inlineText(t) : id));
}

export function para(text: string): HTMLParagraphElement {
  return h('p', {}, md(text));
}
