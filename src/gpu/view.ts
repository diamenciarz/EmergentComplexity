import { h } from '../ui/dom';
import { getDevice, gpuPreferred, gpuStatus, gpuSupported, setGpuPreferred } from './device';
import { buildInit, evolve } from '../categories/ca1d/engine';
import { evolveBatch } from '../categories/ca1d/gpu';

/** GPU status page: which backend is active, a switch, and a GPU-vs-CPU check with timings. */
export function mountGpuPage(root: HTMLElement): () => void {
  const status = h('p', {}, 'Checking…');
  const results = h('tbody', {});
  const runBtn = h('button', { class: 'btn primary', onclick: () => void verify() }, 'Run GPU vs CPU check');
  const toggle = h('input', { type: 'checkbox', checked: gpuPreferred() });
  toggle.addEventListener('change', () => { setGpuPreferred(toggle.checked); location.reload(); });

  const refresh = async () => {
    const device = await getDevice();
    const s = gpuStatus();
    status.replaceChildren(device
      ? h('span', { class: 'ok' }, `WebGPU active${s.info ? `: ${s.info}` : ''}`)
      : h('span', { class: 'bad' }, !gpuSupported() ? 'This browser has no WebGPU, so everything runs on the CPU.' : !gpuPreferred() ? 'WebGPU is switched off, so everything runs on the CPU.' : `WebGPU unavailable (${s.error || 'no adapter'}), so everything runs on the CPU.`));
    runBtn.disabled = !device;
  };

  const verify = async () => {
    runBtn.disabled = true;
    results.replaceChildren();
    const cases = [
      { name: 'All 256 elementary rules, single cell, 200 steps', k: 2, totalistic: false, codes: range(256), kind: 'single' as const, steps: 200, boundary: 'infinite' as const },
      { name: 'All 256 elementary rules, random row 401 wide, 200 steps', k: 2, totalistic: false, codes: range(256), kind: 'random' as const, steps: 200, boundary: 'wrap' as const },
      { name: 'All 2,187 three-colour totalistic codes, 100 steps', k: 3, totalistic: true, codes: range(2187), kind: 'single' as const, steps: 100, boundary: 'infinite' as const },
      { name: 'Rule 30, 2,000 steps (4,001 cells wide)', k: 2, totalistic: false, codes: [30], kind: 'single' as const, steps: 2000, boundary: 'infinite' as const },
    ];
    for (const c of cases) {
      const row = h('tr', {}, h('td', {}, c.name), h('td', {}, '…'), h('td', {}, '…'), h('td', {}, '…'));
      results.append(row);
      const init = buildInit({ kind: c.kind, pattern: '1', density: 0.5, seed: 7, width: c.kind === 'random' ? 401 : 0 }, c.k, 1, c.steps, c.boundary);
      const g = await evolveBatch({ k: c.k, r: 1, totalistic: c.totalistic }, c.codes, init, c.steps, c.boundary);
      const t0 = performance.now();
      const cpu = c.codes.map((code) => evolve({ k: c.k, r: 1, totalistic: c.totalistic, code }, init, c.steps, c.boundary));
      const cpuMs = performance.now() - t0;
      const mismatches = cpu.filter((ev, i) => !equal(ev.cells, g.evolutions[i].cells) || !equal(ev.background, g.evolutions[i].background)).length;
      row.children[1].textContent = `${g.backend === 'gpu' ? 'GPU' : 'CPU (fallback)'} ${g.ms.toFixed(1)} ms`;
      row.children[2].textContent = `CPU ${cpuMs.toFixed(1)} ms`;
      row.children[3].replaceChildren(mismatches === 0 ? h('span', { class: 'ok' }, 'identical') : h('span', { class: 'bad' }, `${mismatches} differ`));
    }
    runBtn.disabled = false;
  };

  root.append(h('div', { class: 'gpu-page' },
    h('h2', {}, 'GPU acceleration'),
    status,
    h('label', { class: 'check' }, toggle, 'Use WebGPU when available (turn off to compare with the CPU fallback)'),
    h('p', { class: 'muted' }, 'Cellular automata evolve as WebGPU compute shaders: one workgroup per rule, so a whole rule gallery is one dispatch. Hypergraph layout (all-pairs forces) and drawing run on the GPU in 2D or 3D. Without WebGPU the same features run on the CPU, except the 3D hypergraph view.'),
    h('div', { class: 'row' }, runBtn),
    h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Check'), h('th', {}, 'Accelerated'), h('th', {}, 'Reference'), h('th', {}, 'Result'))), results)));
  void refresh();
  return () => {};
}

function range(n: number): number[] { return Array.from({ length: n }, (_, i) => i); }
function equal(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
