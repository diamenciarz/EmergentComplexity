import { allGroups, Category, CategoryGroup, category, groupLessons, groupTopics, groupTrail, isGroup, leaves, lessonTrail, topicTrail, TREE } from './categories/registry';
import { CURRICULUM, CurriculumTopic, Sim } from './curriculum/data';
import { normConcept, topicsWithConcept } from './curriculum/concepts';
import { curriculumTopic, setStatus, State, stateOf, statusOf, tally } from './curriculum/progress';
import { STATE_LABEL, tallyBar, tallyText } from './curriculum/view';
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
  const topics = groupTopics(g);
  const t = tally(topics);
  const parts = [l ? `${l} lesson${l === 1 ? '' : 's'}` : '', s ? `${s} simulation${s === 1 ? '' : 's'}` : '', !l && !s && p ? `${p} planned` : '',
    topics.length ? `${topics.length} curriculum topic${topics.length === 1 ? '' : 's'}, ${tallyText(t)}` : ''];
  return parts.filter(Boolean).join(' · ');
}

/** A count line that keeps itself current when topics are marked known. */
function countLine(g: CategoryGroup, empty = ''): HTMLElement {
  return h('small', { class: 'muted', dataset: { countGroup: g.id, empty } }, counts(g) || empty);
}

function refreshCounts(): void {
  document.querySelectorAll<HTMLElement>('[data-count-group]').forEach((el) => {
    const g = allGroups().find((x) => x.id === el.dataset.countGroup);
    if (g) el.textContent = counts(g) || el.dataset.empty || '';
  });
  document.querySelectorAll<HTMLElement>('[data-bar-group]').forEach((el) => {
    const g = allGroups().find((x) => x.id === el.dataset.barGroup);
    if (g) el.replaceWith(topicBar(g));
  });
}

/** The Learning map page for a group: its area's graph, or the overview if it spans several areas. */
function planLink(g: CategoryGroup): string {
  const areas = new Set(groupTopics(g).map((id) => curriculumTopic(id)!.area));
  return areas.size === 1 ? `plan/${[...areas][0]}` : 'plan';
}

function topicBar(g: CategoryGroup): HTMLElement {
  const bar = tallyBar(tally(groupTopics(g)));
  bar.dataset.barGroup = g.id;
  return bar;
}

/** One curriculum topic as a compact row: state, name (opens the Learning map), concepts, and a Known toggle. */
export function topicRow(id: string, trail?: CategoryGroup[] | null): HTMLElement {
  const t = curriculumTopic(id)!;
  const row = h('div', { class: 'topic-row' });
  const draw = () => {
    const st = stateOf(id);
    const known = statusOf(id) === 'known';
    row.className = `topic-row ${st}`;
    row.replaceChildren(...[
      h('span', { class: `dot ${st}`, title: STATE_LABEL[st] }),
      h('div', { class: 'topic-main' },
        trail ? h('div', { class: 'crumbs' }, trail.map((g) => g.name).join(' › ')) : null,
        h('a', { href: href(`plan/${t.area}`, { n: id }) }, t.name),
        h('small', { class: 'muted topic-concepts' }, t.concepts.flatMap((c, i) => [i ? ' · ' : '', h('a', { class: 'concept-link', href: href('concept', { c, from: id }), title: 'Other topics with this concept' }, c)]))),
      t.covers?.length ? h('span', { class: 'kind lesson' }, 'Lesson') : null,
      h('button', { class: `btn small known-toggle ${known ? 'on' : ''}`, title: known ? 'Marked as known' : 'Mark as known',
        onclick: () => { setStatus(id, known ? 'todo' : 'known'); draw(); refreshCounts(); } }, known ? '✓ Known' : 'Known?')].filter((x): x is HTMLElement => !!x));
  };
  draw();
  return row;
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
    g.icon ? h('div', { class: 'subject-icon' }, g.icon) : null,
    h('div', { class: 'subject-body' },
      h('h2', {}, g.name),
      h('p', {}, g.blurb),
      subs.length ? h('div', { class: 'subject-subs' }, subs.map((s) => h('span', {}, s.name))) : null,
      groupTopics(g).length ? topicBar(g) : null,
      empty && !groupTopics(g).length ? h('small', { class: 'muted' }, `Coming later · ${counts(g)}`) : countLine(g)));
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
    depth === 0 || !groupTopics(g).length ? null : h('div', { class: 'group-tally' }, topicBar(g), countLine(g)),
    lessons.length || ready.length ? h('div', { class: 'cards' }, lessons.map((t) => lessonCard(t)), ready.map((c) => simCard(c))) : null,
    planned.length ? h('div', { class: 'cards planned-cards' }, planned.map((c) => simCard(c))) : null,
    g.topics?.length ? h('div', { class: 'topic-list' }, g.topics.map((id) => topicRow(id))) : null,
    ...g.children.filter(isGroup).map((sub) => groupSection(sub, depth + 1)));
}

