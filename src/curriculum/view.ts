import type { Route } from '../router';
import { href, replaceQuery } from '../router';
import { h } from '../ui/dom';
import { category, topicTrail } from '../categories/registry';
import { topic } from '../learn/topics';
import { AREAS, CURRICULUM, Status } from './data';
import { layoutArea } from './layout';
import { topicsWithConcept } from './concepts';
import { expand } from '../ui/expand';
import { area, areaTopics, curriculumTopic, dependents, onProgressChange, resetProgress, setStatus, stateOf, State, statusOf, tally, Tally } from './progress';

/*
 * The Learning map (#/plan): every area of the CS curriculum with progress,
 * and one dependency graph per area (#/plan/<area>?n=<topic>). Colours:
 * known (green), ready to learn (every prerequisite known, orange), locked
 * (grey-blue), skipped (faint). Click a topic to see its concepts and mark it.
 */

const SVG = 'http://www.w3.org/2000/svg';
function s<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, ...kids: (SVGElement | string)[]): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  for (const c of kids) el.append(c);
  return el;
}

export const STATE_LABEL: Record<State, string> = { known: 'Known', ready: 'Ready to learn', locked: 'Locked', skip: 'Skipped' };

export function tallyBar(t: Tally): HTMLElement {
  const seg = (n: number, cls: string, label: string) => n ? h('span', { class: `seg ${cls}`, style: { flexGrow: String(n) }, title: `${n} ${label}` }) : null;
  return h('div', { class: 'tally-bar' }, seg(t.known, 'known', 'known'), seg(t.ready, 'ready', 'ready to learn'), seg(t.locked, 'locked', 'locked'), seg(t.skip, 'skip', 'skipped'));
}

export function tallyText(t: Tally): string {
  if (t.total && t.skip === t.total) return 'skipped for now';
  return `${t.known} of ${t.total - t.skip} known${t.ready ? ` · ${t.ready} ready to learn` : ''}`;
}

function legend(): HTMLElement {
  return h('div', { class: 'plan-legend' },
    (['known', 'ready', 'locked', 'skip'] as State[]).map((st) => h('span', { class: 'legend-item' }, h('span', { class: `dot ${st}` }), STATE_LABEL[st])),
    h('span', { class: 'legend-item' }, h('span', { class: 'dot lesson' }), 'Has a lesson'),
    h('span', { class: 'legend-item' }, h('span', { class: 'dot ghost' }), 'From another area'));
}

/** Everything that (transitively) depends on a topic: how much learning it opens up. */
function reach(id: string, seen = new Set<string>()): Set<string> {
  for (const d of dependents(id)) if (!seen.has(d.id)) { seen.add(d.id); reach(d.id, seen); }
  return seen;
}

function overview(root: HTMLElement): void {
  const all = tally(CURRICULUM.map((t) => t.id));
  const ready = CURRICULUM.filter((t) => stateOf(t.id) === 'ready')
    .map((t) => ({ t, opens: [...reach(t.id)].filter((x) => statusOf(x) === 'todo').length }))
    .sort((a, b) => b.opens - a.opens || Number(a.t.year) - Number(b.t.year)).slice(0, 16);
  root.append(h('div', { class: 'home plan' },
    h('header', { class: 'hero small-hero' },
      h('h1', {}, 'Learning map'),
      h('p', {}, 'What a five-year Computer Science degree (BSc + MSc) covers, split into ', h('strong', {}, `${CURRICULUM.length} lesson-sized topics`), ' with their prerequisites. Mark what you already know; topics whose prerequisites are all known turn orange. Ask for any topic and it becomes a lesson.'),
      tallyBar(all),
      h('small', { class: 'muted' }, tallyText(all)),
      legend()),
    h('h2', { class: 'group-title' }, 'Ready to learn next'),
    h('p', { class: 'muted group-blurb' }, 'Everything they need is known. Sorted by how much each one opens up.'),
    h('div', { class: 'ready-list' }, ready.map(({ t, opens }) =>
      h('a', { class: 'ready-item', href: href(`plan/${t.area}`, { n: t.id }) },
        h('span', { class: 'dot ready' }),
        h('span', { class: 'ready-text' }, h('span', { class: 'ready-name' }, t.name),
          h('small', { class: 'muted' }, `${area(t.area)?.name} · opens ${opens} topic${opens === 1 ? '' : 's'}`))))),
    h('h2', { class: 'group-title' }, 'Areas'),
    h('div', { class: 'cards area-cards' }, AREAS.map((a) => {
      const tl = tally(areaTopics(a.id).map((t) => t.id));
      return h('a', { class: 'card area-card', href: href(`plan/${a.id}`) },
        h('div', { class: 'card-top' }, h('h2', {}, a.name), h('span', { class: 'tag' }, `${tl.total}`)),
        h('p', {}, a.blurb),
        tallyBar(tl),
        h('small', { class: 'muted' }, tallyText(tl)));
    })),
    h('p', { class: 'note' }, 'Based on the ACM/IEEE CS2023 curriculum and typical Dutch, German and Nordic CS programmes. Your marks are saved in this browser. ',
      h('button', { class: 'btn ghost small', onclick: () => { if (confirmReset()) resetProgress(); } }, 'Reset marks'))));
}

