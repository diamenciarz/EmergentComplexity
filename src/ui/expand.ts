import { h } from './dom';
import { setScreenFullscreen } from './focus';

/**
 * "Expand" for any visualization: hover a picture (canvas or SVG) anywhere in
 * the app and a ⤢ button appears in its corner; it opens the picture in a
 * window-filling viewer. Pages get this for free: nothing needs registering.
 *
 * - Live canvases (demos that redraw to their own size) and SVGs are moved into
 *   the viewer as they are, so they keep running and stay sharp.
 * - Pixel pictures (a cellular automaton, a grid) are shown with crisp pixels.
 * - A canvas drawn once at a small fixed size can register a renderer with
 *   `setExpander(canvas, (w, h) => element)`; the viewer then draws a fresh
 *   copy at the full window resolution instead of enlarging the small one.
 *
 * Opt out with the `data-no-expand` attribute (explorer stages already have
 * their own focus mode and are skipped automatically).
 */

export type Expander = (width: number, height: number) => HTMLElement | SVGElement;
const expanders = new WeakMap<Element, Expander>();

/** Registers a full-resolution renderer for a visualization. Width and height are CSS pixels. */
export function setExpander(el: Element, render: Expander): void {
  expanders.set(el, render);
  el.setAttribute('data-expandable', '');
}

const MIN_W = 60, MIN_H = 40;

/** Largest w×h with the given aspect ratio that fits in the box. */
export function fitSize(aspect: number, boxW: number, boxH: number): [number, number] {
  if (!(aspect > 0) || !Number.isFinite(aspect)) return [boxW, boxH];
  return boxW / boxH > aspect ? [Math.round(boxH * aspect), Math.round(boxH)] : [Math.round(boxW), Math.round(boxW / aspect)];
}

function eligible(el: Element): boolean {
  if (el.closest('[data-no-expand], .explorer .stage, .xp-viewer, .nav')) return false;
  if (!el.closest('.main')) return false;
  const r = el.getBoundingClientRect();
  return r.width >= MIN_W && r.height >= MIN_H;
}

/** The visualization under an event target, if any. */
function findTarget(t: EventTarget | null): Element | null {
  if (!(t instanceof Element)) return null;
  const marked = t.closest('[data-expandable]');
  if (marked) return marked;
  // the outermost svg (an svg can nest svgs), or a canvas
  let svg: Element | null = t.closest('svg');
  while (svg?.parentElement?.closest('svg')) svg = svg.parentElement.closest('svg');
  return svg ?? (t instanceof HTMLCanvasElement ? t : null);
}

let current: Element | null = null;
let hideTimer = 0;
let open: (() => void) | null = null;

let button!: HTMLButtonElement; // created by installExpand (needs a DOM)

/**
 * The part of an element that can be seen: its box clipped by every scrolling
 * ancestor and the window. A picture wider than its scroll box (a big graph)
 * gets the button in the corner of what is on screen, not off to the side.
 */
export function visibleRect(el: Element): { left: number; top: number; right: number; bottom: number } {
  const r = el.getBoundingClientRect();
  let { left, top, right, bottom } = r;
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const cs = getComputedStyle(p);
    if (!/(auto|scroll|hidden|clip)/.test(cs.overflowX + cs.overflowY)) continue;
    const pr = p.getBoundingClientRect();
    left = Math.max(left, pr.left); top = Math.max(top, pr.top);
    right = Math.min(right, pr.left + p.clientWidth); bottom = Math.min(bottom, pr.top + p.clientHeight);
  }
  right = Math.min(right, document.documentElement.clientWidth);
  top = Math.max(top, 0);
  return { left, top, right: Math.max(left, right), bottom: Math.max(top, bottom) };
}

function place(el: Element): void {
  const r = visibleRect(el);
  button.style.left = `${Math.round(Math.max(r.left + 4, r.right - 34))}px`;
  button.style.top = `${Math.round(r.top + 6)}px`;
}

function show(el: Element): void {
  window.clearTimeout(hideTimer);
  current = el;
  place(el);
  if (!button.isConnected) document.body.append(button);
  button.classList.add('show');
}

function hideSoon(): void {
  window.clearTimeout(hideTimer);
  hideTimer = window.setTimeout(() => { button.classList.remove('show'); current = null; }, 350);
}

