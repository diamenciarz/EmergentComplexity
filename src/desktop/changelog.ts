import raw from '../../CHANGELOG.md?raw';
import { h } from '../ui/dom';
import { md } from '../learn/markup';
import { appVersion } from './updater';

/**
 * The in-app version history, read from CHANGELOG.md at build time.
 * Sections look like `## 1.2.0 · 2026-12-24 · Title`, followed by `- ` lines.
 */

export interface Release {
  version: string;
  date?: string;
  title?: string;
  items: string[];
}

export const RELEASES_URL = 'https://github.com/diamenciarz/EmergentComplexity/releases';
/** The first version published as a GitHub release; older ones have no release page. */
const FIRST_RELEASE = '0.2.0';

export function parseChangelog(text: string): Release[] {
  const out: Release[] = [];
  let cur: Release | null = null;
  let inCode = false;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('```')) { inCode = !inCode; continue; }
    if (inCode) continue;
    const head = line.match(/^## +(\d+\.\d+\.\d+)(.*)$/);
    if (head) {
      const [date, ...title] = head[2].split('·').map((s) => s.trim()).filter(Boolean);
      cur = { version: head[1], date: /^\d{4}-\d{2}-\d{2}$/.test(date ?? '') ? date : undefined, title: (/^\d{4}-/.test(date ?? '') ? title : [date, ...title]).filter(Boolean).join(' · ') || undefined, items: [] };
      out.push(cur);
      continue;
    }
    if (!cur) continue;
    const item = line.match(/^[-*] +(.*)$/);
    if (item) cur.items.push(item[1].trim());
    else if (/^\s{2,}\S/.test(line) && cur.items.length) cur.items[cur.items.length - 1] += ' ' + line.trim();
  }
  return out;
}

/** -1, 0 or 1, comparing dotted version numbers. */
export function compareVersions(a: string, b: string): number {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

/** Releases newer than `seen`, up to and including `current`. */
export function releasesSince(list: Release[], seen: string, current: string): Release[] {
  return list.filter((r) => compareVersions(r.version, seen) > 0 && compareVersions(r.version, current) <= 0);
}

export const RELEASES = parseChangelog(raw);
/** The version this build was made from (the newest changelog entry; a test keeps it equal to package.json). */
export const BUILD_VERSION = RELEASES[0]?.version ?? '0.0.0';

function formatDate(d?: string): string {
  if (!d) return '';
  const t = new Date(`${d}T12:00:00Z`);
  return Number.isNaN(t.getTime()) ? d : t.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}

function releaseBlock(r: Release, installed: string): HTMLElement {
  const here = r.version === installed;
  return h('section', { class: `release ${here ? 'current' : ''}`, id: `v${r.version}` },
    h('div', { class: 'release-head' },
      h('h2', {}, `v${r.version}`),
      r.title ? h('span', { class: 'release-title' }, r.title) : '',
      here ? h('span', { class: 'tag installed' }, 'installed') : '',
      h('span', { class: 'focus-spacer' }),
      r.date ? h('span', { class: 'muted small' }, formatDate(r.date)) : '',
      compareVersions(r.version, FIRST_RELEASE) >= 0 ? h('a', { class: 'small', href: `${RELEASES_URL}/tag/v${r.version}`, target: '_blank', rel: 'noopener' }, 'Release page') : ''),
    h('ul', {}, r.items.map((it) => h('li', {}, md(it)))));
}

/** The Version history page. */
export function mountChangelog(root: HTMLElement): () => void {
  const list = h('div', { class: 'releases' });
  const installedLine = h('p', { class: 'muted' });
  const render = (installed: string) => {
    installedLine.replaceChildren('You are running ', h('strong', {}, `v${installed}`), '. ',
      h('a', { href: RELEASES_URL, target: '_blank', rel: 'noopener' }, 'All releases on GitHub'), '.');
    list.replaceChildren(...RELEASES.map((r) => releaseBlock(r, installed)));
  };
  render(BUILD_VERSION);
  void appVersion().then((v) => { if (v && v !== BUILD_VERSION) render(v); });
  root.append(h('div', { class: 'learn changelog' },
    h('header', { class: 'hero' }, h('h1', {}, 'Version history'), installedLine),
    list));
  window.scrollTo(0, 0);
  return () => {};
}

const SEEN_KEY = 'emergent.lastSeenVersion';

/**
 * After an update (or a newer web build), shows what changed since the version
 * this browser or app last ran. The first run just records the version.
 */
export function showWhatsNewIfUpdated(): void {
  let seen: string | null = null;
  try { seen = localStorage.getItem(SEEN_KEY); localStorage.setItem(SEEN_KEY, BUILD_VERSION); } catch { return; }
  if (!seen || compareVersions(BUILD_VERSION, seen) <= 0) return;
  const fresh = releasesSince(RELEASES, seen, BUILD_VERSION);
  if (!fresh.length) return;
  openWhatsNew(fresh, seen);
}

export function openWhatsNew(fresh: Release[], since?: string): void {
  const close = () => { overlay.remove(); window.removeEventListener('keydown', onKey, true); };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
  const overlay = h('div', { class: 'whatsnew-backdrop', onclick: (e: Event) => { if (e.target === overlay) close(); } },
    h('div', { class: 'whatsnew', role: 'dialog', 'aria-modal': 'true' },
      h('div', { class: 'release-head' },
        h('h2', {}, `What's new in v${fresh[0].version}`),
        h('span', { class: 'focus-spacer' }),
        h('button', { class: 'btn ghost', title: 'Close (Esc)', onclick: close }, '✕')),
      since ? h('p', { class: 'muted small' }, `Changes since v${since}, the version you used last.`) : '',
      h('div', { class: 'whatsnew-body' }, fresh.map((r) => h('section', { class: 'release' },
        h('div', { class: 'release-head' }, h('strong', {}, `v${r.version}`), r.title ? h('span', { class: 'release-title' }, r.title) : ''),
        h('ul', {}, r.items.map((it) => h('li', {}, md(it))))))),
      h('div', { class: 'row' },
        h('a', { class: 'btn', href: '#/changelog', onclick: close }, 'Full version history'),
        h('span', { class: 'focus-spacer' }),
        h('button', { class: 'btn primary', onclick: close }, 'Got it'))));
  window.addEventListener('keydown', onKey, true);
  document.body.append(overlay);
}
