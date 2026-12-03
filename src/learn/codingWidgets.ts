import { h } from '../ui/dom';
import { md } from './markup';
import { plot } from '../categories/conv/plot';
import { rng } from '../lib/rng';
import {
  binomial, bsc, bscCapacity, dbToRatio, distance, h2, hammingBitError, hammingDecode, hammingEncode, minDistance,
  repetitionError, shannonHartley, syndrome,
} from './coding';

const NS = 'http://www.w3.org/2000/svg';
function s<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, text?: string): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Shared slider: label, live value, and a callback. */
function slider(label: string, min: number, max: number, step: number, value: number, fmt: (v: number) => string, on: (v: number) => void): HTMLElement {
  const val = h('span', { class: 'pl-val' }, fmt(value));
  const input = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(value) });
  input.addEventListener('input', () => { const v = Number(input.value); val.textContent = fmt(v); on(v); });
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label, ' ', val), input);
}
const pct = (v: number) => `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`;

/* ------------------------------------------------------------- picture */

export const PIC_W = 72, PIC_H = 48;
let picture: Uint8Array | null = null;

/** A small black-and-white picture to send through channels: a sun and a word. */
export function testPicture(): Uint8Array {
  if (picture) return picture;
  const c = document.createElement('canvas');
  c.width = PIC_W; c.height = PIC_H;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, PIC_W, PIC_H);
  ctx.fillStyle = '#000'; ctx.strokeStyle = '#000';
  ctx.beginPath(); ctx.arc(16, 16, 8, 0, Math.PI * 2); ctx.fill();
  ctx.lineWidth = 2;
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    ctx.beginPath(); ctx.moveTo(16 + Math.cos(a) * 11, 16 + Math.sin(a) * 11); ctx.lineTo(16 + Math.cos(a) * 14, 16 + Math.sin(a) * 14); ctx.stroke();
  }
  ctx.fillRect(34, 26, 34, 2);
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('Hi!', 36, 22);
  ctx.fillRect(4, 36, 64, 8);
  ctx.clearRect(6, 38, 60, 4);
  for (let x = 8; x < 64; x += 6) ctx.fillRect(x, 38, 3, 4);
  const img = ctx.getImageData(0, 0, PIC_W, PIC_H).data;
  picture = new Uint8Array(PIC_W * PIC_H);
  for (let i = 0; i < picture.length; i++) picture[i] = img[i * 4] < 128 ? 1 : 0;
  return picture;
}

/** Paints a bit picture; bits that differ from `truth` are drawn in red. */
function paintBits(c: HTMLCanvasElement, bits: Uint8Array, truth?: Uint8Array): void {
  c.width = PIC_W; c.height = PIC_H;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(PIC_W, PIC_H);
  for (let i = 0; i < bits.length; i++) {
    const wrong = truth && truth[i] !== bits[i];
    const [r, g, b] = wrong ? (bits[i] ? [220, 38, 38] : [252, 165, 165]) : bits[i] ? [29, 35, 51] : [247, 244, 236];
    img.data.set([r, g, b, 255], i * 4);
  }
  ctx.putImageData(img, 0, 0);
}

function picFig(title: string): { fig: HTMLElement; canvas: HTMLCanvasElement; cap: HTMLElement } {
  const canvas = h('canvas', { class: 'fig-canvas code-pic' });
  const cap = h('span', { class: 'muted' });
  return { canvas, cap, fig: h('figure', { class: 'fig' }, canvas, h('figcaption', {}, h('strong', {}, title), ' ', cap)) };
}

/* -------------------------------------------------------------- channel */

