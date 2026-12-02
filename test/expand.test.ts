import { describe, expect, it } from 'vitest';
import { fitSize } from '../src/ui/expand';

describe('expand viewer sizing', () => {
  it('fits a wide picture to the width and a tall one to the height', () => {
    expect(fitSize(2, 1000, 800)).toEqual([1000, 500]);
    expect(fitSize(0.5, 1000, 800)).toEqual([400, 800]);
    expect(fitSize(1, 1200, 700)).toEqual([700, 700]);
  });
  it('falls back to the whole box for a bad aspect ratio', () => {
    expect(fitSize(NaN, 300, 200)).toEqual([300, 200]);
  });
});
