import { h } from './dom';

/**
 * Transport controls for replaying an evolution frame by frame:
 * restart, play/pause, single step, a scrubber and a speed selector.
 */
export class Player {
  el: HTMLElement;
  private total = 0;
  private frame = 0;
  private timer: number | undefined;
  private playBtn: HTMLButtonElement;
  private range: HTMLInputElement;
  private label: HTMLSpanElement;
  private speed: HTMLSelectElement;

  constructor(private onFrame: (t: number) => void, private unit = 'step') {
    this.playBtn = h('button', { class: 'btn icon', title: 'Play / pause (space)', onclick: () => this.toggle() }, '▶');
    this.range = h('input', { type: 'range', min: '0', max: '0', value: '0', class: 'scrubber' });
    this.range.addEventListener('input', () => { this.pause(); this.set(Number(this.range.value)); });
    this.label = h('span', { class: 'frame-label' });
    this.speed = h('select', { title: 'Playback speed' },
      h('option', { value: '400' }, '0.25×'), h('option', { value: '160' }, '0.5×'), h('option', { value: '60' }, '1×'),
      h('option', { value: '20' }, '3×'), h('option', { value: '0' }, 'max'));
    this.speed.value = '60';
    this.el = h('div', { class: 'player' },
      h('button', { class: 'btn icon', title: 'Back to start', onclick: () => { this.pause(); this.set(0); } }, '⏮'),
      this.playBtn,
      h('button', { class: 'btn icon', title: 'Step forward', onclick: () => { this.pause(); this.set(Math.min(this.total, this.frame + 1)); } }, '+1'),
      h('button', { class: 'btn icon', title: 'Jump to end', onclick: () => { this.pause(); this.set(this.total); } }, '⏭'),
      this.range, this.label, this.speed);
  }

  setTotal(total: number, frame = total): void {
    this.total = total;
    this.range.max = String(total);
    this.set(Math.min(frame, total));
  }

  get current(): number { return this.frame; }

  set(t: number): void {
    this.frame = t;
    this.range.value = String(t);
    this.label.textContent = `${this.unit} ${t} / ${this.total}`;
    this.onFrame(t);
  }

  play(fromStart = false): void {
    if (fromStart || this.frame >= this.total) this.set(0);
    this.playBtn.textContent = '⏸';
    const tick = () => {
      if (this.frame >= this.total) { this.pause(); return; }
      this.set(this.frame + 1);
      this.timer = window.setTimeout(tick, Number(this.speed.value));
    };
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(tick, Number(this.speed.value));
  }

  pause(): void {
    window.clearTimeout(this.timer);
    this.timer = undefined;
    this.playBtn.textContent = '▶';
  }

  toggle(): void { this.timer === undefined ? this.play() : this.pause(); }

  destroy(): void { this.pause(); }
}