/** A picture sent through a binary symmetric channel with a flip probability you choose. */
export function bscWidget(): HTMLElement {
  let p = 0.05, seed = 1, mark = true;
  const sent = picFig('Sent'), got = picFig('Received');
  const out = h('p', { class: 'small' });
  const render = () => {
    const pic = testPicture();
    const rx = bsc(pic, p, rng(seed));
    paintBits(sent.canvas, pic);
    paintBits(got.canvas, rx, mark ? pic : undefined);
    const flips = rx.reduce((a, b, i) => a + (b !== pic[i] ? 1 : 0), 0);
    sent.cap.textContent = `${pic.length} bits`;
    got.cap.textContent = `${flips} flipped`;
    out.replaceChildren(...md(`Expected ${(p * pic.length).toFixed(0)} flips (p × ${pic.length}); this time **${flips}**, or ${pct(flips / pic.length)}. ${p >= 0.5 ? 'At p = 0.5 the output is a fair coin toss that ignores the input entirely: nothing gets through.' : p > 0.3 ? 'The picture is drowning in noise.' : ''}`));
  };
  render();
  const markBox = h('input', { type: 'checkbox', checked: true, onchange: () => { mark = markBox.checked; render(); } });
  return h('div', { class: 'widget' },
    h('div', { class: 'widget-title' }, 'A binary symmetric channel: every bit flips with probability p'),
    slider('Flip probability p', 0, 0.5, 0.01, p, (v) => v.toFixed(2), (v) => { p = v; render(); }),
    h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: () => { seed++; render(); } }, '🎲 Send again'),
      h('label', { class: 'row small' }, markBox, 'Mark flipped bits in red')),
    h('div', { class: 'fig-row' }, sent.fig, got.fig), out);
}

/** Binary entropy and BSC capacity against p. */
export function capacityWidget(): HTMLElement {
  let p = 0.11;
  const box = h('div', {});
  const out = h('p', { class: 'small' });
  const render = () => {
    box.replaceChildren(plot(h2, { x0: 0, x1: 1, y0: 0, y1: 1, width: 460, height: 190, xLabel: 'flip probability p', yLabel: 'bits', colour: '#9333ea',
      lines: [{ fn: bscCapacity, colour: 'var(--accent)' }], marks: [{ x: p, label: `p = ${p.toFixed(2)}` }] }));
    out.replaceChildren(...md(`At p = ${p.toFixed(2)}: the noise adds **H(p) = ${h2(p).toFixed(3)}** bits of uncertainty per bit, so each channel use can carry at most **C = 1 − H(p) = ${bscCapacity(p).toFixed(3)}** bits of information.${p > 0.5 ? ' Above 0.5 the capacity climbs again: a channel that almost always flips is just as useful, since the receiver can flip everything back.' : ''}`));
  };
  render();
  return h('div', { class: 'widget' },
    h('div', { class: 'widget-title' }, 'Entropy of the noise (purple) and what is left: the capacity (orange)'),
    slider('p', 0, 1, 0.01, p, (v) => v.toFixed(2), (v) => { p = v; render(); }), box, out);
}

