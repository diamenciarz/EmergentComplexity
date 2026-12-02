/**
 * Shared pieces for programs whose state is a row of cells read and written by
 * one moving head (Turing machines, mobile automata): a compact history of a
 * run, a picture of it, and an automatic guess at its behaviour.
 */

export type RGB = [number, number, number];

/** Tape colours: white, dark, then orange for a third colour (matching the cellular automata). */
export function tapePalette(k: number): RGB[] {
  return k === 2 ? [[247, 244, 236], [29, 35, 51]] : [[247, 244, 236], [224, 128, 58], [29, 35, 51]];
}

/** Colours for head states 1, 2, 3, 4 (index 0 unused). */
export const STATE_COLOURS: RGB[] = [[0, 0, 0], [226, 64, 52], [40, 120, 225], [30, 160, 90], [150, 85, 205]];
export const rgb = (c: RGB) => `rgb(${c.join(',')})`;

/**
 * Everything needed to redraw a run: the starting tape, and for each step the
 * cell that was written, plus where the head was (and in which state) at every
 * moment. Rows are rebuilt by replaying writes, so memory grows with steps, not
 * steps × width.
 */
export interface TapeHistory {
  steps: number;
  /** Leftmost and rightmost cell ever visited or initially non-blank. */
  min: number;
  max: number;
  init: { offset: number; cells: Uint8Array };
  /** Cell position written at step t (0-based, so the state after step t+1 has it). */
  writePos: Int32Array;
  writeVal: Uint8Array;
  /** Head position at time t, for t = 0 … steps. */
  head: Int32Array;
  /** Head state at time t (1-based), or empty when the head has no state. */
  state: Uint8Array;
  /** Writes per step (3 for mobile automata that rewrite their whole neighbourhood); default 1. */
  stepWrites?: number;
}

/** Times at which the head is further left or right than ever before (the "compressed" view). */
export function newExtremes(hst: TapeHistory, upTo = hst.steps): number[] {
  const out = [0];
  let lo = hst.head[0], hi = hst.head[0];
  for (let t = 1; t <= upTo; t++) {
    const p = hst.head[t];
    if (p < lo || p > hi) { out.push(t); lo = Math.min(lo, p); hi = Math.max(hi, p); }
  }
  return out;
}

export interface PaintOptions {
  /** Which times to draw as rows (default all). Must be increasing. */
  times?: number[];
  /** Draw rows only up to this time (for playback); later rows stay blank. */
  upTo?: number;
  /** Most pixels per cell. */
  maxScale?: number;
  /** Largest canvas side in pixels; the scale shrinks to fit. */
  maxPixels?: number;
  palette: RGB[];
  /** Clip the picture to this many cells either side of the start (huge runs). */
  clip?: number;
}

/**
 * Paints a tape history: one row per time, one block of `scale` pixels per cell,
 * with the head drawn as a coloured square inset in its cell.
 */
