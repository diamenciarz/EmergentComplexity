import { h, toast } from '../../ui/dom';
import { Player } from '../../ui/player';
import { attachFocus } from '../../ui/focus';
import { Guide, guideBox } from '../../learn/guide';
import { addBookmark, thumbnail } from '../../bookmarks/store';

/**
 * The common layout of the machine explorers: a settings panel on the left
 * (with the "What am I looking at?" guide on top), and a stage with title,
 * rule picture, actions, playback bar and the picture itself.
 */
export interface FrameOptions {
  category: string;
  crumbs: string[];
  guide: Guide;
  sections: HTMLElement[];
  galleryHref: string;
  player: Player;
  canvas: HTMLCanvasElement;
  /** Shown under the title (rule table, program listing…). */
  ruleBox: HTMLElement;
  /** Shown under the picture (plots, notes). */
  below?: HTMLElement;
  /** Current bookmark title and query. */
  bookmark: () => { title: string; query: string };
  /** Previous / next rule for [ and ]. */
  step?: (delta: number) => void;
}

export interface Frame {
  el: HTMLElement;
  title: HTMLElement;
  badge: HTMLAnchorElement;
  perf: HTMLElement;
  /** Size the canvas to the stage width (call after painting a new picture). */
  fit: () => void;
  destroy: () => void;
}

export function machineFrame(o: FrameOptions): Frame {
  const title = h('h2', {});
  const badge = h('a', { class: 'tag behaviour', href: '#/learn/classes' });
  const perf = h('div', { class: 'perf' });
  const wrap = h('div', { class: 'canvas-wrap ca-wrap mc-wrap' }, o.canvas);
  o.canvas.classList.add('ca-canvas');

  const fit = () => {
    const avail = wrap.clientWidth - 2;
    if (avail <= 0 || !o.canvas.width) return;
    const w = Math.min(avail, o.canvas.width);
    const s = w / o.canvas.width;
    o.canvas.style.width = `${w}px`;
    o.canvas.style.height = `${o.canvas.height * s}px`;
  };
  const ro = new ResizeObserver(fit);
  ro.observe(wrap);

  const save = () => {
    const b = o.bookmark();
    const name = prompt('Bookmark name', b.title);
    if (name === null) return;
    addBookmark({ category: o.category, title: name || b.title, query: b.query, thumb: thumbnail(o.canvas) });
    toast('Bookmarked');
  };

  const panel = h('aside', { class: 'panel' }, guideBox(o.guide), ...o.sections);
  const stage = h('section', { class: 'stage' },
    h('div', { class: 'stage-head' },
      h('div', {}, h('div', { class: 'crumbs' }, o.crumbs.join(' › ')), h('div', { class: 'title-row' }, title, badge), o.ruleBox, perf),
      h('div', { class: 'actions' },
        h('button', { class: 'btn primary', onclick: save }, '★ Bookmark'),
        h('button', { class: 'btn', onclick: () => { navigator.clipboard?.writeText(location.href); toast('Link copied'); } }, 'Copy link'),
        h('a', { class: 'btn', href: o.galleryHref }, 'Browse rules'))),
    o.player.el,
    wrap,
    o.below ?? null);
  const el = h('div', { class: 'explorer' }, panel, stage);
  const unfocus = attachFocus(el);

  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input,select,textarea')) return;
    if (e.key === ']' && o.step) o.step(1);
    else if (e.key === '[' && o.step) o.step(-1);
    else if (e.key === ' ') { e.preventDefault(); o.player.toggle(); }
  };
  window.addEventListener('keydown', onKey);

  return {
    el, title, badge, perf, fit,
    destroy: () => { unfocus(); o.player.destroy(); ro.disconnect(); window.removeEventListener('keydown', onKey); },
  };
}

/** A number input that accepts values up to 2^53 (rule numbers of big spaces). */
export function bigNumberInput(value: number, max: number, onChange: (v: number) => void): HTMLInputElement {
  const el = h('input', { type: 'number', value: String(value), min: '0', max: String(max), step: '1', class: 'num-wide' });
  el.addEventListener('change', () => {
    let v = Math.floor(Number(el.value));
    if (!Number.isFinite(v)) v = value;
    v = Math.max(0, Math.min(max, v));
    el.value = String(v);
    onChange(v);
  });
  return el;
}
