import { allGroups, Category, CategoryGroup, category, groupLessons, groupTrail, isGroup, leaves, lessonTrail, TREE } from './categories/registry';
import { topic, TOPICS, Topic } from './learn/topics';
import { href } from './router';
import { h } from './ui/dom';

/*
 * The index of Stutorials: subjects on the home page, one page per subject or
 * sub-topic (#/subject/<group id>), a search over everything, and the
 * collapsible tree in the side navigation.
 */

export function readySims(g: CategoryGroup): Category[] {
  return leaves(g).map((id) => category(id)).filter((c): c is Category => c?.status === 'ready');
}

function plannedSims(g: CategoryGroup): Category[] {
  return leaves(g).map((id) => category(id)).filter((c): c is Category => c?.status === 'planned');
}

function counts(g: CategoryGroup): string {
  const l = groupLessons(g).length, s = readySims(g).length, p = plannedSims(g).length;
  const parts = [l ? `${l} lesson${l === 1 ? '' : 's'}` : '', s ? `${s} simulation${s === 1 ? '' : 's'}` : '', !l && !s && p ? `${p} planned` : ''];
  return parts.filter(Boolean).join(' · ');
}

function crumbs(trail: CategoryGroup[], linkLast = true): HTMLElement {
  const items: (Node | string)[] = [h('a', { href: '#/' }, 'Index')];
  trail.forEach((g, i) => {
    items.push(' › ');
    items.push(i < trail.length - 1 || linkLast ? h('a', { href: href(`subject/${g.id}`) }, g.name) : g.name);
  });
  return h('nav', { class: 'crumbs' }, ...items);
}

export function simCard(c: Category, trail?: CategoryGroup[]): HTMLElement {
  const body = [
    trail ? h('div', { class: 'crumbs' }, trail.map((g) => g.name).join(' › ')) : null,
    h('div', { class: 'card-top' }, h('h2', {}, c.name), c.status === 'planned' ? h('span', { class: 'tag' }, 'coming later') : h('span', { class: 'kind sim' }, c.gallery === false && c.action ? 'Game' : 'Simulation')),
    h('p', {}, c.blurb),
    c.space ? h('small', { class: 'muted' }, c.space) : null,
  ];
  return c.status === 'ready'
    ? h('div', { class: 'card' }, ...body, h('div', { class: 'row' },
        h('a', { class: 'btn primary', href: href(c.id) }, c.action ?? 'Explore'),
        c.gallery === false ? null : h('a', { class: 'btn', href: href(`${c.id}/gallery`) }, 'Browse rules'),
        c.learn ? h('a', { class: 'btn ghost', href: `#/learn/${c.learn}` }, 'Learn') : null))
    : h('div', { class: 'card planned' }, ...body);
}

export function lessonCard(t: Topic, trail?: CategoryGroup[] | null): HTMLElement {
  return h('a', { class: 'card topic-card', href: `#/learn/${t.id}` },
    trail ? h('div', { class: 'crumbs' }, trail.map((g) => g.name).join(' › ')) : null,
    h('div', { class: 'card-top' }, h('h2', {}, t.title), h('span', { class: 'kind lesson' }, 'Lesson')),
    h('p', {}, t.summary));
}

function subjectTile(g: CategoryGroup): HTMLElement {
  const subs = g.children.filter(isGroup);
  const empty = !groupLessons(g).length && !readySims(g).length;
  return h('a', { class: `subject-tile ${empty ? 'soon' : ''}`, href: href(`subject/${g.id}`) },
    h('div', { class: 'subject-icon' }, g.icon ?? '•'),
    h('div', { class: 'subject-body' },
      h('h2', {}, g.name),
      h('p', {}, g.blurb),
      subs.length ? h('div', { class: 'subject-subs' }, subs.map((s) => h('span', {}, s.name))) : null,
      h('small', { class: 'muted' }, empty ? `Coming later · ${counts(g)}` : counts(g))));
}

