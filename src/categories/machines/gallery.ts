import { h, whenVisible } from '../../ui/dom';
import { replaceQuery } from '../../router';
import { interestingOnly } from '../../lib/interesting';
import { interestingToggle } from '../../ui/interesting';

/**
 * A gallery for a numbered rule space of any size: one page of thumbnails at a
 * time, page controls, a jump box, and optional filtering by an automatic
 * behaviour guess. Filtering needs the whole space scanned once; the result is
 * kept for the session.
 */
export interface BehaviourClass { key: string; label: string }

export interface SpaceGallery {
  /** Route of the gallery, e.g. "turing/gallery". */
  path: string;
  /** Extra query parameters that define the space (kept in links and the URL). */
  base: Record<string, string>;
  title: string;
  total: number;
  /** Controls that pick the space (they usually navigate to a new URL). */
  toolbar?: HTMLElement[];
  /** Text above the grid. */
  intro?: HTMLElement;
  pageSize?: number;
  paint: (canvas: HTMLCanvasElement, code: number) => void;
  /** Behaviour of one rule (used for the dot on each tile). */
  classify?: (code: number) => string;
  classes?: BehaviourClass[];
  /** Whole-space scan for filtering: fills out[i] with the class index of rule i. Omit when the space is too big. */
  scan?: (out: Uint8Array, progress: (done: number) => void, isCancelled: () => boolean) => Promise<void>;
  /** Cache key for scan results. */
  scanKey?: string;
  /** Run the whole-space scan only when a behaviour is picked; "Interesting only" alone hides page by page. For big, slow spaces. */
  scanOnDemand?: boolean;
  open: (code: number) => string;
  label?: (code: number) => string;
  /** Class keys hidden by the "Interesting only" filter (needs `classify`). */
  boring?: string[];
  /** Thumbnail aspect (width / height). */
  aspect?: number;
}

const scans = new Map<string, Uint8Array>();

