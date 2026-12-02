import { describe, expect, it } from 'vitest';
import { classify } from '../src/categories/ca1d/classify';

const eca = (code: number) => ({ k: 2, r: 1, totalistic: false, code });

describe('behaviour heuristic', () => {
  it('spots uniform rules', () => {
    expect(classify(eca(0))).toBe('uniform');
    expect(classify(eca(254))).toBe('uniform');
    expect(classify(eca(32))).toBe('uniform');
  });
  it('spots repetitive rules, including shifting ones', () => {
    expect(classify(eca(4))).toBe('repetitive');
    expect(classify(eca(108))).toBe('repetitive');
    expect(classify(eca(2))).toBe('repetitive');
    expect(classify(eca(184))).toBe('repetitive');
  });
  it('leaves chaotic and complex rules irregular', () => {
    for (const r of [30, 45, 90, 110, 150]) expect(classify(eca(r))).toBe('irregular');
  });
});
