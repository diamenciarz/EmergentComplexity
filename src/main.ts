import './style.css';
import { category } from './categories/registry';
import { conceptPage, home, navTree, subjectPage } from './home';
import { mountLearn } from './learn/view';
import { mountBookmarks } from './bookmarks/view';
import { loadBookmarks, onBookmarksChange } from './bookmarks/store';
import { currentRoute, href } from './router';
import { h } from './ui/dom';
import { mountGpuPage } from './gpu/view';
import { mountPlan } from './curriculum/view';
import { onProgressChange } from './curriculum/progress';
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
    h('a', { href: '#/', class: 'brand' }, h('span', { class: 'logo' }, 'S'), h('span', {}, 'Stutorials')),
    link('', '⌂ Index'),
    link('learn', '📖 All lessons'),
    link('plan', '🗺 Learning map'),
    h('div', { class: 'nav-group' }, 'Subjects'),
    ...navTree(here, link),
    h('div', { class: 'nav-group' }, 'Library'),
    link('bookmarks', `★ Bookmarks${count ? ` (${count})` : ''}`),
    link('changelog', `✦ What's new · v${installedVersion}`),
    h('div', { class: 'nav-spacer' }),
    gpuBadge,
    isDesktop() ? h('button', { class: 'btn ghost small', onclick: () => void checkForUpdates(true) }, versionLabel) : '',
    h('button', { class: 'btn ghost', onclick: toggleTheme, title: 'Toggle light/dark' }, 'Light / dark'),
  );
}

function render(): void {
  cleanup?.();
  cleanup = undefined;
  main.replaceChildren();
  renderNav();
  const route = currentRoute();
  const [first] = route.path;
  if (!first) { home(main, route.query); return; }
  if (first === 'subject') { subjectPage(main, route.path[1] ?? '', route.query.get('all') === '1'); return; }
  if (first === 'concept') { conceptPage(main, route.query.get('c') ?? '', route.query.get('from')); return; }
  if (first === 'bookmarks') { cleanup = mountBookmarks(main); return; }
  if (first === 'changelog') { cleanup = mountChangelog(main); return; }
  if (first === 'gpu') { cleanup = mountGpuPage(main); return; }
  if (first === 'plan') { cleanup = mountPlan(main, route); return; }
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
onProgressChange(() => { if (currentRoute().path[0] === 'plan') renderNav(); });
render();
// Desktop app: look for an update shortly after start-up.
if (isDesktop()) setTimeout(() => void checkForUpdates(false), 3000);
