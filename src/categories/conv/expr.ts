/**
 * A tiny, safe formula language for activation functions, e.g.
 *   1 - 2^(-0.6*x^2)        (worms)
 *   (x == 3) + (x == 11) + (x == 12)     (Game of Life)
 * The single variable is x, the convolution result. The same parse tree is
 * evaluated on the CPU and turned into WGSL for the GPU, so both backends
 * compute the same function. Nothing is passed to eval.
 */

export type Node =
  | { t: 'num'; v: number }
  | { t: 'x' }
  | { t: 'neg'; a: Node }
  | { t: 'bin'; op: '+' | '-' | '*' | '/' | '^'; a: Node; b: Node }
  | { t: 'cmp'; op: '<' | '>' | '<=' | '>=' | '==' | '!='; a: Node; b: Node }
  | { t: 'fn'; name: FnName; args: Node[] };

const FNS = {
  abs: 1, exp: 1, sqrt: 1, sin: 1, cos: 1, tan: 1, tanh: 1, log: 1, floor: 1, sign: 1,
  min: 2, max: 2, pow: 2, step: 2, clamp: 3, gauss: 3, sigmoid: 1,
} as const;
export type FnName = keyof typeof FNS;
export const FUNCTION_NAMES = Object.keys(FNS) as FnName[];

export class ExprError extends Error {
  constructor(msg: string, public pos: number) { super(msg); }
}

type Tok = { k: 'num'; v: number; p: number } | { k: 'id'; v: string; p: number } | { k: 'op'; v: string; p: number } | { k: 'end'; p: number };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    const num = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(src.slice(i));
    if (num) { out.push({ k: 'num', v: Number(num[0]), p: i }); i += num[0].length; continue; }
    const id = /^[a-z_][a-z0-9_]*/i.exec(src.slice(i));
    if (id) { out.push({ k: 'id', v: id[0].toLowerCase(), p: i }); i += id[0].length; continue; }
    const two = src.slice(i, i + 2);
    if (['<=', '>=', '==', '!=', '**'].includes(two)) { out.push({ k: 'op', v: two === '**' ? '^' : two, p: i }); i += 2; continue; }
    if ('+-*/^(),<>'.includes(c)) { out.push({ k: 'op', v: c, p: i }); i++; continue; }
    throw new ExprError(`Unexpected “${c}”`, i);
  }
  out.push({ k: 'end', p: src.length });
  return out;
}

export function parse(src: string): Node {
  const toks = tokenize(src);
  let i = 0;
  const peek = () => toks[i];
  const isOp = (v: string) => { const t = peek(); return t.k === 'op' && t.v === v; };
  const expect = (v: string) => { if (!isOp(v)) throw new ExprError(`Expected “${v}”`, peek().p); i++; };

  const cmp = (): Node => {
    const a = add();
    const t = peek();
    if (t.k === 'op' && ['<', '>', '<=', '>=', '==', '!='].includes(t.v)) {
      i++;
      return { t: 'cmp', op: t.v as '<', a, b: add() };
    }
    return a;
  };
  const add = (): Node => {
    let a = mul();
    while (isOp('+') || isOp('-')) { const op = (toks[i++] as { v: string }).v as '+'; a = { t: 'bin', op, a, b: mul() }; }
    return a;
  };
  const mul = (): Node => {
    let a = unary();
    while (isOp('*') || isOp('/')) { const op = (toks[i++] as { v: string }).v as '*'; a = { t: 'bin', op, a, b: unary() }; }
    return a;
  };
  const unary = (): Node => {
    if (isOp('-')) { i++; return { t: 'neg', a: unary() }; }
    if (isOp('+')) { i++; return unary(); }
    return power();
  };
  const power = (): Node => {
    const a = atom();
    if (isOp('^')) { i++; return { t: 'bin', op: '^', a, b: unary() }; }
    return a;
  };
  const atom = (): Node => {
    const t = peek();
    if (t.k === 'num') { i++; return { t: 'num', v: t.v }; }
    if (t.k === 'op' && t.v === '(') { i++; const e = cmp(); expect(')'); return e; }
    if (t.k === 'id') {
      i++;
      if (t.v === 'x') return { t: 'x' };
      if (t.v === 'pi') return { t: 'num', v: Math.PI };
      if (t.v === 'e' && !isOp('(')) return { t: 'num', v: Math.E };
      if (t.v in FNS) {
        const name = t.v as FnName;
        expect('(');
        const args: Node[] = [cmp()];
        while (isOp(',')) { i++; args.push(cmp()); }
        expect(')');
        if (args.length !== FNS[name]) throw new ExprError(`${name}() takes ${FNS[name]} argument${FNS[name] > 1 ? 's' : ''}`, t.p);
        return { t: 'fn', name, args };
      }
      throw new ExprError(`Unknown name “${t.v}” (the variable is x)`, t.p);
    }
    if (t.k === 'end') throw new ExprError('The formula ends too early', t.p);
    throw new ExprError(`Unexpected “${t.v}”`, t.p);
  };

  const e = cmp();
  if (peek().k !== 'end') throw new ExprError(`Unexpected “${(peek() as { v: string }).v}”`, peek().p);
  return e;
}

const intPow = (b: Node): number | null => (b.t === 'num' && Number.isInteger(b.v) && Math.abs(b.v) <= 8 ? b.v : b.t === 'neg' && b.a.t === 'num' && Number.isInteger(b.a.v) && b.a.v <= 8 ? -b.a.v : null);