let resetArmed = 0;
function confirmReset(): boolean {
  // a second click within 3 s confirms (avoids a blocking dialog)
  const now = Date.now();
  if (now - resetArmed < 3000) return true;
  resetArmed = now;
  return false;
}

function statusButtons(id: string): HTMLElement {
  const cur = statusOf(id);
  const b = (st: Status, label: string) => h('button', { class: `btn small seg-btn ${cur === st ? 'on ' + st : ''}`, onclick: () => setStatus(id, st) }, label);
  return h('div', { class: 'seg-group' }, b('known', '✓ I know this'), b('todo', 'To learn'), b('skip', 'Skip'));
}

function detail(id: string | null, areaId: string): HTMLElement {
  if (!id || !curriculumTopic(id)) {
    const tl = tally(areaTopics(areaId).map((t) => t.id));
    return h('div', { class: 'plan-detail' },
      h('h2', {}, area(areaId)?.name ?? ''),
      h('p', { class: 'muted' }, area(areaId)?.blurb ?? ''),
      tallyBar(tl), h('small', { class: 'muted' }, tallyText(tl)),
      h('p', {}, 'Click a topic to see what it covers and mark it. Hover to trace what it needs and what it unlocks.'),
      legend());
  }
  const t = curriculumTopic(id)!;
  const st = stateOf(id);
  const link = (x: string) => {
    const o = curriculumTopic(x)!;
    return h('a', { class: 'dep-link', href: href(`plan/${o.area}`, { n: x }) }, h('span', { class: `dot ${stateOf(x)}` }), o.name, o.area !== t.area ? h('small', { class: 'muted' }, ` · ${area(o.area)?.name}`) : null);
  };
  const covers = (t.covers ?? []).map((c) => {
    const l = topic(c);
    if (l) return h('a', { class: 'btn small', href: `#/learn/${c}` }, `Lesson: ${l.title}`);
    const cat = category(c);
    return cat ? h('a', { class: 'btn small', href: href(c) }, `Simulation: ${cat.name}`) : null;
  });
  const ask = `Write the Stutorials lesson on “${t.name}”`;
  const copyBtn = h('button', { class: 'btn small ghost', onclick: () => { void navigator.clipboard?.writeText(ask); copyBtn.textContent = 'Copied'; } }, 'Copy');
  const trail = topicTrail(id);
  return h('div', { class: 'plan-detail' },
    h('div', { class: 'crumbs' }, (trail ?? []).map((g) => g.name).join(' › ')),
    h('h2', {}, t.name),
    h('div', { class: 'row' }, h('span', { class: `state-badge ${st}` }, STATE_LABEL[st]), h('span', { class: 'tag' }, `Year ${t.year} · ${Number(t.year) > 3 ? 'MSc' : 'BSc'}`), h('span', { class: 'tag' }, `${t.sim} simulation fit`)),
    statusButtons(id),
    h('h3', {}, 'Concepts'),
    conceptChips(id, link),
    covers.length ? h('div', { class: 'row' }, ...covers) : null,
    h('h3', {}, `Needs (${t.deps.length})`),
    t.deps.length ? h('div', { class: 'dep-list' }, t.deps.map(link)) : h('p', { class: 'muted' }, 'Nothing: a starting point.'),
    h('h3', {}, `Unlocks (${dependents(id).length})`),
    dependents(id).length ? h('div', { class: 'dep-list' }, dependents(id).map((d) => link(d.id))) : h('p', { class: 'muted' }, 'Nothing yet: a leaf.'),
    t.covers?.length ? null : h('div', { class: 'ask' }, h('small', { class: 'muted' }, 'To get this as a lesson, ask:'), h('div', { class: 'row' }, h('code', {}, ask), copyBtn)));
}

