import { describe, expect, it } from 'vitest';
import { compile, ExprError, parse, toJs, toWgsl } from '../src/categories/conv/expr';
import {
  ConvSim, decodeCells, growth, LENIA_DEFAULTS, leniaFromQuery, leniaInit, leniaKernel, leniaRule, leniaToQuery, NEURAL_PRESETS,
  neuralFromQuery, neuralInit, neuralRule, neuralToQuery, parseRings, Rule,
} from '../src/categories/conv/model';
import { CREATURES } from '../src/categories/conv/creatures';
import { GLOSSARY } from '../src/learn/glossary';
import { TOPICS } from '../src/learn/topics';

describe('activation formulas', () => {
  it('evaluate like ordinary maths', () => {
    expect(compile('1 - 2^(-0.6*x^2)').fn(0)).toBeCloseTo(0);
    expect(compile('1 - 2^(-0.6*x^2)').fn(1)).toBeCloseTo(1 - 2 ** -0.6);
    expect(compile('-x^2').fn(3)).toBe(-9); // unary minus binds looser than ^
    expect(compile('2^3^2').fn(0)).toBe(512); // ^ is right-associative
    expect(compile('abs(1.2*x)').fn(-2)).toBeCloseTo(2.4);
    expect(compile('gauss(x, 0.5, 0.1)').fn(0.5)).toBe(1);
    expect(compile('max(x, 0.25) + min(1, 2) * pi').fn(0)).toBeCloseTo(0.25 + Math.PI);
    expect(compile('x ** 2').fn(3)).toBe(9);
  });
  it('comparisons give 1 or 0, so Life is a sum of three tests', () => {
    const life = compile('(x == 3) + (x == 11) + (x == 12)').fn;
    expect([0, 2, 3, 4, 9, 10, 11, 12, 13].map(life)).toEqual([0, 0, 1, 0, 0, 0, 1, 1, 0]);
  });
  it('reject junk with a position', () => {
    expect(() => parse('x +')).toThrow(ExprError);
    expect(() => parse('y * 2')).toThrow(/Unknown name/);
    expect(() => parse('abs(x, 2)')).toThrow(/takes 1 argument/);
    expect(() => parse('x; alert(1)')).toThrow(ExprError);
    try { parse('x + $'); } catch (e) { expect((e as ExprError).pos).toBe(4); }
  });
  it('turn into WGSL with float literals and helpers', () => {
    expect(toWgsl(parse('1 - 2^(-0.6*x^2)'))).toBe('(1.0 - pow(2.0, ((-0.6) * ipow(x, 2))))');
    expect(toWgsl(parse('x == 3'))).toBe('select(0.0, 1.0, abs(x - 3.0) < 1e-4)');
    expect(toWgsl(parse('sigmoid(x)'))).toContain('exp(');
  });
  it('every preset formula compiles', () => {
    for (const p of NEURAL_PRESETS) expect(() => toJs(parse(p.act)), p.name).not.toThrow();
  });
});

/** Plain Game of Life for comparison. */
function lifeStep(a: Float32Array, n: number): Float32Array {
  const out = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let c = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (i || j) c += a[((y + j + n) % n) * n + ((x + i + n) % n)];
    const alive = a[y * n + x] === 1;
    out[y * n + x] = c === 3 || (alive && c === 2) ? 1 : 0;
  }
  return out;
}

describe('convolution automata', () => {
  it('the Game of Life preset is exactly Life', () => {
    const life = NEURAL_PRESETS.find((p) => p.name === 'Game of Life')!;
    const n = 40;
    const sim = new ConvSim(n, neuralRule(life));
    neuralInit(sim.a, n, { init: 'binary', density: 0.35, seed: 11 });
    let ref: Float32Array = sim.a.slice();
    for (let s = 0; s < 30; s++) {
      sim.step();
      ref = lifeStep(ref, n);
      expect(Array.from(sim.a)).toEqual(Array.from(ref));
    }
  });
  it('clamps to [0, 1] and turns NaN into 0', () => {
    const sim = new ConvSim(8, neuralRule({ kernel: [0, 0, 0, 0, 1, 0, 0, 0, 0], act: 'sqrt(x - 0.5) * 10' }));
    sim.a.fill(0.2);
    sim.a[0] = 0.9;
    sim.step();
    expect(sim.a[0]).toBe(1);
    expect(sim.a[1]).toBe(0);
  });
  it('the FFT path agrees with direct summation', () => {
    const n = 32;
    const big = leniaKernel(5, [0.5, 1]);
    const rule: Rule = { mode: 'lenia', taps: big.taps, dt: 0.1, mu: 0.15, sigma: 0.02 };
    const fast = new ConvSim(n, rule); // > 40 taps on a power-of-two grid: goes through the FFT
    for (let i = 0; i < n * n; i++) fast.a[i] = ((i * 2654435761) % 1000) / 1000;
    const u = fast.convolve();
    const { dx, dy, w } = big.taps;
    for (const p of [0, 37, 500, n * n - 1]) {
      const x = p % n, y = Math.floor(p / n);
      let s = 0;
      for (let t = 0; t < w.length; t++) s += w[t] * fast.a[((y + dy[t] + n) % n) * n + ((x + dx[t] + n) % n)];
      expect(u[p]).toBeCloseTo(s, 4);
    }
  });
});

