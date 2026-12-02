/**
 * Register machines (Minsky machines) with two registers, as in A New Kind of
 * Science §3.10. A program is a numbered list of instructions of two kinds:
 *
 * - `I r`: add one to register r, then go on to the next instruction;
 * - `D r j`: if register r is above zero, subtract one and jump to instruction
 *   j; if it is zero, leave it and go on to the next instruction.
 *
 * Going past the last instruction starts again at the first, so programs run
 * forever and the interesting question is the pattern their registers make.
 *
 * Numbering (this app's own): with L instructions each one has 2 + 2L choices,
 * coded 0 = I 1, 1 = I 2, then 2 + (r−1)·L + (j−1) for D r j. The program's
 * number reads those codes as digits in base 2 + 2L, first instruction most
 * significant, so there are (2 + 2L)^L programs of length L.
 */

export type Instr = { op: 'I'; r: number } | { op: 'D'; r: number; j: number };

export const REGISTERS = 2;

export function programCount(L: number): number {
  return (2 + 2 * L) ** L;
}

export function decodeProgram(n: number, L: number): Instr[] {
  const b = 2 + 2 * L;
  const out: Instr[] = [];
  let x = n;
  for (let i = 0; i < L; i++) {
    const d = x % b;
    x = Math.floor(x / b);
    out.unshift(d < 2 ? { op: 'I', r: d + 1 } : { op: 'D', r: Math.floor((d - 2) / L) + 1, j: ((d - 2) % L) + 1 });
  }
  return out;
}

export function encodeProgram(p: Instr[]): number {
  const L = p.length, b = 2 + 2 * L;
  let n = 0;
  for (const ins of p) n = n * b + (ins.op === 'I' ? ins.r - 1 : 2 + (ins.r - 1) * L + (ins.j - 1));
  return n;
}

export function formatInstr(i: Instr): string {
  return i.op === 'I' ? `I ${i.r}` : `D ${i.r} → ${i.j}`;
}

export function formatProgram(p: Instr[]): string {
  return p.map((i) => (i.op === 'I' ? `I${i.r}` : `D${i.r},${i.j}`)).join(' ');
}

/** Parses "I1 D2,1 I2" style text (also accepts "D2 1" and "D 2 → 1"). */
export function parseProgram(text: string): Instr[] {
  const toks = text.replace(/→|->/g, ',').trim().split(/\s*;\s*|\s+(?=[IiDd])/).filter(Boolean);
  const out: Instr[] = toks.map((t) => {
    const m = /^([IiDd])\s*([12])(?:\s*[, ]\s*(\d+))?$/.exec(t.trim());
    if (!m) throw new Error(`Can’t read “${t}”`);
    const r = Number(m[2]);
    if (m[1].toUpperCase() === 'I') return { op: 'I', r };
    if (!m[3]) throw new Error(`“${t}” needs a jump target`);
    return { op: 'D', r, j: Number(m[3]) };
  });
  for (const i of out) if (i.op === 'D' && (i.j < 1 || i.j > out.length)) throw new Error(`Jump target ${i.j} is outside the program`);
  if (!out.length) throw new Error('The program is empty');
  return out;
}

export interface RegisterRun {
  program: Instr[];
  steps: number;
  /** Instruction about to run at time t (0-based). */
  pc: Uint8Array;
  /** Register values at time t, interleaved: regs[t·2 + r−1]. */
  regs: Uint32Array;
  /** Time at which the whole state first recurs, and its period. */
  repeatAt?: number;
  period?: number;
}

export function runRegister(program: Instr[], steps: number, init: [number, number] = [0, 0]): RegisterRun {
  const L = program.length;
  const pc = new Uint8Array(steps + 1), regs = new Uint32Array((steps + 1) * 2);
  let p = 0, a = init[0], b = init[1];
  const seen = new Map<string, number>();
  let repeatAt: number | undefined, period: number | undefined;
  for (let t = 0; ; t++) {
    pc[t] = p; regs[t * 2] = a; regs[t * 2 + 1] = b;
    if (repeatAt === undefined && a + b <= 64) {
      const key = `${p},${a},${b}`;
      const prev = seen.get(key);
      if (prev !== undefined) { repeatAt = t; period = t - prev; } else seen.set(key, t);
    }
    if (t === steps) break;
    const ins = program[p];
    if (ins.op === 'I') { if (ins.r === 1) a++; else b++; p++; }
    else {
      const v = ins.r === 1 ? a : b;
      if (v > 0) { if (ins.r === 1) a--; else b--; p = ins.j - 1; } else p++;
    }
    if (p >= L) p = 0;
  }
  return { program, steps, pc, regs, repeatAt, period };
}

export type RegisterBehaviour = 'repeats' | 'grows' | 'irregular';

export const REGISTER_LABEL: Record<RegisterBehaviour, string> = {
  repeats: 'repeats',
  grows: 'grows steadily',
  irregular: 'uneven growth',
};

/**
 * Behaviour guess: an exact repeat of (instruction, registers) means repetitive.
 * Otherwise compare the largest register value at half time and full time:
 * roughly doubling is steady growth; less is the nested/irregular kind.
 */
export function classifyRegister(run: RegisterRun): RegisterBehaviour {
  if (run.repeatAt !== undefined) return 'repeats';
  const peak = (t: number) => { let m = 0; for (let i = 0; i <= t * 2 + 1; i++) if (run.regs[i] > m) m = run.regs[i]; return m; };
  const a = peak(run.steps >> 1), b = peak(run.steps);
  return b >= 1.6 * a ? 'grows' : 'irregular';
}

/**
 * The same guess without storing a history: peak register value at steps/2
 * and steps, and whether the state repeated. Used to scan whole program spaces.
 */
export function registerSummary(code: number, L: number, steps: number): RegisterBehaviour {
  const prog = decodeProgram(code, L);
  const op = new Uint8Array(L), rr = new Uint8Array(L), jj = new Uint8Array(L);
  prog.forEach((ins, i) => { op[i] = ins.op === 'I' ? 0 : 1; rr[i] = ins.r; jj[i] = ins.op === 'D' ? ins.j - 1 : 0; });
  // Brent-style cycle check on the full state: compare with a saved state at powers of two.
  let p = 0, a = 0, b = 0, sp = 0, sa = 0, sb = 0, next = 1, peak = 0, half = 0;
  const mid = steps >> 1;
  for (let t = 1; t <= steps; t++) {
    if (op[p] === 0) { if (rr[p] === 1) a++; else b++; p++; }
    else if (rr[p] === 1) { if (a > 0) { a--; p = jj[p]; } else p++; }
    else if (b > 0) { b--; p = jj[p]; } else p++;
    if (p >= L) p = 0;
    if (a > peak) peak = a;
    if (b > peak) peak = b;
    if (p === sp && a === sa && b === sb) return 'repeats';
    if (t === next) { sp = p; sa = a; sb = b; next *= 2; }
    if (t === mid) half = peak;
  }
  return peak >= 1.6 * half ? 'grows' : 'irregular';
}