/** How the number of flipped bits in a block concentrates around n·p as blocks get longer. */
export function typicalWidget(): HTMLElement {
  let p = 0.1, n = 100;
  const box = h('div', {});
  const out = h('p', { class: 'small' });
  const ns = [10, 100, 1000, 10000];
  const btns = h('div', { class: 'row' });
  const render = () => {
    btns.replaceChildren(h('span', { class: 'field-label' }, 'Block length n:'), ...ns.map((m) => h('button', { class: m === n ? 'btn small primary' : 'btn small', onclick: () => { n = m; render(); } }, String(m))));
    const pts: { x: number; y: number }[] = [];
    let ymax = 0;
    for (let k = 0; k <= n; k++) {
      const q = binomial(n, k, p);
      if (q < 1e-5 && k / n > p) break;
      if (q < 1e-5) continue;
      pts.push({ x: k / n, y: q * n });
      ymax = Math.max(ymax, q * n);
    }
    // central 99%: smallest window around the mean holding 0.99 of the mass
    let lo = Math.round(n * p), hi = lo, mass = binomial(n, lo, p);
    while (mass < 0.99) {
      const a = lo > 0 ? binomial(n, lo - 1, p) : -1, b = hi < n ? binomial(n, hi + 1, p) : -1;
      if (a >= b) { lo--; mass += a; } else { hi++; mass += b; }
    }
    box.replaceChildren(plot(() => NaN, { x0: 0, x1: 0.5, y0: 0, y1: Math.max(1, ymax * 1.1), width: 460, height: 180, xLabel: 'fraction of the block flipped', yLabel: 'probability density', noMain: true,
      band: [lo / n, hi / n], bandLabel: '99% of blocks', points: pts.map((q) => ({ ...q, r: n >= 1000 ? 1.6 : 2.6 })), marks: [{ x: p, label: 'p' }] }));
    out.replaceChildren(...md(`In 99% of blocks between **${lo} and ${hi}** of the ${n} bits flip (${pct(lo / n)} to ${pct(hi / n)}). The noise has about 2^(n·H(p)) = **2^${(n * h2(p)).toFixed(0)}** likely patterns, out of 2^${n} possible ones.`));
  };
  render();
  return h('div', { class: 'widget' },
    h('div', { class: 'widget-title' }, 'Long blocks make noise predictable'),
    slider('Flip probability p', 0.01, 0.3, 0.01, p, (v) => v.toFixed(2), (v) => { p = v; render(); }), btns, box, out);
}

/** Repetition codes on the picture, and every repetition code on a rate–error plot against the capacity. */
export function repetitionWidget(): HTMLElement {
  let p = 0.1, n = 3, seed = 4;
  const raw = picFig('No code'), rep = picFig('Repetition');
  const box = h('div', {});
  const out = h('p', { class: 'small' });
  const render = () => {
    const pic = testPicture();
    const r = rng(seed);
    const noisy = bsc(pic, p, r);
    const dec = pic.map((b) => { let ones = 0; for (let k = 0; k < n; k++) ones += (r() < p ? b ^ 1 : b); return ones * 2 > n ? 1 : 0; });
    paintBits(raw.canvas, noisy, pic);
    paintBits(rep.canvas, dec, pic);
    const wrong = (x: Uint8Array) => x.reduce((a, b, i) => a + (b !== pic[i] ? 1 : 0), 0);
    raw.cap.textContent = `${wrong(noisy)} wrong, ${pic.length} bits sent`;
    rep.cap.textContent = `×${n}: ${wrong(dec)} wrong, ${pic.length * n} bits sent`;
    const C = bscCapacity(p);
    const points = [1, 3, 5, 7, 9, 11, 13, 15].map((m) => ({ x: 1 / m, y: repetitionError(m, p), colour: m === n ? 'var(--accent)' : '#64748b', label: m === n ? `×${m}` : undefined, r: m === n ? 4.5 : 3 }));
    points.push({ x: 4 / 7, y: hammingBitError(p), colour: '#16a34a', label: 'Hamming(7,4)', r: 4 });
    box.replaceChildren(plot(() => NaN, { x0: 0, x1: 1, y0: 0, y1: p * 1.05, width: 460, height: 190, xLabel: 'rate (data bits per bit sent)', yLabel: 'bit error after decoding', noMain: true,
      band: [0, C], bandLabel: 'below capacity: any error rate is reachable', marks: [{ x: C, label: `capacity ${C.toFixed(2)}` }], points }));
    out.replaceChildren(...md(`Repeating each bit ${n}× and taking a majority vote cuts the error from ${pct(p)} to **${(repetitionError(n, p) * 100).toFixed(2)}%**, but the rate falls to 1/${n}. Repetition codes (grey) only reach zero error at rate zero. Shannon proved that every point in the shaded strip, left of the capacity line, can be reached with error as close to zero as you like.`));
  };
  render();
  return h('div', { class: 'widget' },
    h('div', { class: 'widget-title' }, 'Fighting noise by repeating yourself'),
    h('div', { class: 'row' },
      slider('Flip probability p', 0.01, 0.3, 0.01, p, (v) => v.toFixed(2), (v) => { p = v; render(); }),
      slider('Repetitions n', 1, 15, 2, n, (v) => `×${v}`, (v) => { n = v; render(); })),
    h('div', { class: 'fig-row' }, raw.fig, rep.fig), box, out);
}