describe('Lenia', () => {
  it('kernel is a normalised ring, empty in the middle', () => {
    const k = leniaKernel(13, [1]);
    expect(k.grid.reduce((s, v) => s + v, 0)).toBeCloseTo(1, 5);
    expect(k.grid[13 * k.size + 13]).toBe(0);
    expect(k.grid[13 * k.size + 13 + 6]).toBeGreaterThan(k.grid[13 * k.size + 13 + 2]);
  });
  it('growth peaks at μ', () => {
    expect(growth(0.15, 0.15, 0.015)).toBe(1);
    expect(growth(0.5, 0.15, 0.015)).toBeCloseTo(-1);
  });
  it('parses ring heights', () => {
    expect(parseRings('1/2,1,2/3')).toEqual([0.5, 1, 2 / 3]);
    expect(parseRings('2')).toBeNull();
    expect(parseRings('a')).toBeNull();
  });
  it('decodes every creature into a rectangle of values in [0, 1]', () => {
    for (const c of CREATURES) {
      const cells = decodeCells(c.cells);
      expect(cells.length, c.id).toBeGreaterThan(5);
      expect(new Set(cells.map((r) => r.length)).size, c.id).toBe(1);
      expect(cells.flat().every((v) => v >= 0 && v <= 1), c.id).toBe(true);
      expect(Math.max(...cells.flat()), c.id).toBeGreaterThan(0.9);
    }
  });
  it('an Orbium keeps its size while it moves', () => {
    const p = leniaFromQuery(new URLSearchParams({ init: 'orbium' }));
    const n = 64;
    const sim = new ConvSim(n, leniaRule(p));
    leniaInit(sim.a, n, p);
    for (let s = 0; s < 50; s++) sim.step();
    const m0 = sim.mass(), a0 = sim.a.slice();
    for (let s = 0; s < 150; s++) sim.step();
    expect(sim.mass() / m0).toBeGreaterThan(0.9);
    expect(sim.mass() / m0).toBeLessThan(1.1);
    let diff = 0;
    for (let i = 0; i < a0.length; i++) diff += Math.abs(a0[i] - sim.a[i]);
    expect(diff / (m0 * n * n)).toBeGreaterThan(0.5); // it went somewhere
  });
});

describe('parameters', () => {
  it('neural settings round-trip through the URL', () => {
    const p = neuralFromQuery(new URLSearchParams({ k: '1,-2,3,-4,5,-6,7,-8,0.125', a: 'tanh(x) + 0.1', init: 'binary', d: '0.4', seed: '42', n: '128', cm: 'magma' }));
    expect(neuralFromQuery(neuralToQuery(p))).toEqual(p);
    expect(p.kernel[8]).toBe(0.125);
  });
  it('a bad formula in a link falls back to the default', () => {
    expect(neuralFromQuery(new URLSearchParams({ a: 'alert(1)' })).act).toBe(NEURAL_PRESETS[0].act);
  });
  it('Lenia settings round-trip, and a creature link brings its rule', () => {
    const p = leniaFromQuery(new URLSearchParams({ init: 'hydrogeminium', c: '3', seed: '9' }));
    expect(p.rings).toBe('1/2,1,2/3');
    expect(p.R).toBe(18);
    expect(leniaFromQuery(leniaToQuery(p))).toEqual(p);
    expect(leniaFromQuery(new URLSearchParams()).init).toBe(LENIA_DEFAULTS.init);
  });
});

describe('learn content', () => {
  it('convolution and Lenia pages link only to existing glossary terms', () => {
    const ids = new Set(GLOSSARY.map((g) => g.id));
    for (const t of TOPICS.filter((x) => x.id === 'convolution' || x.id === 'lenia')) {
      const text = JSON.stringify(t.blocks);
      for (const m of text.matchAll(/\[\[([^\]|]+)/g)) expect(ids, `${t.id} → ${m[1]}`).toContain(m[1]);
    }
  });
});
