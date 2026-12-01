export interface Route {
  path: string[];
  query: URLSearchParams;
}

export function currentRoute(): Route {
  const raw = location.hash.replace(/^#\/?/, '');
  const [p, q = ''] = raw.split('?');
  return { path: p.split('/').filter(Boolean), query: new URLSearchParams(q) };
}

export function href(path: string, query?: URLSearchParams | Record<string, string | number>): string {
  const qs = query instanceof URLSearchParams ? query.toString() : query ? new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)])).toString() : '';
  return `#/${path}${qs ? '?' + qs : ''}`;
}

/** Update the URL to reflect view state without triggering a re-render. */
export function replaceQuery(path: string, query: URLSearchParams): void {
  history.replaceState(null, '', href(path, query));
}
