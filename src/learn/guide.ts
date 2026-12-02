import { h } from '../ui/dom';
import { md } from './markup';

export interface Guide {
  intro: string;
  tries: { label: string; href: string }[];
  learn?: { label: string; topic: string }[];
}

const KEY = 'emergent.guideOpen';

/** Collapsible "What am I looking at?" box for an explorer panel. Remembers open/closed. */
export function guideBox(g: Guide): HTMLElement {
  let open = true;
  try { open = localStorage.getItem(KEY) !== '0'; } catch { /* ignore */ }
  const box = h('details', { class: 'guide', open },
    h('summary', {}, 'What am I looking at?'),
    h('p', {}, md(g.intro)),
    h('div', { class: 'tryit-title' }, 'Try this'),
    h('ul', {}, g.tries.map((t) => h('li', {}, h('a', { href: t.href }, t.label)))),
    g.learn?.length ? h('div', { class: 'row small' }, '📖 ', ...g.learn.flatMap((l, i) => [i ? ' · ' : '', h('a', { href: `#/learn/${l.topic}` }, l.label)])) : '');
  box.addEventListener('toggle', () => { try { localStorage.setItem(KEY, box.open ? '1' : '0'); } catch { /* ignore */ } });
  return box;
}
