import { field, h, numberInput, select } from '../../ui/dom';
import { Player } from '../../ui/player';
import { href, replaceQuery } from '../../router';
import { termLink } from '../../learn/markup';
import { Guide } from '../../learn/guide';
import { reroll } from '../../lib/interesting';
import { rerollToast } from '../../ui/interesting';
import { plot } from '../conv/plot';
import { paintRows, RGB } from '../machines/history';
import { bigNumberInput, machineFrame } from '../machines/frame';
import { chunked, mountSpaceGallery } from '../machines/gallery';
import { classifyRegister, decodeProgram, encodeProgram, formatInstr, Instr, programCount, REGISTER_LABEL, RegisterBehaviour, RegisterRun, registerSummary, runRegister } from './model';

interface RegParams { L: number; n: number; r1: number; r2: number; steps: number }

export const REGISTER_NOTABLE: { L: number; n: number; note: string; steps?: number }[] = [];

const GUIDE: Guide = {
  intro: 'A [[register-machine]] has a short program and two [[register|registers]] holding whole numbers. Each row of the picture is one step: on the left, the program’s instructions with the one being run highlighted; on the right, each register drawn as a bar as long as its value (dark for register 1, orange for register 2). The program is listed under the title; change any instruction in the panel.',
  tries: [
    { label: 'A one-line adder: move register 1 into register 2', href: '#/register?L=2&n=' + encodeProgram([{ op: 'D', r: 1, j: 2 }, { op: 'I', r: 2 }]) + '&r1=12&t=60' },
    { label: 'Programs with 4 instructions, uneven growth only', href: '#/register/gallery?L=4&filter=irregular' },
    { label: 'Programs with 5 instructions, uneven growth only', href: '#/register/gallery?L=5&filter=irregular' },
  ],
  learn: [{ label: 'Register machines', topic: 'register' }],
};

function readParams(q: URLSearchParams): RegParams {
  const num = (key: string, d: number) => (q.has(key) && Number.isFinite(Number(q.get(key))) ? Number(q.get(key)) : d);
  const L = Math.max(1, Math.min(8, Math.floor(num('L', REGISTER_NOTABLE[0]?.L ?? 4))));
  return {
    L,
    n: Math.max(0, Math.min(programCount(L) - 1, Math.floor(num('n', REGISTER_NOTABLE[0]?.n ?? 614)))),
    r1: Math.max(0, Math.min(1000, num('r1', 0))),
    r2: Math.max(0, Math.min(1000, num('r2', 0))),
    steps: Math.max(1, Math.min(20000, num('t', 400))),
  };
}

function toQuery(p: RegParams): URLSearchParams {
  const q = new URLSearchParams({ L: String(p.L), n: String(p.n), t: String(p.steps) });
  if (p.r1) q.set('r1', String(p.r1));
  if (p.r2) q.set('r2', String(p.r2));
  return q;
}

const PAL: RGB[] = [[247, 244, 236], [29, 35, 51], [224, 128, 58], [210, 205, 195], [226, 64, 52]];
// 0 background, 1 register 1, 2 register 2, 3 idle instruction, 4 active instruction

export function paintRegister(canvas: HTMLCanvasElement, run: RegisterRun, upTo = run.steps, o: { maxScale?: number; maxPixels?: number } = {}): void {
  const L = run.program.length;
  let m1 = 1, m2 = 1;
  for (let t = 0; t <= run.steps; t++) { m1 = Math.max(m1, run.regs[t * 2]); m2 = Math.max(m2, run.regs[t * 2 + 1]); }
  m1 = Math.min(m1, 2000); m2 = Math.min(m2, 2000);
  const x1 = L + 1, x2 = x1 + m1 + 1;
  const W = x2 + m2;
  paintRows(canvas, W, run.steps + 1, (y, row) => {
    if (y > upTo) return;
    for (let i = 0; i < L; i++) row[i] = i === run.pc[y] ? 4 : 3;
    const a = Math.min(m1, run.regs[y * 2]), b = Math.min(m2, run.regs[y * 2 + 1]);
    for (let i = 0; i < m1; i++) row[x1 + i] = i < a ? 1 : 0;
    for (let i = 0; i < m2; i++) row[x2 + i] = i < b ? 2 : 0;
  }, PAL, o);
}