/** Shannon–Hartley: capacity of a band-limited channel with Gaussian noise. */
export function shannonHartleyWidget(): HTMLElement {
  let logB = 6, snrDb = 20;
  const box = h('div', {});
  const out = h('p', { class: 'small' });
  const unit = (v: number, u: string) => (v >= 1e9 ? `${(v / 1e9).toFixed(2)} G${u}` : v >= 1e6 ? `${(v / 1e6).toFixed(2)} M${u}` : v >= 1e3 ? `${(v / 1e3).toFixed(1)} k${u}` : `${v.toFixed(0)} ${u}`);
  const bSlider = h('input', { type: 'range', min: '3', max: '8.5', step: '0.05', value: String(logB) });
  const dSlider = h('input', { type: 'range', min: '-10', max: '50', step: '1', value: String(snrDb) });
  const bVal = h('span', { class: 'pl-val' }), dVal = h('span', { class: 'pl-val' });
  const render = () => {
    const B = 10 ** logB, snr = dbToRatio(snrDb);
    bVal.textContent = unit(B, 'Hz'); dVal.textContent = `${snrDb} dB (signal ${snr >= 10 ? snr.toFixed(0) : snr.toFixed(2)}× the noise)`;
    box.replaceChildren(plot((d) => Math.log2(1 + dbToRatio(d)), { x0: -10, x1: 50, y0: 0, y1: 17, width: 460, height: 180, xLabel: 'signal-to-noise ratio (dB)', yLabel: 'bit/s per Hz', marks: [{ x: snrDb, label: `${snrDb} dB` }] }));
    out.replaceChildren(...md(`C = B · log₂(1 + S/N) = ${unit(B, 'Hz')} × ${Math.log2(1 + snr).toFixed(2)} = **${unit(shannonHartley(B, snr), 'bit/s')}**. Doubling the bandwidth doubles the capacity; doubling the signal power adds only about one bit per second per hertz.`));
  };
  bSlider.addEventListener('input', () => { logB = Number(bSlider.value); render(); });
  dSlider.addEventListener('input', () => { snrDb = Number(dSlider.value); render(); });
  const preset = (label: string, b: number, d: number) => h('button', { class: 'btn small', onclick: () => { logB = Math.log10(b); snrDb = d; bSlider.value = String(logB); dSlider.value = String(d); render(); } }, label);
  render();
  return h('div', { class: 'widget' },
    h('div', { class: 'widget-title' }, 'Shannon–Hartley: bandwidth and signal-to-noise set the speed limit'),
    h('div', { class: 'row' }, preset('Phone line', 3100, 35), preset('Wi-Fi channel', 20e6, 25), preset('Weak mobile signal', 10e6, 0), preset('Cable TV channel', 6e6, 38)),
    h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Bandwidth B ', bVal), bSlider),
    h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Signal-to-noise S/N ', dVal), dSlider),
    box, out);
}

/* ------------------------------------------------------------------ ECC */

