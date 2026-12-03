import { h } from '../ui/dom';
import type { Route } from '../router';
import { GLOSSARY } from './glossary';
import { md } from './markup';
import { Block, topic, Topic, TOPICS } from './topics';
import { CategoryGroup, isGroup, lessonOrder, lessonTrail, TREE } from '../categories/registry';
import { lessonCard } from '../home';

export function mountLearn(root: HTMLElement, route: Route): () => void {
  const sub = route.path[1];
  if (!sub) learnIndex(root);
  else if (sub === 'glossary') glossaryPage(root, route.query.get('t') ?? '');
  else topicPage(root, sub);
  window.scrollTo(0, 0);
  return () => {};
}

/** Topics in reading order: the index tree first, then any not placed in it. */
function ordered(): Topic[] {
  const placed = lessonOrder().map((id) => topic(id)).filter((t): t is Topic => !!t);
  return [...placed, ...TOPICS.filter((t) => !placed.includes(t))];
}

function learnIndex(root: HTMLElement): void {
  const placed = new Set(lessonOrder());
  const rest = TOPICS.filter((t) => !placed.has(t.id));
  const groupBlock = (trail: string[], ids: string[]) => h('div', { class: 'learn-group' },
    trail.length ? h('h3', {}, trail.join(' › ')) : null,
    h('div', { class: 'cards' }, ids.map((id) => topic(id)).filter((t): t is Topic => !!t).map((t) => lessonCard(t))));
  const subject = (g: CategoryGroup) => {
    const blocks: HTMLElement[] = [];
    const walk = (x: CategoryGroup, trail: string[]) => {
      if (x.lessons?.length) blocks.push(groupBlock(trail, x.lessons));
      x.children.filter(isGroup).forEach((c) => walk(c, [...trail, c.name]));
    };
    walk(g, []);
    return blocks.length ? h('section', { class: 'learn-section' }, h('h2', { class: 'group-title' }, h('a', { href: `#/subject/${g.id}` }, `${g.icon ?? ''} ${g.name}`.trim())), ...blocks) : null;
  };
  root.append(h('div', { class: 'learn' },
    h('header', { class: 'hero' },
      h('h1', {}, 'All lessons'),
      h('p', {}, 'Short explanations with live examples you can poke at, grouped by subject. Every page ends with experiments that open straight into the simulations.')),
    ...TREE.map(subject),
    rest.length ? h('section', { class: 'learn-section' }, h('h2', { class: 'group-title' }, 'More'), h('div', { class: 'cards' }, rest.map((t) => lessonCard(t)))) : null,
    h('section', { class: 'learn-section' },
      h('h2', { class: 'group-title' }, 'Reference'),
      h('div', { class: 'cards' }, h('a', { class: 'card topic-card', href: '#/learn/glossary' }, h('h2', {}, 'Glossary'), h('p', {}, `${GLOSSARY.length} terms, from arity to universality, each linked to where it is explained and where to see it.`))))));
}

function renderBlock(b: Block): Node {
  if (typeof b === 'string') return h('p', {}, md(b));
  if ('h' in b) return h('h2', {}, b.h);
  if ('list' in b) return h('ul', {}, b.list.map((x) => h('li', {}, md(x))));
  if ('note' in b) return h('aside', { class: 'note' }, md(b.note));
  if ('tryit' in b) return h('div', { class: 'tryit' }, h('div', { class: 'tryit-title' }, 'Try this'),
    h('ul', {}, b.tryit.map((t) => h('li', {}, h('a', { href: t.href }, t.label), t.note ? h('span', { class: 'muted' }, ` · ${t.note}`) : ''))));
  try {
    return b.widget();
  } catch (e) {
    console.error(e);
    return h('div', { class: 'error' }, 'This example failed to load.');
  }
}

function topicPage(root: HTMLElement, id: string): void {
  const t = topic(id);
  if (!t) { root.append(h('div', { class: 'learn' }, h('h1', {}, 'Not found'), h('a', { href: '#/learn' }, 'Back to Learn'))); return; }
  const order = ordered();
  const i = order.indexOf(t);
  const prev = order[i - 1], next = order[i + 1];
  const trail = lessonTrail(t.id);
  const terms = GLOSSARY.filter((g) => g.topic === t.id);
  root.append(h('article', { class: 'learn topic' },
    h('nav', { class: 'crumbs' }, h('a', { href: '#/learn' }, 'Lessons'),
      ...(trail ?? []).flatMap((g) => [' › ', h('a', { href: `#/subject/${g.id}` }, g.name)]), trail ? '' : ` › ${t.section}`),
    h('h1', {}, t.title),
    h('p', { class: 'lede' }, t.summary),
    ...t.blocks.map(renderBlock),
    terms.length ? h('aside', { class: 'related' }, h('div', { class: 'tryit-title' }, 'Terms on this page'),
      h('div', { class: 'chips' }, terms.map((g) => h('a', { class: 'chip', href: `#/learn/glossary?t=${g.id}` }, g.term)))) : '',
    h('div', { class: 'pager' },
      prev ? h('a', { class: 'btn', href: `#/learn/${prev.id}` }, `← ${prev.title}`) : h('span', {}),
      next ? h('a', { class: 'btn', href: `#/learn/${next.id}` }, `${next.title} →`) : h('a', { class: 'btn', href: '#/learn/glossary' }, 'Glossary →'))));
}

function glossaryPage(root: HTMLElement, focus: string): void {
  const sorted = [...GLOSSARY].sort((a, b) => a.term.localeCompare(b.term));
  const search = h('input', { type: 'search', placeholder: 'Filter terms…', class: 'wide' });
  const list = h('dl', { class: 'glossary' });
  const render = () => {
    const q = search.value.trim().toLowerCase();
    list.replaceChildren(...sorted.filter((g) => !q || g.term.toLowerCase().includes(q) || g.def.toLowerCase().includes(q)).flatMap((g) => {
      const t = g.topic ? topic(g.topic) : undefined;
      return [
        h('dt', { id: `term-${g.id}`, class: g.id === focus ? 'focus' : '' }, g.term),
        h('dd', { class: g.id === focus ? 'focus' : '' },
          h('p', {}, md(g.def)),
          h('div', { class: 'row small' },
            t ? h('a', { href: `#/learn/${t.id}` }, `Explained in: ${t.title}`) : '',
            g.try ? h('a', { href: g.try.href }, `See it: ${g.try.label}`) : '')),
      ];
    }));
  };
  search.addEventListener('input', render);
  render();
  root.append(h('div', { class: 'learn' },
    h('nav', { class: 'crumbs' }, h('a', { href: '#/learn' }, 'Learn'), ' › Glossary'),
    h('h1', {}, 'Glossary'),
    search, list));
  if (focus) requestAnimationFrame(() => document.getElementById(`term-${focus}`)?.scrollIntoView({ block: 'center' }));
}