export function paintHistory(canvas: HTMLCanvasElement, hst: TapeHistory, o: PaintOptions): number {
  const times = o.times ?? Array.from({ length: hst.steps + 1 }, (_, t) => t);
  let min = hst.min, max = hst.max;
  if (o.clip) { min = Math.max(min, hst.head[0] - o.clip); max = Math.min(max, hst.head[0] + o.clip); }
  const W = max - min + 1, H = times.length;
  const maxPx = o.maxPixels ?? 2400;
  const scale = Math.max(1, Math.min(o.maxScale ?? 8, Math.floor(maxPx / W), Math.floor((maxPx * 2) / H)));
  canvas.width = W * scale;
  canvas.height = H * scale;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(canvas.width, canvas.height);
  const data = img.data;
  const tape = new Uint8Array(W);
  for (let i = 0; i < hst.init.cells.length; i++) {
    const x = hst.init.offset + i - min;
    if (x >= 0 && x < W) tape[x] = hst.init.cells[i];
  }
  const upTo = o.upTo ?? hst.steps;
  const pal = o.palette;
  const blank: RGB = [0, 0, 0];
  const put = (px: number, py: number, c: RGB, a = 255) => {
    const i = (py * canvas.width + px) * 4;
    data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = a;
  };
  let t = 0; // tape currently holds the state at time t
  for (let y = 0; y < H; y++) {
    const target = times[y];
    if (target > upTo) break;
    const per = hst.stepWrites ?? 1;
    while (t < target) {
      for (let j = t * per; j < (t + 1) * per; j++) {
        const x = hst.writePos[j] - min;
        if (x >= 0 && x < W) tape[x] = hst.writeVal[j];
      }
      t++;
    }
    for (let x = 0; x < W; x++) {
      const c = pal[tape[x]] ?? blank;
      for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) put(x * scale + dx, y * scale + dy, c);
    }
    const hx = hst.head[target] - min;
    if (hx >= 0 && hx < W) {
      const st = hst.state.length ? hst.state[target] : 0;
      const c = st ? STATE_COLOURS[st] ?? STATE_COLOURS[1] : [150, 150, 150] as RGB;
      const inset = scale >= 4 ? Math.floor(scale / 4) : 0;
      for (let dy = inset; dy < scale - inset; dy++) for (let dx = inset; dx < scale - inset; dx++) put(hx * scale + dx, y * scale + dy, c);
    }
  }
  ctx.putImageData(img, 0, 0);
  return scale;
}

// ------------------------------------------------------------------ behaviour

export type Motion = 'halts' | 'confined' | 'steady' | 'growing';

export const MOTION_LABEL: Record<Motion, string> = {
  halts: 'stops',
  confined: 'stays in a region',
  steady: 'moves steadily',
  growing: 'uneven growth',
};

/**
 * A rough guess from how fast the visited region widens. A head that settles
 * into a cycle stops widening (confined); one that sweeps outward widens about
 * as fast as time passes (steady: twice the width in twice the time); anything
 * in between (√t for counters and nested patterns, or erratic growth) is
 * "growing", which is where the interesting machines are.
 */
export function classifyWidths(halfWidth: number, fullWidth: number): Motion {
  if (fullWidth <= halfWidth) return 'confined';
  if (fullWidth >= 1.7 * halfWidth) return 'steady';
  return 'growing';
}

/** Width of the region the head has visited by time t. */
export function visitedWidth(head: Int32Array, t: number): number {
  let lo = head[0], hi = head[0];
  for (let i = 1; i <= t; i++) { const p = head[i]; if (p < lo) lo = p; else if (p > hi) hi = p; }
  return hi - lo + 1;
}

export function classifyHistory(hst: TapeHistory): Motion {
  return classifyWidths(visitedWidth(hst.head, hst.steps >> 1), visitedWidth(hst.head, hst.steps));
}

/** Colour index meaning "nothing here" in paintRows (drawn as the canvas background). */
export const EMPTY = 255;

/**
 * Paints a picture given row by row: `fill(y, row)` writes colour indices (or
 * EMPTY) for row y. Returns the scale used (pixels per cell).
 */
export function paintRows(canvas: HTMLCanvasElement, W: number, H: number, fill: (y: number, row: Uint8Array) => void, palette: RGB[], o: { maxScale?: number; maxPixels?: number; rows?: number } = {}): number {
  W = Math.max(1, W); H = Math.max(1, H);
  const maxPx = o.maxPixels ?? 2400;
  const scale = Math.max(1, Math.min(o.maxScale ?? 8, Math.floor(maxPx / W), Math.floor((maxPx * 2) / H)));
  canvas.width = W * scale;
  canvas.height = H * scale;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(canvas.width, canvas.height);
  const data = img.data;
  const row = new Uint8Array(W);
  const rows = Math.min(H, o.rows ?? H);
  for (let y = 0; y < rows; y++) {
    row.fill(EMPTY);
    fill(y, row);
    for (let x = 0; x < W; x++) {
      if (row[x] === EMPTY) continue;
      const c = palette[row[x]];
      if (!c) continue;
      for (let dy = 0; dy < scale; dy++) {
        let i = ((y * scale + dy) * canvas.width + x * scale) * 4;
        for (let dx = 0; dx < scale; dx++, i += 4) { data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255; }
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  return scale;
}