/** Concept chips; clicking one lists the other topics that share it. */
function conceptChips(id: string, link: (x: string) => HTMLElement): HTMLElement {
  const t = curriculumTopic(id)!;
  const related = h('div', { class: 'concept-related', hidden: true });
  let open: string | null = null;
  const chips = t.concepts.map((c) => {
    const matches = topicsWithConcept(c, id);
    const chip = h('button', { class: `chip concept ${matches.length ? '' : 'alone'}`, title: matches.length ? `${matches.length} other topic${matches.length === 1 ? '' : 's'} relate to this` : 'No other topic mentions this yet',
      onclick: () => {
        open = open === c ? null : c;
        chips.forEach((x) => x.classList.toggle('on', x === chip && open !== null));
        related.hidden = !open;
        if (!open) return;
        related.replaceChildren(
          h('div', { class: 'row concept-head' }, h('strong', {}, c), h('a', { class: 'btn small ghost', href: href('concept', { c, from: id }) }, 'Open as a page')),
          matches.length
            ? h('div', { class: 'dep-list' }, matches.map((m) => link(m.topic.id)))
            : h('p', { class: 'muted' }, 'No other topic mentions this concept yet.'));
      } }, c, matches.length ? h('span', { class: 'chip-n' }, String(matches.length)) : null);
    return chip;
  });
  return h('div', {}, h('div', { class: 'chips' }, chips), related);
}

function wrap(name: string, max: number): string[] {
  const words = name.split(' ');
  const lines: string[] = [''];
  for (const w of words) {
    const cur = lines[lines.length - 1];
    if ((cur + ' ' + w).trim().length > max && cur) lines.push(w); else lines[lines.length - 1] = (cur + ' ' + w).trim();
  }
  if (lines.length > 2) { lines.length = 2; lines[1] = lines[1].replace(/.{0,2}$/, '…'); }
  return lines;
}

function graph(areaId: string, selected: string | null, select: (id: string) => void): SVGSVGElement {
  const L = layoutArea(areaId);
  const svg = s('svg', { class: 'plan-graph', width: L.width, height: L.height, viewBox: `0 0 ${L.width} ${L.height}`, role: 'img', 'aria-label': `${area(areaId)?.name} dependency graph` });
  const edgeLayer = s('g', { class: 'edges' });
  const nodeLayer = s('g', { class: 'nodes' });
  svg.append(edgeLayer, nodeLayer);
  const edgeEls: { e: (typeof L.edges)[number]; el: SVGPathElement }[] = [];
  for (const e of L.edges) {
    const a = L.nodes.get(e.from)!, b = L.nodes.get(e.to)!;
    const x1 = a.x + L.nodeW, y1 = a.y + L.nodeH / 2, x2 = b.x, y2 = b.y + L.nodeH / 2;
    const dx = Math.max(30, (x2 - x1) / 2);
    const known = statusOf(e.from) !== 'todo';
    const el = s('path', { d: `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`, class: `edge ${e.ghost ? 'ghost' : ''} ${known ? 'met' : ''}`, 'marker-end': 'url(#plan-arrow)' });
    edgeLayer.append(el);
    edgeEls.push({ e, el });
  }
  const defs = s('defs', {}, s('marker', { id: 'plan-arrow', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 6, markerHeight: 6, orient: 'auto-start-reverse' }, s('path', { d: 'M0,0 L10,5 L0,10 z', class: 'arrow' })));
  svg.prepend(defs);

  const nodeEls = new Map<string, SVGGElement>();
  for (const b of L.nodes.values()) {
    const t = curriculumTopic(b.id)!;
    const st = stateOf(b.id);
    const lines = wrap(t.name, 27);
    const g = s('g', { class: `node ${st} ${b.ghost ? 'ghost' : ''} ${b.id === selected ? 'selected' : ''} ${t.covers?.length ? 'has-lesson' : ''}`, transform: `translate(${b.x},${b.y})`, tabindex: 0 });
    g.append(s('rect', { class: 'box', width: L.nodeW, height: L.nodeH, rx: 8 }));
    g.append(s('rect', { class: 'stripe', width: 5, height: L.nodeH, rx: 2 }));
    const ty = lines.length === 1 ? 21 : 15;
    lines.forEach((ln, i) => g.append(s('text', { class: 'name', x: 14, y: ty + i * 15 }, ln)));
    const sub = b.ghost ? area(t.area)?.name ?? '' : `Y${t.year}${t.sim === 'strong' ? ' · ★ sim' : ''}`;
    g.append(s('text', { class: 'sub', x: 14, y: L.nodeH - 7 }, sub));
    if (t.covers?.length) g.append(s('circle', { class: 'lesson-dot', cx: L.nodeW - 12, cy: 12, r: 5 }));
    g.append(s('title', {}, `${t.name}\n${STATE_LABEL[st]}\n${t.concepts.join(', ')}`));
    g.addEventListener('click', () => select(b.id));
    g.addEventListener('keydown', (ev) => { if ((ev as KeyboardEvent).key === 'Enter') select(b.id); });
    nodeLayer.append(g);
    nodeEls.set(b.id, g);
  }

  // hover: highlight the prerequisite chain and everything it unlocks, within this graph
  const up = (id: string, acc: Set<string>) => { for (const d of curriculumTopic(id)?.deps ?? []) if (L.nodes.has(d) && !acc.has(d)) { acc.add(d); up(d, acc); } return acc; };
  const down = (id: string, acc: Set<string>) => { for (const d of dependents(id)) if (L.nodes.has(d.id) && !acc.has(d.id)) { acc.add(d.id); down(d.id, acc); } return acc; };
  const focus = (id: string | null) => {
    if (!id) { svg.classList.remove('focusing'); return; }
    const on = new Set([id, ...up(id, new Set()), ...down(id, new Set())]);
    svg.classList.add('focusing');
    nodeEls.forEach((el, k) => el.classList.toggle('lit', on.has(k)));
    edgeEls.forEach(({ e, el }) => el.classList.toggle('lit', on.has(e.from) && on.has(e.to)));
  };
  nodeEls.forEach((el, id) => { el.addEventListener('mouseenter', () => focus(id)); el.addEventListener('mouseleave', () => focus(null)); });
  return svg;
}

