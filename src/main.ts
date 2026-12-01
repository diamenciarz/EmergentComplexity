import './style.css';
import { CATEGORIES, category } from './categories/registry';
import { mountBookmarks } from './bookmarks/view';
import { loadBookmarks, onBookmarksChange } from './bookmarks/store';
import { currentRoute, href } from './router';
import { h } from './ui/dom';
import { mountGpuPage } from './gpu/view';
import { getDevice } from './gpu/device';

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

function renderNav(): void {
  const route = currentRoute();
  const here = route.path.join('/');
  const link = (path: string, label: string, cls = '') => h('a', { href: href(path), class: `${cls} ${here === path ? 'active' : ''}` }, label);
  const count = loadBookmarks().length;
  nav.replaceChildren(
    h('a', { href: '#/', class: 'brand' }, h('span', { class: 'logo' }, '▦'), h('span', {}, 'Simple Programs')),
    h('div', { class: 'nav-group' }, 'Programs'),
    ...CATEGORIES.filter((c) => c.status === 'ready').map((c) =>
      h('div', { class: 'nav-cat' }, link(c.id, c.name), link(`${c.id}/gallery`, 'Browse rules', 'sub'))),
    h('div', { class: 'nav-group' }, 'Library'),
    link('bookmarks', `★ Bookmarks${count ? ` (${count})` : ''}`),
    h('div', { class: 'nav-spacer' }),
    gpuBadge,
    h('button', { class: 'btn ghost', onclick: toggleTheme, title: 'Toggle light/dark' }, 'Light / dark'),
  );
}

function home(root: HTMLElement): void {
  root.append(h('div', { class: 'home' },
    h('header', { class: 'hero' },
      h('h1', {}, 'An index of simple programs'),
      h('p', {}, 'Pick a kind of program, choose a rule and an initial condition, and watch what happens. Browse whole rule spaces to see the range of behaviour, and bookmark anything worth coming back to. Inspired by ',
        h('a', { href: 'https://www.wolframscience.com/nks/', target: '_blank', rel: 'noopener' }, 'A New Kind of Science'), ' and the ',
        h('a', { href: 'https://www.wolframphysics.org/', target: '_blank', rel: 'noopener' }, 'Wolfram Physics Project'), '.')),
    h('div', { class: 'cards' }, CATEGORIES.map((c) => {
      const body = [
        h('div', { class: 'card-top' }, h('h2', {}, c.name), c.status === 'planned' ? h('span', { class: 'tag' }, 'planned') : null),
        h('p', {}, c.blurb),
        c.space ? h('small', { class: 'muted' }, c.space) : null,
      ];
      return c.status === 'ready'
        ? h('div', { class: 'card' }, ...body, h('div', { class: 'row' }, h('a', { class: 'btn primary', href: href(c.id) }, 'Explore'), h('a', { class: 'btn', href: href(`${c.id}/gallery`) }, 'Browse rules')))
        : h('div', { class: 'card planned' }, ...body);
    }))));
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
  if (first === 'gpu') { cleanup = mountGpuPage(main); return; }
  const cat = category(first);
  if (cat?.mount) { cleanup = cat.mount(main, route); return; }
  main.append(h('div', { class: 'home' }, h('h1', {}, 'Not found'), h('p', {}, h('a', { href: '#/' }, 'Back to the index'))));
}

applyTheme();
app.append(nav, main);
window.addEventListener('hashchange', render);
onBookmarksChange(renderNav);
render();