/** Seven data bits (an ASCII letter) plus one parity bit; flip received bits and see what parity catches. */
export function parityWidget(): HTMLElement {
  const data = 'S'.charCodeAt(0).toString(2).padStart(7, '0').split('').map(Number);
  const sent = [...data, data.reduce((a, b) => a ^ b, 0)];
  let rx = [...sent];
  const sentRow = h('div', { class: 'bitrow' }), rxRow = h('div', { class: 'bitrow' });
  const out = h('p', { class: 'small' });
  const render = () => {
    sentRow.replaceChildren(...sent.map((b, i) => h('span', { class: `bitcell${i === 7 ? ' parity' : ''}` }, String(b))));
    rxRow.replaceChildren(...rx.map((b, i) => h('button', { class: `bitcell${i === 7 ? ' parity' : ''}${b !== sent[i] ? ' flipped' : ''}`, title: 'Click to flip this bit in transit', onclick: () => { rx[i] ^= 1; render(); } }, String(b))));
    const flips = rx.filter((b, i) => b !== sent[i]).length;
    const ok = rx.reduce((a, b) => a ^ b, 0) === 0;
    const letter = String.fromCharCode(parseInt(rx.slice(0, 7).join(''), 2));
    out.replaceChildren(...md(ok
      ? flips === 0 ? 'The count of 1s is even: the check passes and the receiver accepts **“S”**. Click a received bit to flip it.'
        : `The count of 1s is even, so the check passes and the receiver accepts **“${letter}”**. ${flips} flips cancelled out: **an even number of errors is invisible to parity.**`
      : `Odd number of 1s: **error detected**. The receiver knows *something* flipped (${flips} bit${flips > 1 ? 's' : ''}, in fact) but not *which*, so all it can do is ask for the byte again.`));
  };
  render();
  return h('div', { class: 'widget' },
    h('div', { class: 'widget-title' }, 'A parity bit: the letter “S” in 7-bit ASCII plus one check bit'),
    h('div', { class: 'bitlabel small muted' }, 'Sent (last bit makes the number of 1s even)'), sentRow,
    h('div', { class: 'bitlabel small muted' }, 'Received: click to flip'), rxRow,
    h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: () => { rx = [...sent]; render(); } }, 'Clear errors')), out);
}

const CODES: { name: string; words: string[]; note: string }[] = [
  { name: 'No code', words: ['000', '001', '010', '011', '100', '101', '110', '111'], note: 'all 8 words are valid, so every error turns one message into another' },
  { name: 'Even parity', words: ['000', '011', '101', '110'], note: '2 data bits + 1 parity bit' },
  { name: 'Repetition ×3', words: ['000', '111'], note: '1 data bit sent three times' },
];

/** The 3-bit cube: codewords as corners, errors as steps along edges. */
export function cubeWidget(): HTMLElement {
  let code = 2, rx = '010';
  const W = 400, H = 280;
  const pos = (w: string): [number, number] => { const [a, b, c] = w.split('').map(Number); return [90 + 170 * c + 80 * a, 230 - 150 * b - 60 * a]; };
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'net-svg cube-svg', role: 'img' });
  const panel = h('div', { class: 'small' });
  const btns = h('div', { class: 'row' });
  const all = CODES[0].words;
  const render = () => {
    const words = CODES[code].words;
    const d = minDistance(words);
    btns.replaceChildren(...CODES.map((c, k) => h('button', { class: k === code ? 'btn small primary' : 'btn small', onclick: () => { code = k; render(); } }, c.name)));
    svg.replaceChildren();
    for (const a of all) for (const b of all) if (a < b && distance(a, b) === 1) {
      const [x1, y1] = pos(a), [x2, y2] = pos(b);
      svg.append(s('line', { x1, y1, x2, y2, class: 'cube-edge' }));
    }
    const dists = words.map((w) => distance(w, rx));
    const best = Math.min(...dists);
    const nearest = words.filter((_, k) => dists[k] === best);
    for (const w of all) {
      const [x, y] = pos(w);
      const isCode = words.includes(w);
      const g = s('g', { class: 'cube-v' });
      g.append(s('circle', { cx: x, cy: y, r: 20, class: `cube-dot${isCode ? ' code' : ''}${w === rx ? ' rx' : ''}${best > 0 && nearest.length === 1 && nearest[0] === w ? ' target' : ''}` }),
        s('text', { x, y: y + 4, 'text-anchor': 'middle', class: 'cube-label' }, w));
      g.addEventListener('click', () => { rx = w; render(); });
      svg.append(g);
    }
    const verdict = best === 0
      ? `**${rx} is a codeword**, so the receiver accepts it. If errors turned a different codeword into this one, they go unnoticed.`
      : nearest.length === 1 ? `${rx} is not a codeword: **error detected**, and the nearest codeword is **${nearest[0]}** (${best} flip away), so the receiver corrects to it.`
        : `${rx} is not a codeword: **error detected**, but ${nearest.join(' and ')} are equally close, so it cannot tell which was sent.`;
    panel.replaceChildren(
      h('p', {}, ...md(`**${CODES[code].name}** (${CODES[code].note}): codewords ${words.join(', ')}. Minimum distance **d = ${d}**, so it detects up to ${d - 1} error${d - 1 === 1 ? '' : 's'} and corrects up to ${Math.floor((d - 1) / 2)}.`)),
      h('p', {}, ...md(`Received: click any corner. ${verdict}`)));
  };
  render();
  return h('div', { class: 'widget' },
    h('div', { class: 'widget-title' }, 'All 3-bit words as the corners of a cube: one bit flip = one step along an edge'),
    btns, svg as unknown as HTMLElement, panel);
}