/** One level of a group: its own lessons, simulations and topics, with sub-topics as tiles to open. */
function levelSection(g: CategoryGroup): HTMLElement {
  const lessons = (g.lessons ?? []).map((id) => topic(id)).filter((t): t is Topic => !!t);
  const sims = g.children.filter((c): c is string => !isGroup(c)).map((id) => category(id)).filter((c): c is Category => !!c);
  const ready = sims.filter((c) => c.status === 'ready'), planned = sims.filter((c) => c.status === 'planned');
  const subs = g.children.filter(isGroup);
  const own = !!(g.topics?.length || lessons.length || sims.length);
  return h('section', { class: 'home-group depth-0' },
    lessons.length || ready.length ? h('div', { class: 'cards' }, lessons.map((t) => lessonCard(t)), ready.map((c) => simCard(c))) : null,
    subs.length ? h('div', { class: 'subjects sub-tiles' }, subs.map(subjectTile)) : null,
    planned.length ? h('div', { class: 'cards planned-cards' }, planned.map((c) => simCard(c))) : null,
    g.topics?.length ? h('h2', { class: 'group-title' }, subs.length ? 'Other curriculum topics' : 'Curriculum topics') : null,
    g.topics?.length ? h('div', { class: 'topic-list' }, g.topics.map((id) => topicRow(id))) : null,
    !own && !subs.length ? h('p', { class: 'muted' }, 'Nothing here yet.') : null);
}

/**
 * A subject or sub-topic page. By default it shows one level: its own
 * lessons, simulations and topics, and a tile per sub-topic to drill into.
 * `?all=1` shows everything below it on one page instead.
 */
export function subjectPage(root: HTMLElement, id: string, all = false): void {
  const trail = groupTrail(id);
  if (!trail) { root.append(h('div', { class: 'home' }, h('h1', {}, 'Not found'), h('p', {}, h('a', { href: '#/' }, 'Back to the index')))); return; }
  const g = trail[trail.length - 1];
  const top = trail[0];
  const hasSubs = g.children.some(isGroup);
  root.append(h('div', { class: 'home subject' },
    h('header', { class: 'hero small-hero' },
      crumbs(trail.slice(0, -1)),
      h('h1', {}, trail.length === 1 && g.icon ? h('span', { class: 'subject-icon inline' }, g.icon) : null, g.name),
      h('p', {}, g.blurb),
      groupTopics(g).length ? topicBar(g) : null,
      countLine(g, 'Nothing here yet'),
      h('div', { class: 'row' },
        groupTopics(g).length ? h('a', { class: 'btn small', href: href(planLink(g)) }, '🗺 Dependency graph') : null,
        groupTopics(g).length ? h('a', { class: 'btn small', href: href('', { in: g.id, kind: 'topic' }) }, '⌕ Filter these topics') : null,
        hasSubs ? h('a', { class: 'btn small ghost', href: href(`subject/${g.id}`, all ? {} : { all: 1 }) }, all ? '☰ One level at a time' : '☰ Show everything on one page') : null),
      all && hasSubs
        ? h('div', { class: 'chips subject-jump' }, g.children.filter(isGroup).map((s) => h('a', { class: 'chip', href: href(`subject/${s.id}`) }, s.name)))
        : null),
    all ? groupSection(g, 0) : levelSection(g),
    !groupLessons(top).length && !readySims(top).length
      ? h('p', { class: 'note' }, 'Nothing in this subject is written yet. These are the first lessons planned; ask for any of them, or for something else entirely, and it will be added here.')
      : null));
  window.scrollTo(0, 0);
}