/** One group's own lessons and simulations, then its sub-groups. */
function groupSection(g: CategoryGroup, depth: number): HTMLElement {
  const lessons = (g.lessons ?? []).map((id) => topic(id)).filter((t): t is Topic => !!t);
  const sims = g.children.filter((c): c is string => !isGroup(c)).map((id) => category(id)).filter((c): c is Category => !!c);
  const ready = sims.filter((c) => c.status === 'ready'), planned = sims.filter((c) => c.status === 'planned');
  const title = depth === 0 ? null : h(depth === 1 ? 'h2' : 'h3', { class: 'group-title' }, h('a', { href: href(`subject/${g.id}`) }, g.name));
  return h('section', { class: `home-group depth-${Math.min(depth, 2)}` },
    title,
    depth === 0 ? null : h('p', { class: 'muted group-blurb' }, g.blurb),
    lessons.length || ready.length ? h('div', { class: 'cards' }, lessons.map((t) => lessonCard(t)), ready.map((c) => simCard(c))) : null,
    planned.length ? h('div', { class: 'cards planned-cards' }, planned.map((c) => simCard(c))) : null,
    ...g.children.filter(isGroup).map((sub) => groupSection(sub, depth + 1)));
}

export function subjectPage(root: HTMLElement, id: string): void {
  const trail = groupTrail(id);
  if (!trail) { root.append(h('div', { class: 'home' }, h('h1', {}, 'Not found'), h('p', {}, h('a', { href: '#/' }, 'Back to the index')))); return; }
  const g = trail[trail.length - 1];
  const top = trail[0];
  root.append(h('div', { class: 'home subject' },
    h('header', { class: 'hero small-hero' },
      crumbs(trail.slice(0, -1)),
      h('h1', {}, trail.length === 1 && g.icon ? h('span', { class: 'subject-icon inline' }, g.icon) : null, g.name),
      h('p', {}, g.blurb),
      h('small', { class: 'muted' }, counts(g) || 'Nothing here yet'),
      trail.length > 1 ? null : g.children.some(isGroup)
        ? h('div', { class: 'chips subject-jump' }, g.children.filter(isGroup).map((s) => h('a', { class: 'chip', href: href(`subject/${s.id}`) }, s.name)))
        : null),
    groupSection(g, 0),
    !groupLessons(top).length && !readySims(top).length
      ? h('p', { class: 'note' }, 'Nothing in this subject is written yet. These are the first lessons planned; ask for any of them, or for something else entirely, and it will be added here.')
      : null));
  window.scrollTo(0, 0);
}

interface Hit { score: number; el: () => HTMLElement }

function matchScore(q: string[], title: string, text: string): number {
  const T = title.toLowerCase(), X = text.toLowerCase();
  let s = 0;
  for (const w of q) {
    if (T.includes(w)) s += 3;
    else if (X.includes(w)) s += 1;
    else return 0;
  }
  return s;
}

/** Lessons, simulations and topics matching a query, best first. */
export function search(query: string): HTMLElement[] {
  const q = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!q.length) return [];
  const hits: Hit[] = [];
  for (const g of allGroups()) {
    const s = matchScore(q, g.name, g.blurb);
    if (s) hits.push({ score: s + 0.5, el: () => h('a', { class: 'card topic-card', href: href(`subject/${g.id}`) },
      h('div', { class: 'crumbs' }, (groupTrail(g.id) ?? []).slice(0, -1).map((x) => x.name).join(' › ') || 'Subject'),
      h('div', { class: 'card-top' }, h('h2', {}, g.name), h('span', { class: 'kind' }, 'Topic')), h('p', {}, g.blurb)) });
  }
  for (const t of TOPICS) {
    const s = matchScore(q, t.title, `${t.summary} ${t.section}`);
    if (s) hits.push({ score: s + 0.3, el: () => lessonCard(t, lessonTrail(t.id)) });
  }
  for (const c of [...allGroups()].flatMap((g) => g.children.filter((x): x is string => !isGroup(x)))) {
    const cat = category(c);
    if (!cat) continue;
    const s = matchScore(q, cat.name, `${cat.blurb} ${cat.space ?? ''}`);
    if (s) hits.push({ score: s - (cat.status === 'planned' ? 1 : 0), el: () => simCard(cat, groupTrailOf(cat.id)) });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, 30).map((x) => x.el());
}

