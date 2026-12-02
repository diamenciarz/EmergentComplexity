import { h } from '../ui/dom';
import { href } from '../router';
import { md } from './markup';
import { newExtremes, paintHistory, rgb, STATE_COLOURS, tapePalette } from '../categories/machines/history';
import { runTM, tmRuleCount, tmTable } from '../categories/turing/model';
import { tmRuleIcon } from '../categories/turing/view';
import { runMobile, MobileKind } from '../categories/mobile/model';
import { mobileRuleIcon } from '../categories/mobile/view';
import { runTag, TagSpec } from '../categories/tag/model';
import { paintTag } from '../categories/tag/view';
import { encodeProgram, formatInstr, Instr, runRegister } from '../categories/register/model';
import { paintRegister, programBox } from '../categories/register/view';

/** Explanations and widgets for the Learn pages on machines and tag systems. */

function figure(canvas: HTMLCanvasElement, link: string, label: string, caption?: string): HTMLElement {
  canvas.className = 'fig-canvas mc-fig';
  return h('figure', { class: 'fig' }, canvas, h('figcaption', {}, h('a', { href: link }, label), caption ? h('span', {}, ' · ', ...md(caption)) : ''));
}

export function tmFigure(s: number, k: number, n: number, steps: number, caption?: string, compressed = false): HTMLElement {
  const c = h('canvas', {});
  const hst = runTM({ s, k, n }, steps);
  const times = compressed ? newExtremes(hst) : undefined;
  paintHistory(c, hst, { palette: tapePalette(k), maxScale: 4, times });
  const q: Record<string, string | number> = { s, k, n, t: steps };
  if (compressed) q.view = 'compressed';
  return figure(c, href('turing', q), `${s},${k} machine ${n}`, caption);
}

export function mobileFigure(kind: MobileKind, n: number, steps: number, caption?: string, compressed = false): HTMLElement {
  const c = h('canvas', {});
  const hst = runMobile({ kind, n }, steps);
  paintHistory(c, hst, { palette: tapePalette(2), maxScale: 4, times: compressed ? newExtremes(hst) : undefined });
  const q: Record<string, string | number> = { kind, n, t: steps };
  if (compressed) q.view = 'compressed';
  return figure(c, href('mobile', q), `${kind === 'extended' ? 'Extended rule' : 'Rule'} ${n}`, caption);
}

export function tagFigure(spec: TagSpec, init: string, steps: number, caption?: string): HTMLElement {
  const c = h('canvas', {});
  paintTag(c, runTag(spec, init, steps), 'left', steps, { maxScale: 4 });
  const q: Record<string, string | number> = { kind: spec.kind, b: spec.blocks.join(','), w: init, t: steps };
  if (spec.kind !== 'cyclic') q.v = spec.v;
  return figure(c, href('tag', q), spec.blocks.map((b) => b || '·').join(' / '), caption);
}

export function registerFigure(prog: Instr[], steps: number, caption?: string): HTMLElement {
  const c = h('canvas', {});
  paintRegister(c, runRegister(prog, steps), steps, { maxScale: 4 });
  return figure(c, href('register', { L: prog.length, n: encodeProgram(prog), t: steps }), `Program ${encodeProgram(prog)}`, caption);
}

