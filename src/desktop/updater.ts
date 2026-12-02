import { h, toast } from '../ui/dom';
import { md } from '../learn/markup';

/**
 * In-app updates for the desktop build. In a browser this module does nothing.
 * The Tauri updater fetches latest.json from the newest GitHub release, checks
 * the signature with the public key baked into the app, installs, and restarts.
 */
export function isDesktop(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

let banner: HTMLElement | null = null;

/** The first few bullet points of a release's notes (from CHANGELOG.md), rendered. */
function noteLines(notes: string): HTMLElement[] {
  const bullets = notes.split(/\r?\n/).filter((l) => /^[-*] /.test(l)).slice(0, 4).map((l) => h('div', {}, '• ', ...md(l.slice(2))));
  return bullets.length ? bullets : [h('div', {}, notes.split('\n')[0])];
}

export async function appVersion(): Promise<string | null> {
  if (!isDesktop()) return null;
  const { getVersion } = await import('@tauri-apps/api/app');
  return getVersion();
}

/** Checks for an update; shows a banner if one exists. `manual` also reports "up to date" and errors. */
export async function checkForUpdates(manual = false): Promise<void> {
  if (!isDesktop()) return;
  try {
    const { check } = await import('@tauri-apps/plugin-updater');
    const update = await check();
    if (!update) { if (manual) toast('You have the latest version'); return; }
    showBanner(update.version, update.body ?? '', async (setStatus) => {
      let total = 0, done = 0;
      await update.downloadAndInstall((ev) => {
        if (ev.event === 'Started') total = ev.data.contentLength ?? 0;
        else if (ev.event === 'Progress') { done += ev.data.chunkLength; setStatus(total ? `Downloading… ${Math.round((done / total) * 100)}%` : 'Downloading…'); }
        else if (ev.event === 'Finished') setStatus('Installing…');
      });
      const { relaunch } = await import('@tauri-apps/plugin-process');
      await relaunch();
    });
  } catch (e) {
    console.warn('Update check failed', e);
    if (manual) toast(`Couldn’t check for updates: ${(e as Error).message ?? e}`);
  }
}

function showBanner(version: string, notes: string, install: (setStatus: (s: string) => void) => Promise<void>): void {
  banner?.remove();
  const status = h('span', { class: 'muted' });
  const btn = h('button', { class: 'btn primary', onclick: async () => {
    btn.disabled = true;
    later.disabled = true;
    try { await install((s) => { status.textContent = s; }); } catch (e) { status.textContent = `Update failed: ${(e as Error).message ?? e}`; btn.disabled = false; later.disabled = false; }
  } }, 'Install and restart');
  const later = h('button', { class: 'btn', onclick: () => banner?.remove() }, 'Later');
  banner = h('div', { class: 'update-banner' },
    h('strong', {}, `Version ${version} is available.`),
    notes ? h('div', { class: 'muted notes' }, ...noteLines(notes)) : '',
    btn, later, status);
  document.body.append(banner);
}
