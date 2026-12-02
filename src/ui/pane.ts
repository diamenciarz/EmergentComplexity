import { h } from './dom';

/**
 * A titled canvas pane that keeps its canvas at device resolution and calls
 * `draw` whenever its size changes. Several panes can share a stage; the ⤢
 * button makes one fill the stage on its own (combine with focus mode and full
 * screen to see it at full resolution).
 */
export interface Pane {
  el: HTMLElement;
  canvas: HTMLCanvasElement;
  /** CSS pixel size. */
  w: number;
  h: number;
  dpr: number;
  ctx: CanvasRenderingContext2D;
  destroy(): void;
}

export function pane(title: string | Node, cls: string, draw: () => void, extra?: Node): Pane {
  const canvas = h('canvas', { class: 'pane-canvas' });
  const solo = h('button', { class: 'btn icon pane-solo', title: 'Show only this view (again to show all)' }, '⤢');
  const el = h('div', { class: `pane ${cls}` }, h('div', { class: 'pane-head' }, h('span', { class: 'pane-title' }, title), extra ?? null, solo), h('div', { class: 'pane-body' }, canvas));
  const p: Pane = {
    el, canvas, w: 1, h: 1, dpr: 1, ctx: canvas.getContext('2d')!,
    destroy: () => ro.disconnect(),
  };
  solo.addEventListener('click', () => {
    const parent = el.parentElement;
    if (!parent) return;
    const on = !el.classList.contains('solo');
    for (const c of parent.children) c.classList.toggle('hidden-pane', on && c !== el);
    parent.classList.toggle('has-solo', on);
    el.classList.toggle('solo', on);
    solo.textContent = on ? '⤡' : '⤢';
  });
  const ro = new ResizeObserver(() => {
    const body = canvas.parentElement!;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, body.clientWidth), hh = Math.max(1, body.clientHeight);
    p.w = w; p.h = hh; p.dpr = dpr;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(hh * dpr);
    canvas.style.width = `${w}px`; canvas.style.height = `${hh}px`;
    p.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  });
  ro.observe(el.querySelector('.pane-body')!);
  return p;
}

export function cssVar(name: string, fallback = '#888'): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

export function hslToRgb(hh: number, s: number, l: number): [number, number, number] {
  const k = (n: number) => (n + hh / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}
