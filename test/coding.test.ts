import { describe, expect, it } from 'vitest';
import {
  binomial, bscCapacity, h2, hammingBitError, hammingBlockError, hammingDecode, hammingEncode, minDistance,
  repetitionError, shannonHartley, syndrome, wireBytes,
} from '../src/learn/coding';

describe('channel maths', () => {
  it('binary entropy and BSC capacity', () => {
    expect(h2(0.5)).toBeCloseTo(1);
    expect(h2(0)).toBe(0);
    expect(bscCapacity(0.11)).toBeCloseTo(0.5, 2);
    expect(bscCapacity(0.01)).toBeCloseTo(0.919, 3);
  });
  it('binomial sums to one and repetition matches 3p² − 2p³', () => {
    let s = 0;
    for (let k = 0; k <= 1000; k++) s += binomial(1000, k, 0.1);
    expect(s).toBeCloseTo(1, 9);
    const p = 0.1;
    expect(repetitionError(3, p)).toBeCloseTo(3 * p * p - 2 * p ** 3, 12);
    expect(repetitionError(1, p)).toBeCloseTo(p);
  });
  it('Shannon–Hartley', () => {
    expect(shannonHartley(1000, 1)).toBeCloseTo(1000);
    expect(shannonHartley(3100, 10 ** 3.5)).toBeGreaterThan(33600);
  });
});

describe('Hamming(7,4)', () => {
  const words = Array.from({ length: 16 }, (_, m) => hammingEncode([m >> 3 & 1, m >> 2 & 1, m >> 1 & 1, m & 1]));
  it('codewords have zero syndrome and minimum distance 3', () => {
    for (const w of words) expect(syndrome(w)).toBe(0);
    expect(minDistance(words.map((w) => w.join('')))).toBe(3);
  });
  it('corrects every single error, and the syndrome names its position', () => {
    words.forEach((w, m) => {
      for (let pos = 1; pos <= 7; pos++) {
        const r = [...w];
        r[pos - 1] ^= 1;
        expect(syndrome(r)).toBe(pos);
        const d = hammingDecode(r);
        expect(d.data.join('')).toBe(m.toString(2).padStart(4, '0'));
        expect(d.corrected).toEqual(w);
      }
    });
  });
  it('error rates behave like p² for small p', () => {
    expect(hammingBitError(0)).toBe(0);
    expect(hammingBitError(0.001) / 0.001 ** 2).toBeGreaterThan(5);
    expect(hammingBitError(0.001) / 0.001 ** 2).toBeLessThan(12);
    expect(hammingBlockError(0.01)).toBeCloseTo(0.00203, 5);
    expect(hammingBitError(0.5)).toBeCloseTo(0.5);
  });
});

describe('header overhead', () => {
  it('pads tiny frames and leaves 1460 bytes in a full one', () => {
    expect(wireBytes(1).total).toBe(84);
    expect(wireBytes(1460).total).toBe(1538);
  });
});