function groupTrailOf(catId: string): CategoryGroup[] {
  const g = allGroups().find((x) => x.children.includes(catId));
  return g ? groupTrail(g.id) ?? [] : [];
}

export function home(root: HTMLElement, query: string): void {
  const results = h('div', { class: 'cards search-results' });
  const subjects = h('div', { class: 'subjects' }, TREE.map(subjectTile));
  const input = h('input', { type: 'search', class: 'wide index-search', placeholder: 'Search lessons and simulations…  (try “gradient”, “glider”, “collision”)', value: query });
  const run = () => {
    const v = input.value.trim();
    const found = search(v);
    results.replaceChildren(...(v && !found.length ? [h('p', { class: 'muted' }, 'Nothing matches yet. Ask for a lesson on it!')] : found));
    results.hidden = !v;
    subjects.hidden = !!v;
    history.replaceState(null, '', v ? href('', { q: v }) : '#/');
  };
  input.addEventListener('input', run);
  root.append(h('div', { class: 'home' },
    h('header', { class: 'hero' },
      h('h1', {}, 'Stutorials'),
      h('p', {}, 'Explanations you can play with. Each lesson takes one idea apart with live, interactive simulations: mathematics, physics, computer science, hardware, AI, and the strange world of simple programs.'),
      h('div', { class: 'callout' },
        h('strong', {}, 'New here? '), 'Start with ', h('a', { href: '#/learn/simple-programs' }, 'What is a simple program?'),
        ', build your own rule in ', h('a', { href: '#/learn/eca' }, 'Rule numbers'), ', see ', h('a', { href: '#/learn/cluster-lod' }, 'how Nanite draws huge meshes'),
        ', or look anything up in the ', h('a', { href: '#/learn/glossary' }, 'glossary'), '.'),
      input),
    results,
    subjects));
  results.hidden = true;
  if (query) run();
}

/** The side navigation's subject tree: collapsible, opened along the current route. */
const openGroups = new Set<string>();

export function navTree(here: string, link: (path: string, label: string, cls?: string) => HTMLElement): HTMLElement[] {
  const [first, second] = here.split('/');
  const activeGroup = first === 'subject' ? second : undefined;
  const activeCat = first && first !== 'subject' && first !== 'learn' ? first : undefined;
  const activeLesson = first === 'learn' ? second : undefined;
  const contains = (g: CategoryGroup): boolean =>
    g.id === activeGroup || (!!activeCat && leaves(g).includes(activeCat)) || (!!activeLesson && groupLessons(g).includes(activeLesson))
    || g.children.some((c) => isGroup(c) && contains(c));
  const branch = (g: CategoryGroup, depth: number): HTMLElement | null => {
    const sims = g.children.filter((c): c is string => !isGroup(c)).map((id) => category(id)).filter((c): c is Category => c?.status === 'ready');
    const subs = g.children.filter(isGroup).map((s) => branch(s, depth + 1)).filter((x): x is HTMLElement => !!x);
    const open = openGroups.has(g.id) || contains(g);
    const summary = h('summary', { class: `nav-sum depth-${depth}` },
      h('a', { href: href(`subject/${g.id}`), class: g.id === activeGroup ? 'active' : '' }, depth === 0 && g.icon ? `${g.icon}  ${g.name}` : g.name));
    const det = h('details', { class: `nav-branch depth-${depth}`, open }, summary,
      ...sims.map((c) => h('div', { class: 'nav-cat' }, link(c.id, shortName(c)), c.gallery === false || c.id !== activeCat ? null : link(`${c.id}/gallery`, 'Browse rules', 'sub'))),
      ...subs);
    det.addEventListener('toggle', () => { if (det.open) openGroups.add(g.id); else openGroups.delete(g.id); });
    if (sims.length || subs.length) return det;
    return depth > 0 ? null : h('div', { class: 'nav-leaf-subject' }, link(`subject/${g.id}`, `${g.icon ?? ''}  ${g.name}`.trim()));
  };
  return TREE.map((g) => branch(g, 0)).filter((x): x is HTMLElement => !!x);
}

function shortName(c: Category): string {
  return c.name.replace(/ cellular automata$/, '').replace(/^./, (x) => x.toUpperCase());
}