function areaPage(root: HTMLElement, areaId: string, route: Route): () => void {
  let selected = route.query.get('n');
  const tabs = h('div', { class: 'chips plan-tabs' });
  const stage = h('div', { class: 'plan-stage' });
  let fit = false;
  const fitBtn = h('button', { class: 'btn small', title: 'Shrink the whole graph to fit, or show it at full size', onclick: () => { fit = !fit; render(); } });
  const side = h('aside', { class: 'panel plan-side' });
  const expandBtn = h('button', { class: 'btn small', title: 'Open the graph in a full-window viewer', onclick: () => { const g = stage.querySelector('svg'); if (g) expand(g); } }, '⛶ Expand');
  const render = () => {
    tabs.replaceChildren(h('a', { class: 'chip', href: href('plan') }, '← All areas'), ...AREAS.map((a) => {
      const tl = tally(areaTopics(a.id).map((t) => t.id));
      return h('a', { class: `chip ${a.id === areaId ? 'on' : ''}`, href: href(`plan/${a.id}`) }, tl.skip === tl.total ? `${a.name} · skipped` : `${a.name} ${tl.known}/${tl.total - tl.skip}`);
    }));
    const keepX = stage.scrollLeft, keepY = stage.scrollTop;
    stage.replaceChildren(graph(areaId, selected, (id) => {
      const t = curriculumTopic(id)!;
      if (t.area !== areaId) { location.hash = href(`plan/${t.area}`, { n: id }); return; }
      selected = id;
      replaceQuery(`plan/${areaId}`, new URLSearchParams({ n: id }));
      render();
    }));
    stage.classList.toggle('fit', fit);
    fitBtn.textContent = fit ? '⤡ Full size' : '⤢ Fit to view';
    stage.scrollLeft = keepX; stage.scrollTop = keepY;
    side.replaceChildren(detail(selected, areaId));
  };
  root.append(h('div', { class: 'plan plan-area' },
    h('header', { class: 'plan-head' }, h('nav', { class: 'crumbs' }, h('a', { href: '#/' }, 'Index'), ' › ', h('a', { href: href('plan') }, 'Learning map')), h('div', { class: 'row plan-title' }, h('h1', {}, area(areaId)?.name ?? 'Not found'), h('div', { class: 'row' }, fitBtn, expandBtn)), tabs),
    h('div', { class: 'plan-body' }, stage, side)));
  render();
  if (selected) requestAnimationFrame(() => stage.querySelector('.node.selected')?.scrollIntoView({ block: 'center', inline: 'center' }));
  return onProgressChange(render);
}

export function mountPlan(root: HTMLElement, route: Route): () => void {
  const areaId = route.path[1];
  if (areaId && area(areaId)) return areaPage(root, areaId, route);
  overview(root);
  return onProgressChange(() => { root.replaceChildren(); overview(root); });
}
