import { describe, expect, it } from 'vitest';
import { axisTicks, fmtTick, labelWidth, niceTicks } from '../src/categories/conv/plot';
import { topicsWithConcept } from '../src/curriculum/concepts';
import { CURRICULUM } from '../src/curriculum/data';
import { readFilters, searchHits, topicPasses } from '../src/home';

describe('plot ticks', () => {
  it('uses round steps', () => {
    expect(niceTicks(0, 400, 12)).toEqual([0, 50, 100, 150, 200, 250, 300, 350, 400]);
    expect(niceTicks(0, 1, 6)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
    expect(niceTicks(-1, 1, 5)).toEqual([-1, -0.5, 0, 0.5, 1]);
  });
  it('never lets x labels overlap, however long they get', () => {
    for (const end of [10, 37, 148, 400, 999, 2500, 12345, 400000]) for (const len of [150, 250, 522]) {
      const ticks = axisTicks(0, end, len);
      expect(ticks.length, `${end} @ ${len}`).toBeGreaterThanOrEqual(2);
      const gap = (len * (ticks[1] - ticks[0])) / end;
      const widest = Math.max(...ticks.map((t) => labelWidth(fmtTick(t))));
      expect(gap, `${end} @ ${len}`).toBeGreaterThanOrEqual(widest);
    }
  });
  it('the register plot from the bug report gets fewer, wider-spaced labels', () => {
    expect(axisTicks(0, 400, 522).length).toBeLessThanOrEqual(12);
  });
});

describe('concepts', () => {
  it('finds topics sharing a concept word for word', () => {
    expect(topicsWithConcept('deflation', 'power-iteration').map((m) => m.topic.id)).toContain('qr-algorithm');
  });
  it('finds a concept inside longer phrases', () => {
    const ids = topicsWithConcept('Bloom filters').map((m) => m.topic.id);
    expect(ids).toContain('probabilistic-ds');
    expect(ids.length).toBeGreaterThan(1);
  });
  it('leaves out the topic it was clicked on', () => {
    for (const t of CURRICULUM.slice(0, 40)) for (const c of t.concepts) expect(topicsWithConcept(c, t.id).some((m) => m.topic.id === t.id)).toBe(false);
  });
});

describe('search filters', () => {
  it('reads and applies filters from the URL', () => {
    const f = readFilters(new URLSearchParams('year=1,2&fit=strong'));
    const hits = searchHits('', f);
    const expected = CURRICULUM.filter((t) => ['1', '2'].includes(t.year) && t.sim === 'strong');
    expect(hits.length).toBe(expected.length);
    expect(expected.every((t) => topicPasses(t, f))).toBe(true);
  });
  it('limits to a subject with in=', () => {
    const all = searchHits('', readFilters(new URLSearchParams('kind=topic'))).length;
    const net = searchHits('', readFilters(new URLSearchParams('kind=topic&in=cs-networks'))).length;
    expect(all).toBe(CURRICULUM.length);
    expect(net).toBeGreaterThan(0);
    expect(net).toBeLessThan(all);
  });
  it('known filter returns only known topics', () => {
    const hits = searchHits('', readFilters(new URLSearchParams('state=known')));
    expect(hits.length).toBe(CURRICULUM.filter((t) => t.status === 'known').length);
  });
});
