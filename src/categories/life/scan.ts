import { readBuffer } from '../../gpu/device';
import { fillInit, Nbhd, NBHD_SIZE, SCAN } from './model';

/**
 * Sorts a whole Life-like rule space by behaviour on the GPU: one workgroup
 * per rule runs the same 60 × 60 soup as `classifyRule` in workgroup memory
 * (one byte per cell) and writes the class index. The steps, the hash and the
 * thresholds mirror model.ts exactly, so the answers match the CPU.
 */
const WG = 256;
const shader = (vn: boolean) => /* wgsl */ `
const N = ${SCAN.n}u;
const WORDS = ${(SCAN.n * SCAN.n) / 4}u;
const STEPS = ${SCAN.steps}u;
const WINDOW = ${SCAN.window}u;
const PROBE = ${SCAN.probe}u;
struct Params { first: u32, count: u32, bits: u32, pad: u32 };
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> init: array<u32>;
@group(0) @binding(2) var<storage, read_write> out: array<u32>;
var<workgroup> g: array<u32, ${(SCAN.n * SCAN.n) / 2}>;
var<workgroup> hs: array<atomic<u32>, ${SCAN.probe + 1}>;
var<workgroup> pop: atomic<u32>;
var<workgroup> chg: atomic<u32>;
var<workgroup> last: atomic<u32>;

fn cell_hash(i: u32) -> u32 {
  var h = ((i + 1u) * 0x9e3779b1u) ^ 0x85ebca6bu;
  h = (h ^ (h >> 15u)) * 0x2c1b3c6du;
  h = (h ^ (h >> 12u)) * 0x297a2d39u;
  return h ^ (h >> 15u);
}
fn alive(buf: u32, x: u32, y: u32) -> u32 {
  let i = y * N + x;
  return (g[buf * WORDS + (i >> 2u)] >> ((i & 3u) * 8u)) & 1u;
}

@compute @workgroup_size(${WG}) fn main(@builtin(workgroup_id) wid: vec3u, @builtin(local_invocation_index) tid: u32) {
  let ri = wid.x + wid.y * 65535u;
  let valid = ri < P.count;
  let rule = P.first + select(0u, ri, valid);
  let birth = rule & ((1u << P.bits) - 1u);
  let survive = rule >> P.bits;
  for (var w = tid; w < WORDS; w += ${WG}u) { g[w] = init[w]; }
  for (var k = tid; k <= PROBE; k += ${WG}u) { atomicStore(&hs[k], 0u); }
  if (tid == 0u) { atomicStore(&pop, 0u); atomicStore(&chg, 0u); atomicStore(&last, 0u); }
  workgroupBarrier();
  var changed = 0u;
  var lastChanged = 0u;
  var hx = 0u;
  var popAt = 0u;
  for (var t = 0u; t < STEPS + PROBE; t++) {
    let src = t & 1u;
    let dst = 1u - src;
    var c_step = 0u;
    var h_step = 0u;
    var p_step = 0u;
    for (var w = tid; w < WORDS; w += ${WG}u) {
      var word = 0u;
      for (var b = 0u; b < 4u; b++) {
        let i = w * 4u + b;
        let x = i % N; let y = i / N;
        let xm = (x + N - 1u) % N; let xp = (x + 1u) % N;
        let ym = (y + N - 1u) % N; let yp = (y + 1u) % N;
        var c = alive(src, xm, y) + alive(src, xp, y) + alive(src, x, ym) + alive(src, x, yp);
        ${vn ? '' : 'c = c + alive(src, xm, ym) + alive(src, xp, ym) + alive(src, xm, yp) + alive(src, xp, yp);'}
        let s = alive(src, x, y);
        let ns = select((birth >> c) & 1u, (survive >> c) & 1u, s == 1u);
        if (ns != s) { c_step++; }
        if (ns == 1u) { h_step ^= cell_hash(i); p_step++; }
        word |= ns << (b * 8u);
      }
      g[dst * WORDS + w] = word;
    }
    if (t >= STEPS - WINDOW && t < STEPS) { changed += c_step; }
    if (t == STEPS - 1u) { lastChanged = c_step; hx = h_step; popAt = p_step; }
    if (t >= STEPS) { atomicXor(&hs[t - STEPS + 1u], h_step); }
    workgroupBarrier();
  }
  atomicXor(&hs[0], hx);
  atomicAdd(&chg, changed);
  atomicAdd(&last, lastChanged);
  atomicAdd(&pop, popAt);
  workgroupBarrier();
  if (tid != 0u || !valid) { return; }
  let NN = N * N;
  let p = atomicLoad(&pop);
  var cls = 4u; // chaotic
  if (atomicLoad(&last) == 0u) {
    cls = select(1u, 0u, p == 0u); // dies / still
  } else {
    let h0 = atomicLoad(&hs[0]);
    var periodic = false;
    for (var k = 1u; k <= PROBE; k++) { if (atomicLoad(&hs[k]) == h0) { periodic = true; break; } }
    if (periodic) { cls = 2u; }
    else if (p * 5u > NN * 3u) { cls = 5u; }
    else if (p * 25u < NN * 3u || atomicLoad(&chg) * 100u < 3u * NN * WINDOW) { cls = 3u; }
  }
  out[ri] = cls;
}
`;

const BATCH = 4096;

/** Fills out[i] with the class index (dies, still, periodic, sparse, chaotic, dense) of rule i. */
export async function scanLifeOnGpu(device: GPUDevice, nb: Nbhd, out: Uint8Array, progress: (done: number) => void, cancelled: () => boolean, first = 0, count = out.length): Promise<void> {
  const n = SCAN.n;
  const cells = new Uint32Array(n * n);
  fillInit(cells, n, { init: 'soup', density: SCAN.density, area: 1, seed: SCAN.seed, pattern: '' });
  const words = new Uint32Array((n * n) / 4);
  for (let i = 0; i < n * n; i++) if ((cells[i] & 255) === 1) words[i >> 2] |= 1 << ((i & 3) * 8);
  const initBuf = device.createBuffer({ size: words.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(initBuf, 0, words);
  const outBuf = device.createBuffer({ size: BATCH * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
  const params = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const pipe = device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code: shader(nb === 'vn') }), entryPoint: 'main' } });
  const bind = device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [params, initBuf, outBuf].map((buffer, binding) => ({ binding, resource: { buffer } })) });
  try {
    for (let done = 0; done < count; done += BATCH) {
      if (cancelled()) return;
      const m = Math.min(BATCH, count - done);
      device.queue.writeBuffer(params, 0, new Uint32Array([first + done, m, NBHD_SIZE[nb] + 1, 0]));
      const enc = device.createCommandEncoder();
      const pass = enc.beginComputePass();
      pass.setPipeline(pipe);
      pass.setBindGroup(0, bind);
      pass.dispatchWorkgroups(m);
      pass.end();
      device.queue.submit([enc.finish()]);
      const res = new Uint32Array(await readBuffer(device, outBuf, m * 4));
      for (let i = 0; i < m; i++) out[done + i] = res[i];
      progress(done + m);
    }
  } finally {
    for (const b of [initBuf, outBuf, params]) b.destroy();
  }
}