/** Region centres of the Hamming Venn diagram, indexed by bit position 1–7. */
const VENN: Record<number, [number, number]> = { 1: [112, 96], 2: [268, 96], 4: [190, 216], 3: [190, 62], 5: [136, 174], 6: [244, 174], 7: [190, 136] };
const CIRCLES = [
  { p: 1, cx: 150, cy: 110, colour: '#2563eb', name: 'A' },
  { p: 2, cx: 230, cy: 110, colour: '#16a34a', name: 'B' },
  { p: 4, cx: 190, cy: 180, colour: '#9333ea', name: 'C' },
];
const NAME = ['', 'p₁', 'p₂', 'd₁', 'p₃', 'd₂', 'd₃', 'd₄'];

/** Hamming(7,4): pick 4 data bits, flip any of the 7 sent bits, and watch the three circles locate the error. */
export function hammingWidget(): HTMLElement {
  let data = [1, 0, 1, 1];
  let err = new Set<number>();
  const dataRow = h('div', { class: 'bitrow' });
  const wordRow = h('div', { class: 'bitrow' });
  const svg = s('svg', { viewBox: '0 0 380 290', class: 'net-svg venn-svg', role: 'img' });
  const out = h('div', { class: 'small' });
  const hBox = h('div', {});
  const render = () => {
    const cw = hammingEncode(data);
    const rx = cw.map((b, i) => (err.has(i + 1) ? b ^ 1 : b));
    const syn = syndrome(rx);
    const dec = hammingDecode(rx);
    dataRow.replaceChildren(...data.map((b, i) => h('button', { class: 'bitcell data', title: `Data bit d${i + 1}: click to change`, onclick: () => { data[i] ^= 1; render(); } }, h('small', {}, `d${i + 1}`), String(b))));
    wordRow.replaceChildren(...rx.map((b, i) => h('button', { class: `bitcell ${[1, 2, 4].includes(i + 1) ? 'parity' : 'data'}${err.has(i + 1) ? ' flipped' : ''}${syn === i + 1 ? ' blame' : ''}`, title: `Position ${i + 1} = ${(i + 1).toString(2).padStart(3, '0')}₂: click to flip it in transit`, onclick: () => toggle(i + 1) },
      h('small', {}, `${i + 1} · ${NAME[i + 1]}`), String(b))));
    svg.replaceChildren();
    for (const c of CIRCLES) {
      const odd = [1, 2, 3, 4, 5, 6, 7].filter((pos) => pos & c.p).reduce((a, pos) => a ^ rx[pos - 1], 0);
      svg.append(s('circle', { cx: c.cx, cy: c.cy, r: 78, class: `venn-c${odd ? ' bad' : ''}`, style: `--c:${c.colour}` }));
      const lx = c.name === 'A' ? c.cx - 92 : c.name === 'B' ? c.cx + 92 : c.cx + 96;
      svg.append(s('text', { x: lx, y: c.name === 'C' ? c.cy + 70 : c.cy - 62, 'text-anchor': c.name === 'A' ? 'end' : 'start', class: `venn-name${odd ? ' bad' : ''}`, style: `--c:${c.colour}` }, `${c.name}: ${odd ? 'odd ✗' : 'even ✓'}`));
    }
    for (let pos = 1; pos <= 7; pos++) {
      const [x, y] = VENN[pos];
      const g = s('g', { class: 'venn-bit' });
      g.append(s('circle', { cx: x, cy: y, r: 17, class: `venn-dot${err.has(pos) ? ' flipped' : ''}${syn === pos ? ' blame' : ''}${[1, 2, 4].includes(pos) ? ' parity' : ''}` }),
        s('text', { x, y: y + 5, 'text-anchor': 'middle', class: 'venn-val' }, String(rx[pos - 1])),
        s('text', { x, y: y + 29, 'text-anchor': 'middle', class: 'venn-pos' }, NAME[pos]));
      g.addEventListener('click', () => toggle(pos));
      svg.append(g);
    }
    const failing = CIRCLES.filter((c) => syn & c.p).map((c) => c.name);
    const okData = dec.data.every((b, i) => b === data[i]);
    out.replaceChildren(
      h('p', {}, ...md(syn === 0
        ? err.size === 0 ? 'Every circle holds an even number of 1s: the word arrived intact. **Click any bit** (in the row or in the circles) to flip it in transit.'
          : `Every circle is even, so the receiver sees a valid codeword, but it is the wrong one: ${err.size} flips turned one codeword into another. Decoded data ${dec.data.join('')} instead of ${data.join('')}.`
        : `Circle${failing.length > 1 ? 's' : ''} **${failing.join(' and ')}** ${failing.length > 1 ? 'are' : 'is'} odd. The only position inside exactly ${failing.length > 1 ? 'those circles' : 'that circle'} and outside the others is **position ${syn}** (${NAME[syn]}), so the decoder flips it back.`)),
      h('p', {}, ...md(`Syndrome: C B A = **${syn.toString(2).padStart(3, '0')}₂ = ${syn}**. Decoded data: **${dec.data.join('')}** ${okData ? (err.size ? '✓ the error is corrected' : '✓') : `✗ wrong: ${err.size} errors are more than this code can fix${syn ? ', and the decoder made it worse by “fixing” a third bit' : ''}`}`)));
    // Parity-check matrix: column j is j in binary, so the syndrome names the column of the flipped bit.
    hBox.replaceChildren(h('table', { class: 'hmat' },
      h('tr', {}, h('th', {}, 'position'), ...[1, 2, 3, 4, 5, 6, 7].map((j) => h('th', { class: j === syn ? 'on' : '' }, String(j)))),
      ...[{ bit: 4, name: 'C' }, { bit: 2, name: 'B' }, { bit: 1, name: 'A' }].map((r) => h('tr', {}, h('th', {}, `check ${r.name}`), ...[1, 2, 3, 4, 5, 6, 7].map((j) => h('td', { class: j === syn ? 'on' : '' }, String(j & r.bit ? 1 : 0)))))));
  };
  const toggle = (pos: number) => { if (err.has(pos)) err.delete(pos); else err.add(pos); render(); };
  render();
  return h('div', { class: 'widget' },
    h('div', { class: 'widget-title' }, 'Hamming(7,4): three overlapping parity checks'),
    h('div', { class: 'bitlabel small muted' }, 'Data to send: click to change'), dataRow,
    h('div', { class: 'bitlabel small muted' }, 'The 7 bits on the wire (parity bits at positions 1, 2 and 4): click to flip'), wordRow,
    svg as unknown as HTMLElement,
    h('div', { class: 'row' },
      h('button', { class: 'btn small', onclick: () => { err = new Set(); render(); } }, 'Clear errors'),
      h('button', { class: 'btn small', onclick: () => { err = new Set([1 + Math.floor(Math.random() * 7)]); render(); } }, '🎲 One random error')),
    out,
    h('div', { class: 'bitlabel small muted' }, 'The parity-check matrix H: column j is j written in binary'), hBox);
}