export function programBox(prog: Instr[], pc?: number): HTMLElement {
  return h('ol', { class: 'rg-prog' }, prog.map((ins, i) => h('li', { class: i === pc ? 'on' : '' }, h('code', {}, formatInstr(ins)),
    h('span', { class: 'muted' }, ins.op === 'I' ? ` add 1 to register ${ins.r}` : ` if register ${ins.r} > 0, take 1 and go to ${ins.j}`))));
}

export function mountRegisterExplorer(root: HTMLElement, q: URLSearchParams): () => void {
  const p = readParams(q);
  const canvas = h('canvas', {});
  let run: RegisterRun;
  const player = new Player((t) => { if (run) paintRegister(canvas, run, t); }, 'step');
  const ruleBox = h('div', {});
  const plotBox = h('div', { class: 'tg-plot' });
  const editor = h('div', { class: 'rg-editor' });
  const codeInput = bigNumberInput(p.n, programCount(p.L) - 1, (v) => { p.n = v; go(); });

  const go = (animate = false) => {
    const prog = decodeProgram(p.n, p.L);
    const t0 = performance.now();
    run = runRegister(prog, p.steps, [p.r1, p.r2]);
    const ms = performance.now() - t0;
    const b = classifyRegister(run);
    frame.title.textContent = `Register machine ${p.n} (${p.L} instruction${p.L > 1 ? 's' : ''})`;
    frame.badge.textContent = REGISTER_LABEL[b];
    frame.badge.className = `tag behaviour mc-${b}`;
    frame.badge.href = '#/learn/register';
    const end = p.steps;
    frame.perf.textContent = `after ${end} steps: register 1 = ${run.regs[end * 2]}, register 2 = ${run.regs[end * 2 + 1]}${run.repeatAt !== undefined ? ` · state repeats from step ${run.repeatAt - (run.period ?? 0)}, period ${run.period}` : ''} · CPU ${ms.toFixed(1)} ms`;
    ruleBox.replaceChildren(programBox(prog));
    codeInput.value = String(p.n);
    codeInput.max = String(programCount(p.L) - 1);
    renderEditor(prog);
    const r1 = Array.from({ length: end + 1 }, (_, t) => run.regs[t * 2]), r2 = Array.from({ length: end + 1 }, (_, t) => run.regs[t * 2 + 1]);
    const top = Math.max(2, ...r1, ...r2);
    const svg1 = plot((x) => r1[Math.min(end, Math.max(0, Math.round(x)))], { x0: 0, x1: Math.max(1, end), y0: 0, y1: top, xLabel: 'step', yLabel: 'register 1', width: 560, height: 130, colour: 'rgb(29,35,51)' });
    const svg2 = plot((x) => r2[Math.min(end, Math.max(0, Math.round(x)))], { x0: 0, x1: Math.max(1, end), y0: 0, y1: top, xLabel: 'step', yLabel: 'register 2', width: 560, height: 130, colour: 'rgb(224,128,58)' });
    plotBox.replaceChildren(h('div', { class: 'tryit-title' }, 'Register values over time'), svg1, svg2);
    replaceQuery('register', toQuery(p));
    player.setTotal(end, animate ? 0 : end);
    frame.fit();
    if (animate) player.play(true);
  };

  const renderEditor = (prog: Instr[]) => {
    const opts: [string, string][] = [['I1', 'I 1'], ['I2', 'I 2']];
    for (const r of [1, 2]) for (let j = 1; j <= p.L; j++) opts.push([`D${r},${j}`, `D ${r} → ${j}`]);
    editor.replaceChildren(...prog.map((ins, i) => h('div', { class: 'row' }, h('span', { class: 'rg-num' }, `${i + 1}.`),
      select(ins.op === 'I' ? `I${ins.r}` : `D${ins.r},${ins.j}`, opts, (v) => {
        const next = [...prog];
        next[i] = v[0] === 'I' ? { op: 'I', r: Number(v[1]) } : { op: 'D', r: Number(v[1]), j: Number(v.slice(3)) };
        p.n = encodeProgram(next);
        go();
      }))));
  };

  const setLength = (L: number) => {
    const prog = decodeProgram(p.n, p.L);
    const next: Instr[] = Array.from({ length: L }, (_, i) => {
      const ins = prog[i] ?? { op: 'I', r: 1 };
      return ins.op === 'D' && ins.j > L ? { ...ins, j: L } : ins;
    });
    p.L = L;
    p.n = encodeProgram(next);
    go();
  };
  const stepRule = (d: number) => { const m = programCount(p.L); p.n = (p.n + d + m) % m; go(); };

  const sections = [
    h('section', {},
      h('h3', {}, termLink('register-machine', 'Program')),
      field('Instructions', numberInput(p.L, 1, 8, setLength)),
      editor,
      field('Program number', h('div', { class: 'row' },
        h('button', { class: 'btn icon', title: 'Previous program ([)', onclick: () => stepRule(-1) }, '◀'),
        codeInput,
        h('button', { class: 'btn icon', title: 'Next program (])', onclick: () => stepRule(1) }, '▶'),
        h('button', { class: 'btn', title: 'Random program', onclick: () => {
          const r = reroll(() => Math.floor(Math.random() * programCount(p.L)), (n) => registerSummary(n, p.L, SCAN_STEPS) === 'irregular');
          rerollToast(r, 'program');
          p.n = r.value; go();
        } }, '🎲'))),
      REGISTER_NOTABLE.length ? h('div', {}, h('small', { class: 'hint' }, 'Notable:'), h('div', { class: 'chips' }, REGISTER_NOTABLE.map((x) =>
        h('a', { class: 'chip', title: x.note, href: href('register', { L: x.L, n: x.n, t: x.steps ?? 400 }) }, `${x.L}: ${x.n}`)))) : null),
    h('section', {},
      h('h3', {}, termLink('register', 'Starting values')),
      field('Register 1', numberInput(p.r1, 0, 1000, (v) => { p.r1 = v; go(); })),
      field('Register 2', numberInput(p.r2, 0, 1000, (v) => { p.r2 = v; go(); }))),
    h('section', {},
      h('h3', {}, 'Evolution'),
      field('Steps', numberInput(p.steps, 1, 20000, (v) => { p.steps = v; go(); }))),
  ];

  const frame = machineFrame({
    category: 'register', crumbs: ['Machines', 'Register machines'], guide: GUIDE, sections,
    galleryHref: href('register/gallery', { L: Math.min(p.L, 5) }), player, canvas, ruleBox, below: plotBox,
    bookmark: () => ({ title: `Register machine ${p.L}:${p.n}`, query: toQuery(p).toString() }),
    step: stepRule,
  });
  root.append(frame.el);
  go(q.get('play') === '1');
  return () => frame.destroy();
}

