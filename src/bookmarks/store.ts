export interface Bookmark {
  id: string;
  /** Category id, e.g. "eca" or "hypergraph". */
  category: string;
  title: string;
  /** Query string that fully reproduces the run. */
  query: string;
  note?: string;
  /** Small PNG data URL preview. */
  thumb?: string;
  created: number;
}

const KEY = 'nks-explorer.bookmarks.v1';
const listeners = new Set<() => void>();

export function loadBookmarks(): Bookmark[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as Bookmark[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function save(list: Bookmark[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch (e) {
    console.warn('Could not save bookmarks', e);
  }
  listeners.forEach((fn) => fn());
}

export function addBookmark(b: Omit<Bookmark, 'id' | 'created'>): Bookmark {
  const full: Bookmark = { ...b, id: Math.random().toString(36).slice(2, 10), created: Date.now() };
  save([full, ...loadBookmarks()]);
  return full;
}

export function updateBookmark(id: string, patch: Partial<Bookmark>): void {
  save(loadBookmarks().map((b) => (b.id === id ? { ...b, ...patch } : b)));
}

export function removeBookmark(id: string): void {
  save(loadBookmarks().filter((b) => b.id !== id));
}

export function importBookmarks(json: string): number {
  const incoming = JSON.parse(json) as Bookmark[];
  if (!Array.isArray(incoming)) throw new Error('Expected a JSON array of bookmarks');
  const existing = loadBookmarks();
  const ids = new Set(existing.map((b) => b.id));
  const fresh = incoming.filter((b) => b && typeof b.category === 'string' && typeof b.query === 'string' && !ids.has(b.id));
  save([...fresh, ...existing]);
  return fresh.length;
}

export function onBookmarksChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Downscales a canvas to a small PNG for bookmark previews. */
export function thumbnail(src: HTMLCanvasElement, maxW = 160, maxH = 100): string | undefined {
  try {
    const s = Math.min(maxW / src.width, maxH / src.height, 1);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(src.width * s));
    c.height = Math.max(1, Math.round(src.height * s));
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingEnabled = s < 1;
    ctx.drawImage(src, 0, 0, c.width, c.height);
    return c.toDataURL('image/png');
  } catch {
    return undefined;
  }
}