/** Error rate after decoding for no code, repetition ×3 and Hamming(7,4). */
export function berPlotWidget(): HTMLElement {
  const series = [
    { name: 'no code (rate 1)', fn: (p: number) => p, colour: '#64748b', dash: true },
    { name: 'Hamming(7,4) (rate 0.57)', fn: hammingBitError, colour: '#16a34a' },
    { name: 'repetition ×3 (rate 0.33)', fn: (p: number) => repetitionError(3, p), colour: 'var(--accent)' },
  ];
  return h('div', { class: 'widget' },
    h('div', { class: 'widget-title' }, 'Bit error rate after decoding, against the channel’s flip probability'),
    plot(() => NaN, { x0: 0, x1: 0.2, y0: 0, y1: 0.2, width: 460, height: 210, xLabel: 'channel flip probability p', yLabel: 'data bit errors', noMain: true, lines: series.map((x) => ({ fn: x.fn, colour: x.colour, dash: x.dash })) }) as unknown as HTMLElement,
    h('div', { class: 'legend' }, series.map((x) => h('span', {}, h('i', { style: { background: x.colour } }), x.name))),
    h('p', { class: 'muted small' }, md(`Exact values, computed by decoding all 128 error patterns of a Hamming block. At p = 0.01 Hamming(7,4) leaves ${(hammingBitError(0.01) * 100).toFixed(3)}% errors and repetition ×3 leaves ${(repetitionError(3, 0.01) * 100).toFixed(3)}%: repetition fixes more, but it pays 3 bits per data bit instead of 1.75.`)));
}

