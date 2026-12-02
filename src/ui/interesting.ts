import { h, toast } from './dom';
import { interestingOnly, Reroll, setInterestingOnly } from '../lib/interesting';

/**
 * The "Interesting only" checkbox: one remembered setting for the whole app.
 * `onChange` runs after the setting is saved.
 */
export function interestingToggle(onChange: (on: boolean) => void, title = 'Hide rules that die out, freeze, settle into a short cycle or stop growing'): HTMLElement {
  const box = h('input', { type: 'checkbox', checked: interestingOnly() });
  box.addEventListener('change', () => { setInterestingOnly(box.checked); onChange(box.checked); });
  return h('span', { class: 'interesting-toggle' },
    h('label', { class: 'check', title }, box, 'Interesting only'),
    h('a', { class: 'help-link', href: '#/learn/interesting', title: 'How boring rules are detected' }, '?'));
}

/** Tells the user when a random pick had to be re-rolled, or when nothing interesting turned up. */
export function rerollToast<T>(r: Reroll<T>, what = 'rule'): void {
  if (!interestingOnly()) return;
  if (!r.found) toast(`No interesting ${what} found in ${r.tries} tries; showing the last one`);
  else if (r.tries > 1) toast(`Skipped ${r.tries - 1} boring ${what}${r.tries > 2 ? 's' : ''}`);
}
