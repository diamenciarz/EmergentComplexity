import text from '../CHANGELOG.md?raw';
import pkgRaw from '../package.json?raw';
import { describe, expect, it } from 'vitest';
import { compareVersions, parseChangelog, releasesSince } from '../src/desktop/changelog';

const releases = parseChangelog(text);
const pkg = JSON.parse(pkgRaw) as { version: string };

describe('CHANGELOG.md', () => {
  it('has a section for the version in package.json, at the top', () => {
    expect(releases[0]?.version, `Add a "## ${pkg.version} · YYYY-MM-DD · Title" section with "- " lines at the top of CHANGELOG.md`).toBe(pkg.version);
  });
  it('lists versions newest first, each once, each with at least one item', () => {
    for (let i = 1; i < releases.length; i++) expect(compareVersions(releases[i - 1].version, releases[i].version), `${releases[i - 1].version} before ${releases[i].version}`).toBe(1);
    for (const r of releases) expect(r.items.length, r.version).toBeGreaterThan(0);
  });
  it('ignores the example section in the code block', () => {
    expect(releases.some((r) => r.version === '1.2.0')).toBe(false);
  });
});

describe('changelog parsing', () => {
  const sample = '# x\n\n## 0.3.0 · 2026-01-02 · Big one\n- first\n  continued\n- second\n\n## 0.2.0\n- old\n';
  it('reads versions, dates, titles and items', () => {
    expect(parseChangelog(sample)).toEqual([
      { version: '0.3.0', date: '2026-01-02', title: 'Big one', items: ['first continued', 'second'] },
      { version: '0.2.0', date: undefined, title: undefined, items: ['old'] },
    ]);
  });
  it('compares versions numerically and picks what is new since a version', () => {
    expect(compareVersions('0.10.0', '0.9.0')).toBe(1);
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
    expect(releasesSince(parseChangelog(sample), '0.2.0', '0.3.0').map((r) => r.version)).toEqual(['0.3.0']);
  });
});