/** The picture through the same channel, unprotected, with repetition ×3 and with Hamming(7,4). */
export function codedPictureWidget(): HTMLElement {
  let p = 0.05, seed = 7;
  const figs = [picFig('No code'), picFig('Repetition ×3'), picFig('Hamming(7,4)')];
  const render = () => {
    const pic = testPicture();
    const r = rng(seed);
    const raw = bsc(pic, p, r);
    const rep = pic.map((b) => { let ones = 0; for (let k = 0; k < 3; k++) ones += (r() < p ? b ^ 1 : b); return ones >= 2 ? 1 : 0; });
    const ham = new Uint8Array(pic.length);
    for (let i = 0; i < pic.length; i += 4) {
      const rx = hammingEncode(pic.subarray(i, i + 4)).map((b) => (r() < p ? b ^ 1 : b));
      ham.set(hammingDecode(rx).data, i);
    }
    const wrong = (x: Uint8Array) => x.reduce((a, b, i) => a + (b !== pic[i] ? 1 : 0), 0);
    [[raw, 1], [rep, 3], [ham, 7 / 4]].forEach(([img, cost], k) => {
      paintBits(figs[k].canvas, img as Uint8Array, pic);
      figs[k].cap.textContent = `${wrong(img as Uint8Array)} wrong · ${Math.round(pic.length * (cost as number))} bits sent`;
    });
  };
  render();
  return h('div', { class: 'widget' },
    h('div', { class: 'widget-title' }, 'The same picture through the same noisy channel'),
    h('div', { class: 'row' },
      slider('Flip probability p', 0, 0.2, 0.005, p, (v) => v.toFixed(3), (v) => { p = v; render(); }),
      h('button', { class: 'btn small', onclick: () => { seed++; render(); } }, '🎲 Send again')),
    h('div', { class: 'fig-row' }, figs.map((f) => f.fig)));
}