/** Type a rule number and see it decoded digit by digit into the rule's cases. */
export function tmDecoder(start = 2506): HTMLElement {
  let s = 2, k = 2, n = start;
  const out = h('div', {});
  const input = h('input', { type: 'number', value: String(n), min: '0', class: 'num-wide' });
  const size = h('select', {}, h('option', { value: '2,2' }, '2 states, 2 colours'), h('option', { value: '2,3' }, '2 states, 3 colours'), h('option', { value: '3,2' }, '3 states, 2 colours'));
  const render = () => {
    const max = tmRuleCount(s, k) - 1;
    n = Math.max(0, Math.min(max, Math.floor(Number(input.value)) || 0));
    input.value = String(n);
    const base = 2 * s * k;
    const cases = tmTable({ s, k, n });
    const digits: number[] = [];
    let x = n;
    for (let i = 0; i < s * k; i++) { digits.unshift(x % base); x = Math.floor(x / base); }
    const pal = tapePalette(k);
    const sw = (c: number) => h('i', { class: 'tm-swatch', style: { background: rgb(pal[c]) } });
    const st = (q: number) => h('i', { class: 'tm-swatch round', style: { background: rgb(STATE_COLOURS[q]) } });
    out.replaceChildren(
      h('p', {}, `${n} in base ${base} is `, h('code', {}, digits.join(' · ')), `: one digit per case, ${s * k} cases.`),
      h('table', { class: 'tm-decode' },
        h('tr', {}, h('th', {}, 'Case'), h('th', {}, 'Digit d'), h('th', {}, 'New state ⌊d / 2k⌋ + 1'), h('th', {}, 'Write ⌊d / 2⌋ mod k'), h('th', {}, 'Move (d odd → right)')),
        cases.map((c, i) => h('tr', {},
          h('td', {}, st(c.state), ` state ${c.state} reads `, sw(c.read), ` ${c.read}`),
          h('td', {}, h('code', {}, String(digits[i]))),
          h('td', {}, st(c.next), ` ${c.next}`),
          h('td', {}, sw(c.write), ` ${c.write}`),
          h('td', {}, c.move < 0 ? '← left' : 'right →')))),
      tmRuleIcon(s, k, n),
      h('div', { class: 'fig-row' }, tmFigure(s, k, n, 120, 'from a blank tape')));
  };
  input.addEventListener('change', render);
  size.addEventListener('change', () => { [s, k] = size.value.split(',').map(Number); input.value = String(s === 2 && k === 3 ? 596440 : s === 3 ? 2139050 : 2506); render(); });
  render();
  return h('div', { class: 'widget' }, h('div', { class: 'row' }, h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Size'), size), h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Rule number'), input)), out);
}

/** The first steps of a tag system written out, element by element. */
export function tagSteps(spec: TagSpec, init: string, steps = 8): HTMLElement {
  const run = runTag(spec, init, steps);
  const v = spec.kind === 'cyclic' ? 1 : spec.v;
  const rows = [];
  for (let t = 0; t <= run.steps; t++) {
    const word = Array.from(run.seq.subarray(run.front[t], run.end[t])).join('');
    const appended = t < run.steps ? Array.from(run.seq.subarray(run.end[t], run.end[t + 1])).join('') : '';
    rows.push(h('tr', {},
      h('td', { class: 'muted' }, String(t)),
      h('td', {}, h('code', {}, h('span', { class: 'tg-removed' }, word.slice(0, v)), word.slice(v))),
      h('td', {}, t < run.steps ? (appended ? h('code', {}, `+ ${appended}`) : h('span', { class: 'muted' }, 'nothing added')) : '')));
  }
  return h('div', { class: 'widget' }, h('table', { class: 'tm-decode tg-steps' },
    h('tr', {}, h('th', {}, 'Step'), h('th', {}, `Sequence (the first ${v === 1 ? 'element is' : `${v} are`} removed next)`), h('th', {}, 'Appended')), rows));
}

/** A register machine traced instruction by instruction. */
export function registerTrace(prog: Instr[], steps = 12, init: [number, number] = [0, 0]): HTMLElement {
  const run = runRegister(prog, steps, init);
  const rows = [];
  for (let t = 0; t < steps; t++) {
    const ins = prog[run.pc[t]];
    rows.push(h('tr', {}, h('td', { class: 'muted' }, String(t)), h('td', {}, `${run.pc[t] + 1}. `, h('code', {}, formatInstr(ins))),
      h('td', {}, String(run.regs[t * 2])), h('td', {}, String(run.regs[t * 2 + 1]))));
  }
  return h('div', { class: 'widget' }, programBox(prog),
    h('table', { class: 'tm-decode' }, h('tr', {}, h('th', {}, 'Step'), h('th', {}, 'Instruction run'), h('th', {}, 'Register 1 before'), h('th', {}, 'Register 2 before')), rows));
}

export function mobileIconDemo(kind: MobileKind, n: number): HTMLElement {
  return h('div', { class: 'widget' }, mobileRuleIcon(kind, n));
}

