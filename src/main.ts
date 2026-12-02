import './style.css';
import { Category, CategoryGroup, category, isGroup, leaves, TREE } from './categories/registry';
import { mountLearn } from './learn/view';
import { mountBookmarks } from './bookmarks/view';
import { loadBookmarks, onBookmarksChange } from './bookmarks/store';
import { currentRoute, href } from './router';
import { h } from './ui/dom';
import { mountGpuPage } from './gpu/view';
import { installExpand } from './ui/expand';
import { BUILD_VERSION, mountChangelog, showWhatsNewIfUpdated } from './desktop/changelog';
import { getDevice } from './gpu/device';
import { appVersion, checkForUpdates, isDesktop } from './desktop/updater';

const app = document.getElementById('app')!;
const nav = h('nav', { class: 'nav' });
const main = h('main', { class: 'main' });
let cleanup: (() => void) | undefined;

function applyTheme(): void {
  let t: string | null = null;
  try { t = localStorage.getItem('nks-explorer.theme'); } catch { /* ignore */ }
  if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
}

function toggleTheme(): void {
  const dark = document.documentElement.dataset.theme === 'dark' || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches);
  try { localStorage.setItem('nks-explorer.theme', dark ? 'light' : 'dark'); } catch { /* ignore */ }
  applyTheme();
  window.dispatchEvent(new Event('themechange'));
}

const gpuBadge = h('a', { href: '#/gpu', class: 'gpu-badge off', title: 'GPU status' }, 'Checking GPU…');
void getDevice().then((d) => {
  gpuBadge.textContent = d ? 'WebGPU on' : 'CPU mode';
  gpuBadge.className = `gpu-badge ${d ? 'on' : 'off'}`;
});

let versionLabel = 'Check for updates';
let installedVersion = BUILD_VERSION;
void appVersion().then((v) => { if (v) { installedVersion = v; versionLabel = `v${v} · Check for updates`; renderNav(); } });

function renderNav(): void {
  const route = currentRoute();
  const here = route.path.join('/');
  const link = (path: string, label: string, cls = '') => h('a', { href: href(path), class: `${cls} ${here === path ? 'active' : ''}` }, label);
  const count = loadBookmarks().length;
  nav.replaceChildren(
    h('a', { href: '#/', class: 'brand' }, h('span', { class: 'logo' }, '▦'), h('span', {}, 'Simple Programs')),
    link('learn', '📖 Learn', here.startsWith('learn') ? 'active' : ''),
    ...TREE.flatMap((g) => navGroup(g, 0, link)),
    h('div', { class: 'nav-group' }, 'Library'),
    link('bookmarks', `★ Bookmarks${count ? ` (${count})` : ''}`),
    link('changelog', `✦ What's new · v${installedVersion}`),
    h('div', { class: 'nav-spacer' }),
    gpuBadge,
    isDesktop() ? h('button', { class: 'btn ghost small', onclick: () => void checkForUpdates(true) }, versionLabel) : '',
    h('button', { class: 'btn ghost', onclick: toggleTheme, title: 'Toggle light/dark' }, 'Light / dark'),
  );
}

type LinkFn = (path: string, label: string, cls?: string) => HTMLElement;

/** Nav entries for a group: its heading, then ready categories and sub-groups that contain any. */
function navGroup(g: CategoryGroup, depth: number, link: LinkFn): HTMLElement[] {
  const ready = leaves(g).some((id) => category(id)?.status === 'ready');
  if (!ready) return [];
  const out: HTMLElement[] = [h('div', { class: depth === 0 ? 'nav-group' : 'nav-subgroup' }, g.name)];
  for (const c of g.children) {
    if (isGroup(c)) { out.push(...navGroup(c, depth + 1, link)); continue; }
    const cat = category(c);
    if (cat?.status === 'ready') out.push(h('div', { class: 'nav-cat' }, link(cat.id, shortName(cat)), cat.gallery === false ? null : link(`${cat.id}/gallery`, 'Browse rules', 'sub')));
  }
  return out;
}