/** Every curriculum topic that shares a concept, and the lessons that mention it (#/concept?c=…&from=…). */
export function conceptPage(root: HTMLElement, c: string, from: string | null): void {
  const src = from ? curriculumTopic(from) : undefined;
  const matches = topicsWithConcept(c, from ?? undefined);
  const close = matches.filter((m) => m.how !== 'words'), loose = matches.filter((m) => m.how === 'words');
  const n = normConcept(c);
  const lessons = TOPICS.filter((t) => normConcept(`${t.title} ${t.summary}`).includes(n));
  root.append(h('div', { class: 'home subject concept-page' },
    h('header', { class: 'hero small-hero' },
      h('nav', { class: 'crumbs' }, h('a', { href: '#/' }, 'Index'), ' › ', h('a', { href: href('plan') }, 'Learning map'), ' › Concept'),
      h('h1', {}, c),
      src ? h('p', {}, 'A concept of ', h('a', { href: href(`plan/${src.area}`, { n: src.id }) }, src.name), '.') : null,
      h('small', { class: 'muted' }, matches.length
        ? `${matches.length} other topic${matches.length === 1 ? '' : 's'} relate to it.`
        : 'No other curriculum topic mentions it yet.')),
    close.length ? h('h2', { class: 'group-title' }, 'Topics that cover it') : null,
    close.length ? h('div', { class: 'topic-list' }, close.map((m) => topicRow(m.topic.id, topicTrail(m.topic.id)))) : null,
    loose.length ? h('h2', { class: 'group-title' }, 'Topics that use the same words') : null,
    loose.length ? h('div', { class: 'topic-list' }, loose.map((m) => topicRow(m.topic.id, topicTrail(m.topic.id)))) : null,
    lessons.length ? h('h2', { class: 'group-title' }, 'Lessons that mention it') : null,
    lessons.length ? h('div', { class: 'cards' }, lessons.map((t) => lessonCard(t, lessonTrail(t.id)))) : null,
    src ? h('h2', { class: 'group-title' }, 'Where it comes from') : null,
    src ? h('div', { class: 'topic-list' }, topicRow(src.id, topicTrail(src.id))) : null));
  window.scrollTo(0, 0);
}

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

interface Hit { score: number; order: number; el: () => HTMLElement }

export type Kind = 'lesson' | 'sim' | 'topic';

/** Search filters, kept in the URL: kind, state, year, fit (comma lists), has=lesson, in=<group id>. */
export interface Filters { kind: Set<Kind>; state: Set<State>; year: Set<string>; fit: Set<Sim>; hasLesson: boolean; within: string | null }

export function readFilters(q: URLSearchParams): Filters {
  const list = <T extends string>(k: string) => new Set((q.get(k) ?? '').split(',').filter(Boolean) as T[]);
  return { kind: list<Kind>('kind'), state: list<State>('state'), year: list<string>('year'), fit: list<Sim>('fit'), hasLesson: q.get('has') === 'lesson', within: q.get('in') };
}

function writeFilters(f: Filters, q: URLSearchParams): void {
  for (const [k, v] of [['kind', f.kind], ['state', f.state], ['year', f.year], ['fit', f.fit]] as const) if (v.size) q.set(k, [...v].join(','));
  if (f.hasLesson) q.set('has', 'lesson');
  if (f.within) q.set('in', f.within);
}

/** Progress, year, fit and "has a lesson" only describe curriculum topics. */
function topicOnly(f: Filters): boolean {
  return !!(f.state.size || f.year.size || f.fit.size || f.hasLesson);
}

