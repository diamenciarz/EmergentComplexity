import { describe, expect, it } from 'vitest';
import { runTM, tmLookup, tmNumber, tmRuleCount, tmTable, tmWidths } from '../src/categories/turing/model';
import { classifyHistory, classifyWidths, newExtremes, visitedWidth } from '../src/categories/machines/history';
import { mobileNumber, mobileTable, mobileWidths, runMobile } from '../src/categories/mobile/model';
import { blocksFromNumber, classifyTag, lengthAt, numberFromBlocks, runTag } from '../src/categories/tag/model';
import { classifyRegister, decodeProgram, encodeProgram, parseProgram, programCount, registerSummary, runRegister } from '../src/categories/register/model';

describe('Turing machines', () => {
  it('decodes 596440 as the Wolfram 2,3 prize machine', () => {
    // From wolframscience.com/prizes/tm23: {state, colour} -> {state, colour, offset}
    const want = [[1, 2, 1, 1, -1], [1, 1, 1, 2, -1], [1, 0, 2, 1, 1], [2, 2, 1, 0, 1], [2, 1, 2, 2, 1], [2, 0, 1, 2, -1]];
    expect(tmTable({ s: 2, k: 3, n: 596440 }).map((c) => [c.state, c.read, c.next, c.write, c.move])).toEqual(want);
  });
  it('round-trips rule numbers', () => {
    for (const [s, k] of [[2, 2], [3, 2], [2, 3], [3, 3]]) {
      for (const n of [0, 1, 2506, tmRuleCount(s, k) - 1, Math.floor(tmRuleCount(s, k) / 3)]) expect(tmNumber(s, k, tmTable({ s, k, n }))).toBe(n);
    }
  });
  it('agrees between the history run and the scan', () => {
    for (const n of [2506, 1447, 3546, 1953]) {
      const h = runTM({ s: 2, k: 2, n }, 300);
      expect(tmWidths({ s: 2, k: 2, n }, 300)).toEqual([visitedWidth(h.head, 150), visitedWidth(h.head, 300)]);
    }
  });
  it('classifies the textbook examples', () => {
    expect(classifyHistory(runTM({ s: 2, k: 2, n: 2506 }, 300))).toBe('growing');
    expect(classifyHistory(runTM({ s: 2, k: 2, n: 1447 }, 300))).toBe('steady');
    expect(classifyHistory(runTM({ s: 2, k: 2, n: 3546 }, 300))).toBe('confined');
    expect(classifyWidths(...tmWidths({ s: 2, k: 3, n: 596440 }, 300))).toBe('growing');
  });
  it('writes what the rule says', () => {
    const h = runTM({ s: 2, k: 3, n: 596440 }, 1);
    const L = tmLookup({ s: 2, k: 3, n: 596440 });
    expect(h.writeVal[0]).toBe(L.write[0]); // state 1 reading 0 writes 1 and moves right
    expect(h.writeVal[0]).toBe(1);
    expect(h.head[1]).toBe(1);
    expect(h.state[1]).toBe(2);
  });
  it('compressed view keeps only new extremes', () => {
    const h = runTM({ s: 2, k: 2, n: 2506 }, 400);
    const t = newExtremes(h);
    expect(t[0]).toBe(0);
    expect(t.length).toBe(visitedWidth(h.head, 400));
  });
});

describe('mobile automata', () => {
  it('round-trips numbers for both kinds', () => {
    for (const n of [0, 1587, 65535, 12345]) expect(mobileNumber('simple', mobileTable({ kind: 'simple', n }))).toBe(n);
    for (const n of [0, 123456789, 16 ** 8 - 1]) expect(mobileNumber('extended', mobileTable({ kind: 'extended', n }))).toBe(n);
  });
  it('simple rules leave the neighbours alone', () => {
    for (const c of mobileTable({ kind: 'simple', n: 1587 })) {
      expect(c.out[0]).toBe((c.nbhd >> 2) & 1);
      expect(c.out[2]).toBe(c.nbhd & 1);
    }
  });
  it('history and scan agree', () => {
    for (const spec of [{ kind: 'simple' as const, n: 1587 }, { kind: 'extended' as const, n: 123456789 }]) {
      const h = runMobile(spec, 200);
      expect(mobileWidths(spec, 200)).toEqual([visitedWidth(h.head, 100), visitedWidth(h.head, 200)]);
    }
    expect(classifyHistory(runMobile({ kind: 'simple', n: 1587 }, 400))).toBe('growing');
  });
});

describe('tag systems', () => {
  const post = { kind: 'post' as const, v: 3, blocks: ['00', '1101'] };
  it('follows Post’s 00 / 1101 rule', () => {
    const r = runTag(post, '100100', 2);
    expect(Array.from(r.seq.subarray(r.front[1], r.end[1])).join('')).toBe('1001101');
    expect(Array.from(r.seq.subarray(r.front[2], r.end[2])).join('')).toBe('11011101');
  });
  it('finds the long transient and the long halt', () => {
    const a = runTag(post, '100'.repeat(8), 2000, 4e6, true);
    expect([a.outcome, a.repeatAt, a.period]).toEqual(['repeats', 853, 6]);
    const b = runTag(post, '100'.repeat(14), 50000);
    expect([b.outcome, b.steps]).toEqual(['halts', 37910]);
    expect(classifyTag(b)).toBe('halts');
  });
  it('runs cyclic tag systems', () => {
    const r = runTag({ kind: 'cyclic', v: 1, blocks: ['011', '10', '101'] }, '1', 3);
    // step 0 removes 1, appends 011; step 1 removes 0; step 2 removes 1, appends 101
    expect(Array.from(r.seq.subarray(r.front[3], r.end[3])).join('')).toBe('1101');
    expect(lengthAt(r, 3)).toBe(4);
  });
  it('numbers the enumerated blocks', () => {
    expect(blocksFromNumber(0, 2, 3)).toEqual(['', '']);
    expect(numberFromBlocks(['', '0'], 3)).toBe(1);
    expect(blocksFromNumber(numberFromBlocks(['01', '011'], 3)!, 2, 3)).toEqual(['01', '011']);
  });
});

describe('register machines', () => {
  it('round-trips programs and parses text', () => {
    for (const L of [1, 3, 5, 8]) for (const n of [0, programCount(L) - 1, Math.floor(programCount(L) / 7)]) expect(encodeProgram(decodeProgram(n, L))).toBe(n);
    expect(parseProgram('I1 D2,1 I2 D1,3')).toEqual(decodeProgram(614, 4));
  });
  it('implements decrement-and-jump', () => {
    const r = runRegister([{ op: 'D', r: 1, j: 2 }, { op: 'I', r: 2 }], 6, [2, 0]);
    // D1 (2>0) -> 1, jump to 2; I2 -> 1; wrap to 1; D1 -> 0, jump 2; I2 -> 2; D1 at zero -> next
    expect(Array.from(r.regs.subarray(0, 14))).toEqual([2, 0, 1, 0, 1, 1, 0, 1, 0, 2, 0, 2, 0, 3]);
  });
  it('the fast summary matches the full run', () => {
    for (let n = 0; n < 10000; n += 37) {
      expect(registerSummary(n, 4, 400), String(n)).toBe(classifyRegister(runRegister(decodeProgram(n, 4), 400)));
    }
  });
});