function shortName(c: Category): string {
  return c.name.replace(/ cellular automata$/, '').replace(/^./, (x) => x.toUpperCase());
}

function card(c: Category): HTMLElement {
  const body = [
    h('div', { class: 'card-top' }, h('h2', {}, c.name), c.status === 'planned' ? h('span', { class: 'tag' }, 'planned') : null),
    h('p', {}, c.blurb),
    c.space ? h('small', { class: 'muted' }, c.space) : null,
  ];
  return c.status === 'ready'
    ? h('div', { class: 'card' }, ...body, h('div', { class: 'row' },
        h('a', { class: 'btn primary', href: href(c.id) }, c.action ?? 'Explore'),
        c.gallery === false ? null : h('a', { class: 'btn', href: href(`${c.id}/gallery`) }, 'Browse rules'),
        c.learn ? h('a', { class: 'btn ghost', href: `#/learn/${c.learn}` }, 'Learn') : null))
    : h('div', { class: 'card planned' }, ...body);
}

function homeGroup(g: CategoryGroup, depth: number): HTMLElement {
  const direct = g.children.filter((c): c is string => !isGroup(c)).map((id) => category(id)).filter((c): c is Category => !!c);
  return h('section', { class: `home-group depth-${depth}` },
    h(depth === 0 ? 'h2' : 'h3', { class: 'group-title' }, g.name),
    h('p', { class: 'muted group-blurb' }, g.blurb),
    direct.length ? h('div', { class: 'cards' }, direct.map(card)) : null,
    ...g.children.filter(isGroup).map((sub) => homeGroup(sub, depth + 1)));
}

function home(root: HTMLElement): void {
  root.append(h('div', { class: 'home' },
    h('header', { class: 'hero' },
      h('h1', {}, 'An index of simple programs'),
      h('p', {}, 'Pick a kind of program, choose a rule and an initial condition, and watch what happens. Browse whole rule spaces to see the range of behaviour, and bookmark anything worth coming back to. Inspired by ',
        h('a', { href: 'https://www.wolframscience.com/nks/', target: '_blank', rel: 'noopener' }, 'A New Kind of Science'), ' and the ',
        h('a', { href: 'https://www.wolframphysics.org/', target: '_blank', rel: 'noopener' }, 'Wolfram Physics Project'), '.'),
      h('div', { class: 'callout' },
        h('strong', {}, 'New here? '), 'Start with ', h('a', { href: '#/learn/simple-programs' }, 'What is a simple program?'),
        ', build your own rule in ', h('a', { href: '#/learn/eca' }, 'Rule numbers'), ', or look anything up in the ', h('a', { href: '#/learn/glossary' }, 'glossary'), '. Curious how games and graphics work? See ', h('a', { href: '#/learn/cluster-lod' }, 'how Nanite draws huge meshes'), ' or ', h('a', { href: '#/learn/ccd' }, 'why bullets pass through walls'), '.')),
    ...TREE.map((g) => homeGroup(g, 0))));
}

function render(): void {
  cleanup?.();
  cleanup = undefined;
  main.replaceChildren();
  renderNav();
  const route = currentRoute();
  const [first] = route.path;
  if (!first) { home(main); return; }
  if (first === 'bookmarks') { cleanup = mountBookmarks(main); return; }
  if (first === 'changelog') { cleanup = mountChangelog(main); return; }
  if (first === 'gpu') { cleanup = mountGpuPage(main); return; }
  if (first === 'learn') { cleanup = mountLearn(main, route); return; }
  const cat = category(first);
  if (cat?.mount) { cleanup = cat.mount(main, route); return; }
  main.append(h('div', { class: 'home' }, h('h1', {}, 'Not found'), h('p', {}, h('a', { href: '#/' }, 'Back to the index'))));
}

applyTheme();
installExpand();
app.append(nav, main);
showWhatsNewIfUpdated();
window.addEventListener('hashchange', render);
onBookmarksChange(renderNav);
render();
// Desktop app: look for an update shortly after start-up.
if (isDesktop()) setTimeout(() => void checkForUpdates(false), 3000);