export function mountSpaceGallery(root: HTMLElement, g: SpaceGallery, q: URLSearchParams): () => void {
  const pageSize = g.pageSize ?? 120;
  let filter = q.get('filter') ?? 'all';
  let page = Math.max(0, Math.floor(Number(q.get('page')) || 0));
  const grid = h('div', { class: 'gallery mc-gallery' });
  const status = h('span', { class: 'muted' });
  const pager = h('div', { class: 'row' });
  let cleanups: (() => void)[] = [];
  let alive = true;
  let list: { count: number; at: (i: number) => number } = { count: g.total, at: (i) => i };
  /** Boring rules left out of `list` by a whole-space scan (−1 when hiding happens page by page instead). */
  let hiddenTotal = 0;
  const hiding = () => !!(g.boring?.length && g.classify && interestingOnly() && !g.boring.includes(filter));

  const syncUrl = () => {
    const qs = new URLSearchParams(g.base);
    if (filter !== 'all') qs.set('filter', filter);
    if (page) qs.set('page', String(page));
    replaceQuery(g.path, qs);
  };

  const renderPage = () => {
    cleanups.forEach((c) => c());
    cleanups = [];
    const pages = Math.max(1, Math.ceil(list.count / pageSize));
    page = Math.min(page, pages - 1);
    syncUrl();
    const first = page * pageSize;
    let codes = Array.from({ length: Math.max(0, Math.min(pageSize, list.count - first)) }, (_, i) => list.at(first + i));
    let hiddenHere = 0;
    let nextPage = page + 1;
    if (hiding() && hiddenTotal < 0) {
      // No whole-space scan: starting at this page, classify rules one by one and
      // keep the interesting ones until the page is full (or 50 pages' worth were checked).
      const kept: number[] = [];
      let c = first;
      const limit = Math.min(list.count, first + 50 * pageSize);
      for (; c < limit && kept.length < pageSize; c++) {
        const code = list.at(c);
        if (g.boring!.includes(g.classify!(code))) hiddenHere++; else kept.push(code);
      }
      codes = kept;
      nextPage = Math.max(page + 1, Math.ceil(c / pageSize));
    }
    const pageInput = h('input', { type: 'number', min: '1', max: String(pages), value: String(page + 1), class: 'num-narrow' });
    pageInput.addEventListener('change', () => { page = Math.max(0, Math.min(pages - 1, Number(pageInput.value) - 1 || 0)); renderPage(); });
    const go = (p: number) => () => { page = (p + pages) % pages; renderPage(); window.scrollTo(0, 0); };
    pager.replaceChildren(
      h('button', { class: 'btn icon', title: 'Previous page', onclick: go(page - 1) }, '◀'),
      h('span', { class: 'muted' }, 'Page '), pageInput, h('span', { class: 'muted' }, ` of ${pages.toLocaleString()}`),
      h('button', { class: 'btn icon', title: 'Next page', onclick: go(nextPage) }, '▶'),
      h('button', { class: 'btn', title: 'Jump to a random page', onclick: () => go(Math.floor(Math.random() * pages))() }, '🎲 Random page'));
    const narrowed = filter !== 'all' || hiddenTotal > 0;
    status.textContent = `${list.count.toLocaleString()} ${narrowed ? 'matching rules' : 'rules'}${narrowed ? ` of ${g.total.toLocaleString()}` : ''}`
      + (hiddenTotal > 0 ? ` · ${hiddenTotal.toLocaleString()} boring hidden` : '')
      + (hiddenTotal < 0 ? ` · skipped ${hiddenHere.toLocaleString()} boring from here` : '');
    if (!codes.length && hiddenTotal < 0) grid.replaceChildren(h('p', { class: 'muted' }, `The next ${hiddenHere.toLocaleString()} rules are all boring. Try ▶ or a random page, or untick “Interesting only”.`));
    if (codes.length || hiddenTotal >= 0) grid.replaceChildren(...codes.map((code) => {
      const c = h('canvas', { class: 'thumb mc-thumb', style: g.aspect ? { aspectRatio: String(g.aspect) } : {} });
      const label = h('span', { class: 'tile-label' }, g.label ? g.label(code) : String(code));
      const card = h('a', { class: 'tile', href: g.open(code), title: `Open ${code}` }, c, label);
      cleanups.push(whenVisible(card, () => {
        g.paint(c, code);
        if (g.classify && g.classes) {
          const k = g.classify(code);
          const cls = g.classes.find((x) => x.key === k);
          label.prepend(h('i', { class: `dot mc-${k}`, title: cls?.label ?? k }));
        }
      }));
      return card;
    }));
  };

  const applyFilter = async () => {
    const hide = hiding();
    const pageByPage = hide && (!g.scan || (g.scanOnDemand && filter === 'all'));
    hiddenTotal = pageByPage ? -1 : 0;
    if ((filter === 'all' && (!hide || pageByPage)) || !g.scan || !g.classes) { list = { count: g.total, at: (i) => i }; renderPage(); return; }
    const idx = g.classes.findIndex((c) => c.key === filter);
    const boringIdx = new Set((hide ? g.boring! : []).map((k) => g.classes!.findIndex((c) => c.key === k)));
    const key = g.scanKey ?? g.path + JSON.stringify(g.base);
    let res = scans.get(key);
    if (!res) {
      grid.replaceChildren(h('p', { class: 'muted' }, 'Running every rule once to sort them by behaviour…'));
      const out = new Uint8Array(g.total);
      const t0 = performance.now();
      await g.scan(out, (done) => { status.textContent = `Scanning… ${Math.floor((100 * done) / g.total)}%`; }, () => !alive);
      if (!alive) return;
      res = out;
      scans.set(key, res);
      console.info(`Scanned ${g.total} rules in ${(performance.now() - t0).toFixed(0)} ms`);
    }
    const hits: number[] = [];
    let hidden = 0;
    for (let i = 0; i < res.length; i++) {
      if (filter !== 'all' && res[i] !== idx) continue;
      if (boringIdx.has(res[i])) { hidden++; continue; }
      hits.push(i);
    }
    hiddenTotal = hidden;
    list = { count: hits.length, at: (i) => hits[i] };
    renderPage();
  };

  const jump = h('input', { type: 'number', min: '0', max: String(g.total - 1), placeholder: 'Open number…', class: 'num-wide' });
  jump.addEventListener('change', () => { location.hash = g.open(Math.max(0, Math.min(g.total - 1, Math.floor(Number(jump.value)) || 0))); });

  const filterSel = g.scan && g.classes
    ? (() => {
      const s = h('select', {}, h('option', { value: 'all' }, 'All rules'), g.classes.map((c) => h('option', { value: c.key }, `Behaviour: ${c.label}`)));
      s.value = filter;
      s.addEventListener('change', () => { filter = s.value; page = 0; void applyFilter(); });
      return h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Show'), s);
    })()
    : null;

  root.append(h('div', { class: 'gallery-page' },
    h('div', { class: 'toolbar' },
      h('h2', {}, g.title),
      ...(g.toolbar ?? []),
      filterSel,
      g.boring?.length && g.classify ? interestingToggle(() => { page = 0; void applyFilter(); }) : null,
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Open'), jump),
      status),
    g.intro ?? null,
    g.classes ? h('p', { class: 'muted legend-line' }, ...g.classes.flatMap((c) => [h('i', { class: `dot mc-${c.key}` }), ` ${c.label} `]), ' (an automatic guess from one run).') : null,
    pager,
    grid));
  void applyFilter();
  return () => { alive = false; cleanups.forEach((c) => c()); };
}

/** Runs `fn(i)` for i in [0, n) in slices, yielding to the browser between slices. */
export async function chunked(n: number, fn: (i: number) => void, progress: (done: number) => void, isCancelled: () => boolean, sliceMs = 24): Promise<void> {
  let i = 0;
  while (i < n) {
    const t0 = performance.now();
    while (i < n && performance.now() - t0 < sliceMs) {
      const end = Math.min(n, i + 256);
      for (; i < end; i++) fn(i);
    }
    progress(i);
    if (isCancelled()) return;
    await new Promise((r) => setTimeout(r, 0));
  }
}

