import { h, whenVisible } from '../../ui/dom';
import { replaceQuery } from '../../router';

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
  open: (code: number) => string;
  label?: (code: number) => string;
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
    const codes = Array.from({ length: Math.max(0, Math.min(pageSize, list.count - first)) }, (_, i) => list.at(first + i));
    const pageInput = h('input', { type: 'number', min: '1', max: String(pages), value: String(page + 1), class: 'num-narrow' });
    pageInput.addEventListener('change', () => { page = Math.max(0, Math.min(pages - 1, Number(pageInput.value) - 1 || 0)); renderPage(); });
    const go = (p: number) => () => { page = (p + pages) % pages; renderPage(); window.scrollTo(0, 0); };
    pager.replaceChildren(
      h('button', { class: 'btn icon', title: 'Previous page', onclick: go(page - 1) }, '◀'),
      h('span', { class: 'muted' }, 'Page '), pageInput, h('span', { class: 'muted' }, ` of ${pages.toLocaleString()}`),
      h('button', { class: 'btn icon', title: 'Next page', onclick: go(page + 1) }, '▶'),
      h('button', { class: 'btn', title: 'Jump to a random page', onclick: () => go(Math.floor(Math.random() * pages))() }, '🎲 Random page'));
    status.textContent = `${list.count.toLocaleString()} ${filter === 'all' ? 'rules' : 'matching rules'}${filter === 'all' ? '' : ` of ${g.total.toLocaleString()}`}`;
    grid.replaceChildren(...codes.map((code) => {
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
    if (filter === 'all' || !g.scan || !g.classes) { list = { count: g.total, at: (i) => i }; renderPage(); return; }
    const idx = g.classes.findIndex((c) => c.key === filter);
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
    for (let i = 0; i < res.length; i++) if (res[i] === idx) hits.push(i);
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