/** Compiles to a closure tree (no eval, so it works under any content security policy). */
export function toJs(n: Node): (x: number) => number {
  switch (n.t) {
    case 'num': { const v = n.v; return () => v; }
    case 'x': return (x) => x;
    case 'neg': { const a = toJs(n.a); return (x) => -a(x); }
    case 'cmp': {
      const a = toJs(n.a), b = toJs(n.b);
      switch (n.op) {
        case '<': return (x) => (a(x) < b(x) ? 1 : 0);
        case '>': return (x) => (a(x) > b(x) ? 1 : 0);
        case '<=': return (x) => (a(x) <= b(x) ? 1 : 0);
        case '>=': return (x) => (a(x) >= b(x) ? 1 : 0);
        case '==': return (x) => (Math.abs(a(x) - b(x)) < 1e-4 ? 1 : 0);
        case '!=': return (x) => (Math.abs(a(x) - b(x)) < 1e-4 ? 0 : 1);
      }
      break;
    }
    case 'bin': {
      const a = toJs(n.a), b = toJs(n.b);
      switch (n.op) {
        case '+': return (x) => a(x) + b(x);
        case '-': return (x) => a(x) - b(x);
        case '*': return (x) => a(x) * b(x);
        case '/': return (x) => a(x) / b(x);
        case '^': {
          const k = intPow(n.b);
          if (k !== null) return (x) => { const v = a(x); let r = 1; for (let i = 0; i < Math.abs(k); i++) r *= v; return k < 0 ? 1 / r : r; };
          return (x) => Math.pow(a(x), b(x));
        }
      }
      break;
    }
    case 'fn': {
      const f = n.args.map(toJs);
      const [p, q, r] = f;
      switch (n.name) {
        case 'abs': return (x) => Math.abs(p(x));
        case 'exp': return (x) => Math.exp(p(x));
        case 'sqrt': return (x) => Math.sqrt(p(x));
        case 'sin': return (x) => Math.sin(p(x));
        case 'cos': return (x) => Math.cos(p(x));
        case 'tan': return (x) => Math.tan(p(x));
        case 'tanh': return (x) => Math.tanh(p(x));
        case 'log': return (x) => Math.log(p(x));
        case 'floor': return (x) => Math.floor(p(x));
        case 'sign': return (x) => Math.sign(p(x));
        case 'sigmoid': return (x) => 1 / (1 + Math.exp(-p(x)));
        case 'min': return (x) => Math.min(p(x), q(x));
        case 'max': return (x) => Math.max(p(x), q(x));
        case 'pow': return (x) => Math.pow(p(x), q(x));
        case 'step': return (x) => (q(x) >= p(x) ? 1 : 0);
        case 'clamp': return (x) => Math.min(r(x), Math.max(q(x), p(x)));
        case 'gauss': return (x) => { const d = (p(x) - q(x)) / r(x); return Math.exp(-0.5 * d * d); };
      }
    }
  }
  throw new Error('unreachable');
}

const lit = (v: number) => {
  if (!Number.isFinite(v)) return v > 0 ? '1e30' : v < 0 ? '-1e30' : '0.0';
  const s = String(v);
  return /[.e]/.test(s) ? s : s + '.0';
};

/** WGSL expression for the same function, in terms of a variable named `x`. */
export function toWgsl(n: Node): string {
  switch (n.t) {
    case 'num': return lit(n.v);
    case 'x': return 'x';
    case 'neg': return `(-${toWgsl(n.a)})`;
    case 'cmp': {
      const a = toWgsl(n.a), b = toWgsl(n.b);
      if (n.op === '==') return `select(0.0, 1.0, abs(${a} - ${b}) < 1e-4)`;
      if (n.op === '!=') return `select(1.0, 0.0, abs(${a} - ${b}) < 1e-4)`;
      return `select(0.0, 1.0, ${a} ${n.op} ${b})`;
    }
    case 'bin': {
      const a = toWgsl(n.a), b = toWgsl(n.b);
      if (n.op === '^') {
        const k = intPow(n.b);
        if (k !== null) return k === 0 ? '1.0' : `ipow(${a}, ${k})`;
        return `pow(${a}, ${b})`;
      }
      return `(${a} ${n.op} ${b})`;
    }
    case 'fn': {
      const a = n.args.map(toWgsl);
      switch (n.name) {
        case 'sigmoid': return `(1.0 / (1.0 + exp(-(${a[0]}))))`;
        case 'gauss': return `gauss(${a[0]}, ${a[1]}, ${a[2]})`;
        case 'clamp': return `min(${a[2]}, max(${a[1]}, ${a[0]}))`;
        default: return `${n.name}(${a.join(', ')})`;
      }
    }
  }
}

/** Helper functions the generated WGSL relies on. */
export const WGSL_HELPERS = /* wgsl */ `
fn ipow(v: f32, k: i32) -> f32 {
  var r = 1.0;
  for (var i = 0; i < abs(k); i++) { r = r * v; }
  return select(r, 1.0 / r, k < 0);
}
fn gauss(v: f32, m: f32, s: f32) -> f32 { let d = (v - m) / s; return exp(-0.5 * d * d); }
`;

export interface Compiled { src: string; fn: (x: number) => number; wgsl: string }

export function compile(src: string): Compiled {
  const tree = parse(src);
  return { src, fn: toJs(tree), wgsl: toWgsl(tree) };
}