function anyFilter(f: Filters): boolean {
  return !!(f.kind.size || topicOnly(f) || f.within);
}

export function topicPasses(t: CurriculumTopic, f: Filters): boolean {
  return (!f.state.size || f.state.has(stateOf(t.id)))
    && (!f.year.size || f.year.has(t.year))
    && (!f.fit.size || f.fit.has(t.sim))
    && (!f.hasLesson || !!t.covers?.length);
}

function kinds(f: Filters): Set<Kind> {
  if (topicOnly(f)) return new Set(['topic']);
  return f.kind.size ? f.kind : new Set(['lesson', 'sim', 'topic']);
}

/** Lessons, simulations, subjects and curriculum topics matching a query and filters, best first. */
export function searchHits(query: string, f: Filters = readFilters(new URLSearchParams())): Hit[] {
  const q = query.toLowerCase().split(/\s+/).filter(Boolean);
  const score = (title: string, text: string) => (q.length ? matchScore(q, title, text) : 1);
  const k = kinds(f);
  const scope = f.within ? allGroups().find((g) => g.id === f.within) : undefined;
  const inScope = scope ? { lessons: new Set(groupLessons(scope)), sims: new Set(leaves(scope)), topics: new Set(groupTopics(scope)) } : null;
  const hits: Hit[] = [];
  let order = 0;
  if (q.length && !anyFilter(f)) for (const g of allGroups()) {
    const s = matchScore(q, g.name, g.blurb);
    if (s) hits.push({ score: s + 0.5, order: order++, el: () => h('a', { class: 'card topic-card', href: href(`subject/${g.id}`) },
      h('div', { class: 'crumbs' }, (groupTrail(g.id) ?? []).slice(0, -1).map((x) => x.name).join(' › ') || 'Subject'),
      h('div', { class: 'card-top' }, h('h2', {}, g.name), h('span', { class: 'kind' }, 'Subject')), h('p', {}, g.blurb)) });
  }
  if (k.has('lesson')) for (const t of TOPICS) {
    if (inScope && !inScope.lessons.has(t.id)) continue;
    const s = score(t.title, `${t.summary} ${t.section}`);
    if (s) hits.push({ score: s + 0.3, order: order++, el: () => lessonCard(t, lessonTrail(t.id)) });
  }
  if (k.has('sim')) for (const c of allGroups().flatMap((g) => g.children.filter((x): x is string => !isGroup(x)))) {
    const cat = category(c);
    if (!cat || (inScope && !inScope.sims.has(c))) continue;
    const s = score(cat.name, `${cat.blurb} ${cat.space ?? ''}`);
    if (s) hits.push({ score: s - (cat.status === 'planned' ? 1 : 0), order: order++, el: () => simCard(cat, groupTrailOf(cat.id)) });
  }
  if (k.has('topic')) for (const t of CURRICULUM) {
    if (inScope && !inScope.topics.has(t.id)) continue;
    if (!topicPasses(t, f)) continue;
    const s = score(t.name, t.concepts.join(' '));
    if (s) hits.push({ score: s - 0.5, order: order++, el: () => topicRow(t.id, topicTrail(t.id)) });
  }
  return hits.sort((a, b) => b.score - a.score || a.order - b.order);
}

/** The first results as elements (kept for callers that only want a short list). */
export function search(query: string): HTMLElement[] {
  return searchHits(query).slice(0, 30).map((x) => x.el());
}

function groupTrailOf(catId: string): CategoryGroup[] {
  const g = allGroups().find((x) => x.children.includes(catId));
  return g ? groupTrail(g.id) ?? [] : [];
}