const CLASSES: { key: RegisterBehaviour; label: string }[] = (['repeats', 'grows', 'irregular'] as RegisterBehaviour[]).map((key) => ({ key, label: REGISTER_LABEL[key] }));
const SCAN_STEPS = 400;

export function mountRegisterGallery(root: HTMLElement, q: URLSearchParams): () => void {
  const L = Math.max(1, Math.min(8, Number(q.get('L')) || 4));
  const total = programCount(L);
  const steps = 100;
  const lSel = select(String(L), Array.from({ length: 8 }, (_, i) => [String(i + 1), `${i + 1} (${programCount(i + 1).toLocaleString()})`] as [string, string]), (v) => { location.hash = href('register/gallery', { L: v }); });
  return mountSpaceGallery(root, {
    path: 'register/gallery',
    base: { L: String(L) },
    title: `Register machines with ${L} instruction${L > 1 ? 's' : ''}`,
    total,
    toolbar: [h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Instructions'), lSel)],
    intro: h('p', { class: 'muted' }, `Each picture is ${steps} steps from both registers at zero. `, total > 300_000 ? 'This space is too big to sort by behaviour here; page through it or jump to random pages. ' : '', h('a', { href: '#/learn/register' }, 'How programs are numbered')),
    paint: (c, n) => paintRegister(c, runRegister(decodeProgram(n, L), steps), steps, { maxScale: 2 }),
    aspect: 1,
    classes: CLASSES,
    boring: ['repeats', 'grows'],
    classify: (n) => registerSummary(n, L, SCAN_STEPS),
    scan: total <= 300_000 ? async (out, progress, cancelled) => {
      await chunked(total, (n) => { out[n] = CLASSES.findIndex((c) => c.key === registerSummary(n, L, SCAN_STEPS)); }, progress, cancelled);
    } : undefined,
    scanKey: `register-${L}`,
    open: (n) => href('register', { L, n }),
  }, q);
}
