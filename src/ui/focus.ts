import { h } from './dom';
import { isDesktop } from '../desktop/updater';

/**
 * Focus mode for an explorer: the simulation fills the window, with a thin bar
 * of controls along the top (title, settings drawer, the explorer's own actions,
 * full screen, exit) and the playback bar along the bottom. The settings panel
 * becomes a drawer over the left edge.
 *
 * Keys: F toggles focus mode, S toggles the settings drawer, Esc closes the
 * drawer and then leaves focus mode. The choice persists for the session, so
 * moving between rules or programs stays in focus mode.
 */

const KEY = 'emergent.focus';

function remembered(): boolean {
  try { return sessionStorage.getItem(KEY) === '1'; } catch { return false; }
}
function remember(on: boolean): void {
  try { sessionStorage.setItem(KEY, on ? '1' : '0'); } catch { /* ignore */ }
}

export async function setScreenFullscreen(on: boolean): Promise<void> {
  try {
    if (isDesktop()) {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      await getCurrentWindow().setFullscreen(on);
    } else if (on && !document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
    } else if (!on && document.fullscreenElement) {
      await document.exitFullscreen();
    }
  } catch (e) {
    console.warn('Full screen unavailable', e);
  }
}

/** Adds a focus-mode button to an explorer (an element holding `.panel` and `.stage`). Returns a cleanup function. */
export function attachFocus(explorer: HTMLElement): () => void {
  const panel = explorer.querySelector<HTMLElement>('.panel');
  const stage = explorer.querySelector<HTMLElement>('.stage');
  const head = stage?.querySelector<HTMLElement>('.stage-head');
  const actions = head?.querySelector<HTMLElement>('.actions');
  if (!panel || !stage || !head) return () => {};

  let on = false;
  let screenFull = false;
  let titleTimer = 0;

  const title = h('span', { class: 'focus-title' });
  const drawerBtn = h('button', { class: 'btn', title: 'Settings (S)', onclick: () => toggleDrawer() }, '☰ Settings');
  const fullBtn = h('button', { class: 'btn', title: 'Use the whole screen', onclick: () => void toggleScreen() }, '⛶ Full screen');
  const slot = h('div', { class: 'focus-actions' });
  const bar = h('div', { class: 'focus-bar' },
    drawerBtn, title, h('span', { class: 'focus-spacer' }), slot, fullBtn,
    h('button', { class: 'btn', title: 'Back to the normal view (Esc or F)', onclick: () => exit() }, '✕ Exit'));
  const hint = h('div', { class: 'focus-hint' }, 'F or Esc to leave · S for settings');

  const enterBtn = h('button', { class: 'btn focus-enter', title: 'Fill the window with the simulation (F)', onclick: () => enter() }, '⛶ Focus');
  actions?.prepend(enterBtn);

  const refreshTitle = () => {
    const t = head.querySelector('h2')?.textContent ?? '';
    if (title.textContent !== t) title.textContent = t;
  };
  const resize = () => window.dispatchEvent(new Event('resize'));

  const enter = () => {
    if (on) return;
    on = true;
    remember(true);
    explorer.classList.add('focused');
    document.body.classList.add('focus-mode');
    if (actions) slot.append(...[...actions.children].filter((c) => c !== enterBtn));
    stage.prepend(bar);
    stage.append(hint);
    refreshTitle();
    titleTimer = window.setInterval(refreshTitle, 500);
    setTimeout(() => hint.classList.add('fade'), 2500);
    resize();
  };

  const exit = (keepPreference = false) => {
    if (!on) return;
    on = false;
    if (!keepPreference) remember(false);
    explorer.classList.remove('focused', 'drawer-open');
    document.body.classList.remove('focus-mode');
    if (actions) actions.append(...slot.children);
    bar.remove();
    hint.remove();
    hint.classList.remove('fade');
    window.clearInterval(titleTimer);
    if (screenFull) { screenFull = false; void setScreenFullscreen(false); fullBtn.textContent = '⛶ Full screen'; }
    resize();
  };

  const toggleDrawer = () => {
    explorer.classList.toggle('drawer-open');
    drawerBtn.classList.toggle('active', explorer.classList.contains('drawer-open'));
  };

  const toggleScreen = async () => {
    screenFull = !screenFull;
    fullBtn.textContent = screenFull ? '⛶ Leave full screen' : '⛶ Full screen';
    await setScreenFullscreen(screenFull);
    resize();
  };

  // Leaving browser full screen with the browser's own Esc keeps focus mode but resets the button.
  const onFsChange = () => {
    if (!document.fullscreenElement && screenFull && !isDesktop()) { screenFull = false; fullBtn.textContent = '⛶ Full screen'; }
  };
  document.addEventListener('fullscreenchange', onFsChange);

  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if ((e.target as HTMLElement).closest('input,select,textarea,[contenteditable]')) return;
    const k = e.key.toLowerCase();
    if (k === 'f') { e.preventDefault(); on ? exit() : enter(); }
    else if (k === 's' && on) { e.preventDefault(); toggleDrawer(); }
    else if (e.key === 'Escape' && on) {
      e.preventDefault();
      if (explorer.classList.contains('drawer-open')) toggleDrawer(); else exit();
    }
  };
  window.addEventListener('keydown', onKey);

  if (remembered()) enter();

  return () => {
    window.removeEventListener('keydown', onKey);
    document.removeEventListener('fullscreenchange', onFsChange);
    exit(true);
    enterBtn.remove();
  };
}