const FILTER_ROWS: { key: 'kind' | 'state' | 'year' | 'fit'; label: string; options: [string, string][] }[] = [
  { key: 'kind', label: 'Show', options: [['lesson', 'Lessons'], ['sim', 'Simulations'], ['topic', 'Curriculum topics']] },
  { key: 'state', label: 'Progress', options: [['ready', 'Ready to learn'], ['known', 'Known'], ['locked', 'Locked'], ['skip', 'Skipped']] },
  { key: 'year', label: 'Year', options: [['1', 'Y1 BSc'], ['2', 'Y2 BSc'], ['3', 'Y3 BSc'], ['4', 'Y4 MSc'], ['5', 'Y5 MSc']] },
  { key: 'fit', label: 'Simulation fit', options: [['strong', 'Strong'], ['good', 'Good'], ['light', 'Light']] },
];

const PAGE = 60;

export function home(root: HTMLElement, params: URLSearchParams): void {
  const f = readFilters(params);
  const results = h('div', { class: 'cards search-results' });
  const summary = h('div', { class: 'row search-summary' });
  const subjects = h('div', { class: 'subjects' }, TREE.map(subjectTile));
  const input = h('input', { type: 'search', class: 'wide index-search', placeholder: 'Search lessons, simulations and topics…  (try “gradient”, “glider”, “TCP”)', value: params.get('q') ?? '' });
  const filterBox = h('div', { class: 'search-filters' });
  let shown = PAGE;
  const drawFilters = () => {
    const only = topicOnly(f);
    const scope = f.within ? allGroups().find((g) => g.id === f.within) : undefined;
    filterBox.replaceChildren(
      ...FILTER_ROWS.map((row) => h('div', { class: 'filter-row' }, h('span', { class: 'filter-label' }, row.label),
        ...row.options.map(([v, label]) => {
          const set = f[row.key] as Set<string>;
          const off = row.key === 'kind' && only && v !== 'topic';
          return h('button', { class: `chip filter ${set.has(v) || (row.key === 'kind' && only && v === 'topic') ? 'on' : ''} ${off ? 'off' : ''}`, disabled: off,
            title: off ? 'Progress, year and fit only apply to curriculum topics' : '',
            onclick: () => { if (set.has(v)) set.delete(v); else set.add(v); shown = PAGE; run(); } }, label);
        }),
        row.key === 'fit' ? h('button', { class: `chip filter ${f.hasLesson ? 'on' : ''}`, onclick: () => { f.hasLesson = !f.hasLesson; shown = PAGE; run(); } }, 'Has a lesson') : null)),
      scope ? h('div', { class: 'filter-row' }, h('span', { class: 'filter-label' }, 'Within'),
        h('button', { class: 'chip filter on', title: 'Search everywhere', onclick: () => { f.within = null; run(); } }, `${scope.name} ✕`)) : '');
  };
  const run = () => {
    const v = input.value.trim();
    const active = !!v || anyFilter(f);
    drawFilters();
    const hits = active ? searchHits(v, f) : [];
    const more = hits.length > shown ? h('button', { class: 'btn', onclick: () => { shown += PAGE * 4; run(); } }, `Show more (${hits.length - shown} left)`) : null;
    results.replaceChildren(...(active && !hits.length ? [h('p', { class: 'muted' }, v ? 'Nothing matches yet. Ask for a lesson on it!' : 'Nothing matches these filters.')] : hits.slice(0, shown).map((x) => x.el())));
    if (more) results.append(h('div', { class: 'show-more' }, more));
    summary.replaceChildren(...(active ? [h('small', { class: 'muted' }, `${hits.length} result${hits.length === 1 ? '' : 's'}${topicOnly(f) ? ' · curriculum topics only' : ''}`),
      anyFilter(f) ? h('button', { class: 'btn small ghost', onclick: () => { f.kind.clear(); f.state.clear(); f.year.clear(); f.fit.clear(); f.hasLesson = false; f.within = null; shown = PAGE; run(); } }, 'Clear filters') : ''] : []));
    results.hidden = !active;
    summary.hidden = !active;
    subjects.hidden = active;
    const qs = new URLSearchParams();
    if (v) qs.set('q', v);
    writeFilters(f, qs);
    history.replaceState(null, '', href('', qs));
  };
  input.addEventListener('input', () => { shown = PAGE; run(); });
  root.append(h('div', { class: 'home' },
    h('header', { class: 'hero' },
      h('h1', {}, 'Stutorials'),
      h('p', {}, 'Explanations you can play with. Each lesson takes one idea apart with live, interactive simulations: mathematics, physics, computer science, hardware, AI, and the strange world of simple programs.'),
      h('div', { class: 'callout' },
        h('strong', {}, 'New here? '), 'Start with ', h('a', { href: '#/learn/simple-programs' }, 'What is a simple program?'),
        ', build your own rule in ', h('a', { href: '#/learn/eca' }, 'Rule numbers'), ', see ', h('a', { href: '#/learn/cluster-lod' }, 'how Nanite draws huge meshes'),
        ', or look anything up in the ', h('a', { href: '#/learn/glossary' }, 'glossary'), '.'),
      input,
      filterBox),
    summary,
    results,
    subjects));
  run();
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
    const lessons = (g.lessons ?? []).map((id) => topic(id)).filter((t): t is Topic => !!t);
    const sims = g.children.filter((c): c is string => !isGroup(c)).map((id) => category(id)).filter((c): c is Category => c?.status === 'ready');
    const subs = g.children.filter(isGroup).map((s) => branch(s, depth + 1)).filter((x): x is HTMLElement => !!x);
    const topics = g.topics ?? [];
    const open = openGroups.has(g.id) || contains(g);
    const summary = h('summary', { class: `nav-sum depth-${depth}` },
      h('a', { href: href(`subject/${g.id}`), class: g.id === activeGroup ? 'active' : '' }, depth === 0 && g.icon ? `${g.icon}  ${g.name}` : g.name));
    const det = h('details', { class: `nav-branch depth-${depth}`, open }, summary,
      ...lessons.map((t) => h('div', { class: 'nav-cat nav-lesson' }, link(`learn/${t.id}`, `📖 ${t.title}`))),
      ...sims.map((c) => h('div', { class: 'nav-cat nav-sim' }, link(c.id, `▶ ${shortName(c)}`), c.gallery === false || c.id !== activeCat ? null : link(`${c.id}/gallery`, 'Browse rules', 'sub'))),
      ...subs,
      topics.length ? topicFold(g, topics, depth + 1) : null);
    det.addEventListener('toggle', () => { if (det.open) openGroups.add(g.id); else openGroups.delete(g.id); });
    if (lessons.length || sims.length || subs.length || topics.length) return det;
    return depth > 0 ? null : h('div', { class: 'nav-leaf-subject' }, link(`subject/${g.id}`, `${g.icon ?? ''}  ${g.name}`.trim()));
  };
  return TREE.map((g) => branch(g, 0)).filter((x): x is HTMLElement => !!x);
}

/** A group's curriculum topics in the side navigation, folded away under one line. */
function topicFold(g: CategoryGroup, ids: string[], depth: number): HTMLElement {
  const key = `topics:${g.id}`;
  const t = tally(ids);
  const det = h('details', { class: `nav-branch nav-topics depth-${depth}`, open: openGroups.has(key) },
    h('summary', { class: `nav-sum depth-${depth}` }, h('span', { class: 'nav-topics-sum', title: tallyText(t) }, `◇ ${ids.length} topic${ids.length === 1 ? '' : 's'}`, h('small', {}, ` ${t.known}/${t.total - t.skip} known`))),
    ...ids.map((id) => {
      const c = curriculumTopic(id)!;
      return h('a', { class: 'nav-topic', href: href(`plan/${c.area}`, { n: id }), title: `${c.name} · ${STATE_LABEL[stateOf(id)]}` }, h('span', { class: `dot ${stateOf(id)}` }), c.name);
    }));
  det.addEventListener('toggle', () => { if (det.open) openGroups.add(key); else openGroups.delete(key); });
  return det;
}

function shortName(c: Category): string {
  return c.name.replace(/ cellular automata$/, '').replace(/^./, (x) => x.toUpperCase());
}
