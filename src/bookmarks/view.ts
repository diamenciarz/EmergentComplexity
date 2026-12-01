import { category } from '../categories/registry';
import { h, toast } from '../ui/dom';
import { Bookmark, importBookmarks, loadBookmarks, onBookmarksChange, removeBookmark, updateBookmark } from './store';

export function mountBookmarks(root: HTMLElement): () => void {
  const list = h('div', { class: 'bookmarks' });
  const fileInput = h('input', { type: 'file', accept: 'application/json', hidden: true });
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    if (!f) return;
    try { toast(`Imported ${importBookmarks(await f.text())} bookmarks`); } catch (e) { toast(`Import failed: ${(e as Error).message}`); }
    fileInput.value = '';
  });

  const exportAll = () => {
    const blob = new Blob([JSON.stringify(loadBookmarks(), null, 2)], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: 'emergent-complexity-bookmarks.json' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const card = (b: Bookmark) => {
    const cat = category(b.category);
    const open = `#/${b.category}?${b.query}`;
    const replay = `#/${b.category}?${b.query}&play=1`;
    const titleEl = h('h3', { contentEditable: 'true', spellcheck: false, title: 'Click to rename' }, b.title);
    titleEl.addEventListener('blur', () => { const t = titleEl.textContent?.trim(); if (t && t !== b.title) updateBookmark(b.id, { title: t }); });
    titleEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); titleEl.blur(); } });
    const note = h('textarea', { rows: 2, placeholder: 'Notes…', value: b.note ?? '' });
    note.addEventListener('change', () => updateBookmark(b.id, { note: note.value }));
    return h('article', { class: 'bm' },
      h('a', { href: replay, class: 'bm-thumb', title: 'Replay from the start' }, b.thumb ? h('img', { src: b.thumb, alt: '' }) : h('div', { class: 'bm-noimg' }, '▶')),
      h('div', { class: 'bm-body' },
        titleEl,
        h('div', { class: 'muted' }, `${cat?.name ?? b.category} · ${new Date(b.created).toLocaleString()}`),
        h('code', { class: 'bm-query' }, decodeURIComponent(b.query.replace(/\+/g, ' '))),
        note,
        h('div', { class: 'row' },
          h('a', { class: 'btn primary', href: replay }, '▶ Replay'),
          h('a', { class: 'btn', href: open }, 'Open'),
          h('button', { class: 'btn danger', onclick: () => { if (confirm(`Delete “${b.title}”?`)) removeBookmark(b.id); } }, 'Delete'))));
  };

  const render = () => {
    const all = loadBookmarks();
    list.replaceChildren(...(all.length ? all.map(card) : [h('p', { class: 'empty' }, 'No bookmarks yet. Press ★ Bookmark in any explorer to save the rule and initial condition you are looking at.')]));
  };

  root.append(h('div', { class: 'gallery-page' },
    h('div', { class: 'toolbar' },
      h('h2', {}, 'Bookmarks'),
      h('button', { class: 'btn', onclick: exportAll }, 'Export JSON'),
      h('button', { class: 'btn', onclick: () => fileInput.click() }, 'Import JSON'),
      fileInput,
      h('span', { class: 'muted' }, 'Saved in this browser. Export to move them elsewhere.')),
    list));
  render();
  return onBookmarksChange(render);
}