/** Opens `el` in the full-window viewer. */
export function expand(el: Element): void {
  open?.();
  button?.classList.remove('show');
  const rect = el.getBoundingClientRect();
  const aspect = rect.width / Math.max(1, rect.height);
  const isCanvas = el instanceof HTMLCanvasElement;
  const pixelated = isCanvas && (getComputedStyle(el).imageRendering === 'pixelated' || el.width < rect.width * 0.75);

  const body = h('div', { class: 'xp-body' });
  let screenFull = false;
  const fullBtn = h('button', { class: 'btn', title: 'Use the whole screen', onclick: () => { screenFull = !screenFull; void setScreenFullscreen(screenFull); fullBtn.textContent = screenFull ? '⛶ Leave full screen' : '⛶ Full screen'; } }, '⛶ Full screen');
  const caption = captionFor(el);
  const viewer = h('div', { class: 'xp-viewer', role: 'dialog', 'aria-modal': 'true' },
    h('div', { class: 'xp-bar' }, h('span', { class: 'xp-caption' }, caption), h('span', { class: 'focus-spacer' }), fullBtn,
      h('button', { class: 'btn', title: 'Close (Esc)', onclick: () => close() }, '✕ Close')),
    body);
  document.body.append(viewer);
  document.body.classList.add('xp-open');

  const boxW = () => body.clientWidth - 16, boxH = () => body.clientHeight - 16;
  const render = expanders.get(el);
  let restore: () => void;
  if (render) {
    // A fresh drawing at the viewer's size.
    let shown: Element | null = null;
    const draw = () => {
      const [w, hh] = fitSize(aspect, boxW(), boxH());
      const fresh = render(w, hh);
      if (fresh instanceof HTMLElement) { fresh.style.width ||= `${w}px`; fresh.style.height ||= `${hh}px`; }
      shown ? shown.replaceWith(fresh) : body.append(fresh);
      shown = fresh;
    };
    draw();
    let t = 0;
    const onResize = () => { window.clearTimeout(t); t = window.setTimeout(draw, 120); };
    window.addEventListener('resize', onResize);
    restore = () => window.removeEventListener('resize', onResize);
  } else {
    // Move the element itself, leaving a same-sized placeholder.
    const holder = document.createElement(el instanceof SVGElement ? 'span' : 'span');
    holder.className = 'xp-placeholder';
    holder.style.width = `${rect.width}px`;
    holder.style.height = `${rect.height}px`;
    const style = (el as HTMLElement).getAttribute('style');
    el.replaceWith(holder);
    body.append(el);
    el.classList.add('xp-item');
    if (pixelated) el.classList.add('xp-pixelated');
    const size = () => {
      const [w, hh] = fitSize(aspect, boxW(), boxH());
      const s = (el as HTMLElement).style;
      s.width = `${w}px`; s.height = `${hh}px`; s.maxWidth = 'none'; s.maxHeight = 'none';
      window.dispatchEvent(new Event('xp-resize'));
    };
    size();
    window.addEventListener('resize', size);
    restore = () => {
      window.removeEventListener('resize', size);
      el.classList.remove('xp-item', 'xp-pixelated');
      if (style === null) el.removeAttribute('style'); else el.setAttribute('style', style);
      holder.replaceWith(el);
    };
  }

  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  window.addEventListener('keydown', onKey, true);
  viewer.addEventListener('click', (e) => { if (e.target === body) close(); });
  const close = () => {
    window.removeEventListener('keydown', onKey, true);
    if (screenFull) void setScreenFullscreen(false);
    restore();
    viewer.remove();
    document.body.classList.remove('xp-open');
    open = null;
  };
  open = close;
}

/** A short label: the nearest figure caption, widget title or heading. */
function captionFor(el: Element): string {
  const box = el.closest('figure, .widget, .tile, .fig, .class-col, .step-col, .arity-rung, .card');
  const t = box?.querySelector('figcaption, .widget-title, .tile-label, h4, h3, .arity-cap');
  return (t?.textContent ?? '').trim().slice(0, 140);
}

/** Installs the hover button once for the whole app. */
export function installExpand(): void {
  button = h('button', { class: 'xp-btn', title: 'Expand (view full screen)', 'aria-label': 'Expand' }, '⤢');
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    if (e.target === button) { window.clearTimeout(hideTimer); return; }
    const el = findTarget(e.target);
    if (el && eligible(el)) show(el);
    else if (current && !(e.target instanceof Node && current.contains(e.target))) hideSoon();
  });
  document.addEventListener('scroll', () => { if (current) place(current); }, true);
  button.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (current) expand(current);
  });
  // Touch and keyboard: double-click a picture to expand it (skipping ones with their own double-click).
  document.addEventListener('dblclick', (e) => {
    const el = findTarget(e.target);
    if (el && eligible(el) && !el.closest('a, button, [data-dblclick]')) expand(el);
  });
  window.addEventListener('hashchange', () => { open?.(); button.classList.remove('show'); current = null; });
}
